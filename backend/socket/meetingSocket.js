import { Server } from "socket.io";
import { corsOrigin } from "../config/cors.js";
import appointmentMessageModel from "../model/appointmentMessageModel.js";
import appointmentModel from "../model/appointmentModel.js";
import {
  authenticateMeetingSession,
  getMeetingAccess,
} from "../utils/meetingAccess.js";
import { withMessageCode } from "../middleware/messageCodes.js";

export const getRoomName = (appointmentId) => `appointment:${appointmentId}`;

// $min keeps the earliest join and sets the field when it is missing.
const recordFirstJoin = (appointmentId, role) => {
  const field = role === "doctor" ? "doctorJoinedAt" : "patientJoinedAt";
  Promise.resolve()
    .then(() =>
      appointmentModel.updateOne(
        { _id: appointmentId },
        { $min: { [`attendance.${field}`]: new Date() } }
      )
    )
    .catch((error) => console.error("Join record failed:", error.message));
};

// In-process mutex per room. (With several API instances this moves to the
// Redis adapter in a later phase.)
const roomLocks = new Map();
const withRoomLock = async (room, task) => {
  const previous = roomLocks.get(room) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  roomLocks.set(room, chained);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (roomLocks.get(room) === chained) roomLocks.delete(room);
  }
};

// Phase 8A: limits for one connection. Call set-up (offer/answer and ICE
// candidates) is far below both; chat text is cut to 4000 characters.
export const maxSocketMessageBytes = 100 * 1024;
export const socketEventLimit = { max: 300, windowMs: 10 * 1000 };

// Sliding-window counter per connection; returns false once over the limit.
export const createEventLimiter = ({ max, windowMs } = socketEventLimit, now = Date.now) => {
  const times = [];
  return () => {
    const current = now();
    while (times.length && current - times[0] >= windowMs) times.shift();
    if (times.length >= max) return false;
    times.push(current);
    return true;
  };
};

const initializeMeetingSocket = (server) => {
  const io = new Server(server, {
    cors: {
      origin: corsOrigin,
      methods: ["GET", "POST"],
    },
    maxHttpBufferSize: maxSocketMessageBytes,
  });

  io.use(async (socket, next) => {
    try {
      socket.data.participant = await authenticateMeetingSession(
        socket.handshake.auth || {}
      );
      next();
    } catch (error) {
      next(new Error(error.message));
    }
  });

  io.on("connection", (socket) => {
    const allowEvent = createEventLimiter();
    socket.use((packet, next) =>
      allowEvent() ? next() : next(new Error("Too many messages. Please slow down."))
    );
    socket.on("meeting:join", async ({ appointmentId }, ack = () => {}) => {
      const acknowledge = (body) => ack(withMessageCode(body));
      try {
        if (socket.data.meetingRoom) {
          socket.leave(socket.data.meetingRoom);
        }
        const appointment = await getMeetingAccess(
          appointmentId,
          socket.data.participant,
          { requireJoinWindow: true }
        );
        const room = getRoomName(String(appointment._id));
        // Joins to one room are serialised so two simultaneous joins cannot
        // both pass the capacity check.
        const peers = await withRoomLock(room, async () => {
          let currentSockets = await io.in(room).fetchSockets();
          const me = socket.data.participant;
          // The same person reconnecting (page refresh, network change)
          // replaces their stale connection instead of being locked out.
          const staleSelf = currentSockets.filter(
            (peer) =>
              peer.id !== socket.id &&
              peer.data.participant.role === me.role &&
              peer.data.participant.id === me.id
          );
          for (const stale of staleSelf) {
            // The other side keeps its call; it is told about the new
            // connection below instead of a "left" event.
            stale.data.replaced = true;
            stale.emit("meeting:replaced");
            stale.disconnect(true);
          }
          if (staleSelf.length) {
            currentSockets = currentSockets.filter(
              (peer) => !staleSelf.some((stale) => stale.id === peer.id)
            );
          }
          if (
            currentSockets.length >= 2 ||
            currentSockets.some((peer) => peer.data.participant.role === me.role)
          ) {
            return null;
          }
          await socket.join(room);
          socket.data.meetingRoom = room;
          socket.data.joinedAt = new Date();
          return currentSockets.map((peer) => ({
            socketId: peer.id,
            role: peer.data.participant.role,
          }));
        });
        if (!peers) {
          acknowledge({
            success: false,
            message: "The other appointment participant is already connected",
          });
          return;
        }
        // Join record (Phase 4B): the first time each side entered the room.
        // It decides who may be recorded as a no-show. Never fails the join.
        recordFirstJoin(appointment._id, socket.data.participant.role);
        acknowledge({
          success: true,
          role: socket.data.participant.role,
          peers,
        });
        socket.to(room).emit("meeting:participant-joined", {
          socketId: socket.id,
          role: socket.data.participant.role,
        });
      } catch (error) {
        acknowledge({ success: false, message: error.message });
      }
    });

    socket.on("meeting:chat", async ({ text }, ack = () => {}) => {
      const acknowledge = (body) => ack(withMessageCode(body));
      try {
        const room = socket.data.meetingRoom;
        if (!room || typeof text !== "string" || !text.trim()) {
          acknowledge({ success: false, message: "Enter a message to send" });
          return;
        }
        const appointmentId = room.slice("appointment:".length);
        const appointment = await getMeetingAccess(
          appointmentId,
          socket.data.participant,
          { requireJoinWindow: true }
        );
        const message = await appointmentMessageModel.create({
          appointmentId: appointment._id,
          senderId: socket.data.participant.id,
          senderRole: socket.data.participant.role,
          senderName:
            socket.data.participant.role === "doctor"
              ? appointment.docData.name
              : appointment.userData.name,
          text: text.trim().slice(0, 4000),
        });
        const serializedMessage = {
          _id: String(message._id),
          appointmentId: String(message.appointmentId),
          senderId: message.senderId,
          senderRole: message.senderRole,
          senderName: message.senderName,
          text: message.text,
          createdAt: message.createdAt,
        };
        io.to(room).emit("meeting:message", serializedMessage);
        acknowledge({ success: true, message: serializedMessage });
      } catch (error) {
        acknowledge({ success: false, message: error.message });
      }
    });

    const relaySignal = async (event, payload) => {
      const room = socket.data.meetingRoom;
      if (!room) return;
      try {
        await getMeetingAccess(
          room.slice("appointment:".length),
          socket.data.participant,
          { requireJoinWindow: true }
        );
        socket.to(room).emit(event, {
          socketId: socket.id,
          data: payload?.data,
          ...(payload?.restart === true ? { restart: true } : {}),
        });
      } catch (error) {
        socket.emit("meeting:error", withMessageCode({ message: error.message }));
      }
    };

    socket.on("meeting:offer", (payload) =>
      relaySignal("meeting:offer", payload)
    );
    socket.on("meeting:answer", (payload) =>
      relaySignal("meeting:answer", payload)
    );
    socket.on("meeting:ice-candidate", (payload) =>
      relaySignal("meeting:ice-candidate", payload)
    );
    // Phase 4B: the answering side asks the offering side (the doctor) to
    // restart ICE after the connection failed.
    socket.on("meeting:restart-ice", () => relaySignal("meeting:restart-ice", {}));
    // Phase 4B: microphone / camera on-off, shown to the other side.
    socket.on("meeting:media-state", (payload) => {
      const data = payload?.data;
      relaySignal("meeting:media-state", {
        data: { audio: data?.audio !== false, video: data?.video !== false },
      });
    });

    socket.on("meeting:leave", () => {
      const room = socket.data.meetingRoom;
      if (room) {
        socket.to(room).emit("meeting:participant-left", { reason: "left" });
        socket.leave(room);
        delete socket.data.meetingRoom;
      }
    });

    socket.on("meeting:end", async (_payload, ack = () => {}) => {
      const acknowledge = (body) => ack(withMessageCode(body));
      const room = socket.data.meetingRoom;
      if (!room) {
        acknowledge({ success: false, message: "You are not in an appointment meeting" });
        return;
      }

      try {
        const appointmentId = room.slice("appointment:".length);
        await getMeetingAccess(
          appointmentId,
          socket.data.participant,
          { requireJoinWindow: true }
        );
        const appointment = await appointmentModel.findOneAndUpdate(
          {
            _id: appointmentId,
            $or: [
              { meetingEndedAt: { $exists: false } },
              { meetingEndedAt: null },
            ],
          },
          { $set: { meetingEndedAt: new Date() } },
          { new: true }
        );
        if (!appointment) {
          acknowledge({
            success: false,
            message: "This meeting has already ended",
          });
          return;
        }
        const participants = await io.in(room).fetchSockets();
        io.to(room).emit("meeting:ended", {
          endedBy: socket.data.participant.role,
        });
        for (const participant of participants) {
          participant.leave(room);
          delete participant.data.meetingRoom;
        }
        acknowledge({ success: true });
      } catch (error) {
        acknowledge({ success: false, message: error.message });
      }
    });

    socket.on("disconnect", () => {
      // A replaced connection (same person, new tab or network) is not a
      // departure: the new connection announces itself.
      if (socket.data.meetingRoom && !socket.data.replaced) {
        socket
          .to(socket.data.meetingRoom)
          .emit("meeting:participant-left", { reason: "disconnected" });
      }
    });
  });

  return io;
};

export default initializeMeetingSocket;
