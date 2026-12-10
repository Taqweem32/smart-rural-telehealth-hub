import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import jwt from "jsonwebtoken";
import { io as createClient } from "socket.io-client";
import appointmentMessageModel from "../model/appointmentMessageModel.js";
import appointmentModel from "../model/appointmentModel.js";
import doctorModel from "../model/doctorModel.js";
import initializeMeetingSocket from "../socket/meetingSocket.js";

const waitForEvent = (socket, event) =>
  new Promise((resolve) => socket.once(event, resolve));

const emitWithAck = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, payload, resolve));

test("authorizes appointment participants and relays meeting chat and signals", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalFindById = appointmentModel.findById;
  const originalFindOneAndUpdate = appointmentModel.findOneAndUpdate;
  const originalUpdateOne = appointmentModel.updateOne;
  const originalDoctorFindById = doctorModel.findById;
  const originalCreateMessage = appointmentMessageModel.create;
  const appointmentId = "appointment-1";
  const appointment = {
    _id: appointmentId,
    userId: "patient-1",
    docId: "doctor-1",
    approvalStatus: "approved",
    payment: true,
    cancelled: false,
    isCompleted: false,
    scheduledAt: new Date(Date.now() + 5 * 60 * 1000),
    userData: { name: "Patient" },
    docData: { name: "Doctor" },
  };
  const storedMessages = [];
  const server = createServer();
  const io = initializeMeetingSocket(server);
  const clients = [];

  process.env.JWT_SECRET = "meeting-socket-test-secret";
  appointmentModel.findById = async (id) =>
    id === appointmentId ? appointment : null;
  appointmentModel.findOneAndUpdate = async (filter, update) => {
    if (filter._id !== appointmentId || appointment.meetingEndedAt) return null;
    appointment.meetingEndedAt = update.$set.meetingEndedAt;
    return appointment;
  };
  doctorModel.findById = () => ({
    select: async () => ({ approvalStatus: "approved" }),
  });
  // Join records (Phase 4B) are written without waiting.
  appointmentModel.updateOne = async () => ({ matchedCount: 1 });
  appointmentMessageModel.create = async (message) => {
    const savedMessage = {
      ...message,
      _id: `message-${storedMessages.length + 1}`,
      createdAt: new Date(),
    };
    storedMessages.push(savedMessage);
    return savedMessage;
  };

  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const connect = (id, role) =>
      new Promise((resolve, reject) => {
        const token = jwt.sign({ id }, process.env.JWT_SECRET);
        const client = createClient(`http://127.0.0.1:${port}`, {
          auth: role === "doctor" ? { dtoken: token } : { token },
          reconnection: false,
          transports: ["websocket"],
        });
        clients.push(client);
        client.once("connect", () => resolve(client));
        client.once("connect_error", reject);
      });

    const patient = await connect("patient-1", "patient");
    const doctor = await connect("doctor-1", "doctor");
    const participantJoined = waitForEvent(patient, "meeting:participant-joined");
    assert.deepEqual(
      await emitWithAck(patient, "meeting:join", { appointmentId }),
      { success: true, role: "patient", peers: [] }
    );
    const joinedDoctor = await emitWithAck(doctor, "meeting:join", {
      appointmentId,
    });
    assert.equal(joinedDoctor.success, true);
    assert.equal(joinedDoctor.role, "doctor");
    assert.equal(joinedDoctor.peers.length, 1);
    assert.equal((await participantJoined).role, "doctor");

    const messageReceived = waitForEvent(patient, "meeting:message");
    const chatResult = await emitWithAck(doctor, "meeting:chat", {
      text: "Hello",
    });
    assert.equal(chatResult.success, true);
    assert.equal(chatResult.message.senderName, "Doctor");
    assert.equal((await messageReceived).text, "Hello");
    assert.equal(storedMessages.length, 1);

    const offerReceived = waitForEvent(doctor, "meeting:offer");
    patient.emit("meeting:offer", { data: { type: "offer" } });
    assert.deepEqual((await offerReceived).data, { type: "offer" });

    const stranger = await connect("stranger-1", "patient");
    assert.equal(
      (
        await emitWithAck(stranger, "meeting:join", {
          appointmentId,
        })
      ).success,
      false
    );

    const patientMeetingEnded = waitForEvent(patient, "meeting:ended");
    const doctorMeetingEnded = waitForEvent(doctor, "meeting:ended");
    assert.deepEqual(await emitWithAck(patient, "meeting:end", {}), {
      success: true,
    });
    assert.deepEqual(await patientMeetingEnded, { endedBy: "patient" });
    assert.deepEqual(await doctorMeetingEnded, { endedBy: "patient" });
    assert.equal(appointment.isCompleted, false);
    assert.ok(appointment.meetingEndedAt instanceof Date);

    assert.deepEqual(await emitWithAck(patient, "meeting:end", {}), {
      success: false,
      message: "You are not in an appointment meeting",
      messageCode: "YOU_ARE_NOT_IN_AN_APPOINTMENT_MEETING",
    });
    assert.deepEqual(
      await emitWithAck(patient, "meeting:join", { appointmentId }),
      {
        success: false,
        message: "This meeting has ended and cannot be rejoined",
        messageCode: "THIS_MEETING_HAS_ENDED_AND_CANNOT_BE",
      }
    );
  } finally {
    clients.forEach((client) => client.disconnect());
    await new Promise((resolve) => io.close(resolve));
    appointmentModel.findById = originalFindById;
    appointmentModel.findOneAndUpdate = originalFindOneAndUpdate;
    appointmentModel.updateOne = originalUpdateOne;
    doctorModel.findById = originalDoctorFindById;
    appointmentMessageModel.create = originalCreateMessage;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
