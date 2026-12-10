import { v2 as cloudinary } from "cloudinary";
import appointmentMessageModel from "../model/appointmentMessageModel.js";
import {
  getMeetingAccess,
  getMeetingHistoryAccess,
} from "../utils/meetingAccess.js";
import { recordAudit } from "../utils/audit.js";
import { buildIceServers } from "../utils/iceServers.js";
import voiceNoteModel from "../model/voiceNoteModel.js";
import { isObjectId } from "../utils/inputs.js";
import {
  detectAudioType,
  maxVoiceNotesPerSender,
  voiceNoteDuration,
} from "../utils/voiceNotes.js";

const serializeMessage = (message) => {
  const data =
    typeof message.toObject === "function" ? message.toObject() : message;
  let attachment;
  if (data.attachment?.publicId) {
    attachment = {
      name: data.attachment.name,
      contentType: data.attachment.contentType,
      url: cloudinary.utils.private_download_url(
        data.attachment.publicId,
        data.attachment.format,
        {
          resource_type: data.attachment.resourceType,
          type: "authenticated",
          expires_at: Math.floor(Date.now() / 1000) + 2 * 60 * 60,
          attachment: true,
        }
      ),
    };
  }

  return {
    _id: String(data._id),
    appointmentId: String(data.appointmentId),
    senderId: data.senderId,
    senderRole: data.senderRole,
    senderName: data.senderName,
    text: data.text,
    attachment,
    // Played through the authenticated voice-note route; no URL is stored.
    voice: data.voice?.noteId
      ? {
          id: String(data.voice.noteId),
          durationSeconds: data.voice.durationSeconds,
          contentType: data.voice.contentType,
        }
      : undefined,
    createdAt: data.createdAt,
  };
};

const meetingFailure = (res, error) => {
  if (!error.statusCode || error.statusCode >= 500) console.error(error);
  return res.status(error.statusCode || 500).json({ success: false, message: error.message });
};

// POST /api/meeting/:appointmentId/voice-notes  (multipart: audio, duration)
// Only during the visit window, like text chat.
const uploadVoiceNote = async (req, res) => {
  try {
    const appointment = await getMeetingAccess(req.params.appointmentId, req.meetingParticipant, {
      requireJoinWindow: true,
    });
    if (!req.file?.buffer?.length) {
      return res.status(400).json({ success: false, message: "Record a voice message to send" });
    }
    const contentType = detectAudioType(req.file.buffer);
    if (!contentType) {
      return res.status(400).json({
        success: false,
        message: "This voice message could not be read. Please record it again.",
      });
    }
    const durationSeconds = voiceNoteDuration(req.body?.duration);
    if (!durationSeconds) {
      return res.status(400).json({
        success: false,
        message: "Voice messages must be between 1 second and 2 minutes long",
      });
    }
    const sender = req.meetingParticipant;
    const sent = await voiceNoteModel.countDocuments({
      appointmentId: appointment._id,
      senderId: sender.id,
    });
    if (sent >= maxVoiceNotesPerSender) {
      return res.status(429).json({
        success: false,
        message: "You have sent the most voice messages allowed for this visit",
      });
    }
    const note = await voiceNoteModel.create({
      appointmentId: appointment._id,
      senderId: sender.id,
      senderRole: sender.role,
      contentType,
      durationSeconds,
      size: req.file.buffer.length,
      data: req.file.buffer,
    });
    let message;
    try {
      message = await appointmentMessageModel.create({
        appointmentId: appointment._id,
        senderId: sender.id,
        senderRole: sender.role,
        senderName: sender.role === "doctor" ? appointment.docData.name : appointment.userData.name,
        text: "",
        voice: { noteId: note._id, durationSeconds, contentType },
      });
    } catch (error) {
      // No message points to the clip: remove it rather than keep an orphan.
      await voiceNoteModel.deleteOne({ _id: note._id }).catch(() => {});
      throw error;
    }
    recordAudit(req, {
      actorRole: sender.role,
      actorId: sender.id,
      action: "meeting.voice-note",
      targetType: "appointment",
      targetId: appointment._id,
      details: { durationSeconds },
    });
    const serialized = serializeMessage(message);
    req.app.get("io")?.to(`appointment:${String(appointment._id)}`).emit("meeting:message", serialized);
    return res.status(201).json({ success: true, message: serialized });
  } catch (error) {
    return meetingFailure(res, error);
  }
};

// GET /api/meeting/:appointmentId/voice-notes/:noteId
// The appointment's patient and doctor may replay clips during and after the
// visit (same rule as the visit history). A temporary hub-room token plays
// them only while the meeting is open. Sent with no-store headers.
const getVoiceNote = async (req, res) => {
  try {
    const participant = req.meetingParticipant;
    const appointment =
      participant?.meetingScope === "hub-patient"
        ? await getMeetingAccess(req.params.appointmentId, participant, { requireJoinWindow: true })
        : await getMeetingHistoryAccess(req.params.appointmentId, participant);
    const { noteId } = req.params;
    if (!isObjectId(noteId)) {
      return res.status(404).json({ success: false, message: "Voice message not found" });
    }
    const note = await voiceNoteModel
      .findOne({ _id: noteId, appointmentId: appointment._id })
      .select("+data contentType size");
    if (!note?.data) {
      return res.status(404).json({ success: false, message: "Voice message not found" });
    }
    res.set({
      "Content-Type": note.contentType,
      "Content-Length": String(note.data.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.status(200).send(note.data);
  } catch (error) {
    return meetingFailure(res, error);
  }
};

const getMeeting = async (req, res) => {
  try {
    const appointment = await getMeetingAccess(
      req.params.appointmentId,
      req.meetingParticipant,
      { requireJoinWindow: true }
    );
    const messages = await appointmentMessageModel
      .find({ appointmentId: appointment._id })
      .sort({ createdAt: 1 })
      .limit(500);
    res.json({
      success: true,
      appointment,
      messages: messages.map(serializeMessage),
      role: req.meetingParticipant.role,
      ice: buildIceServers(req.meetingParticipant),
    });
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) console.error(error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET /api/meeting/:appointmentId/ice-servers — fresh relay credentials for
// a participant whose call is reconnecting (Phase 4B).
const getMeetingIceServers = async (req, res) => {
  try {
    await getMeetingAccess(req.params.appointmentId, req.meetingParticipant, {
      requireJoinWindow: true,
    });
    res.json({ success: true, ice: buildIceServers(req.meetingParticipant) });
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) console.error(error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

const getMeetingHistory = async (req, res) => {
  try {
    const appointment = await getMeetingHistoryAccess(
      req.params.appointmentId,
      req.meetingParticipant
    );
    recordAudit(req, {
      actorRole: req.meetingParticipant.role,
      actorId: req.meetingParticipant.id,
      action: "visit-history.read",
      targetType: "appointment",
      targetId: appointment._id,
    });
    const offset = Number(req.query.offset || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation history offset",
      });
    }

    const results = await appointmentMessageModel
      .find({ appointmentId: appointment._id })
      .sort({ createdAt: 1, _id: 1 })
      .skip(offset)
      .limit(101);
    const hasMore = results.length > 100;
    const messages = (hasMore ? results.slice(0, 100) : results).map(
      serializeMessage
    );

    res.json({
      success: true,
      appointment: {
        _id: String(appointment._id),
        docData: {
          name: appointment.docData?.name || "",
          speciality: appointment.docData?.speciality || "",
          image: appointment.docData?.image || "",
        },
        userData: { name: appointment.userData?.name || "" },
        slotDate: appointment.slotDate,
        slotTime: appointment.slotTime,
      },
      messages,
      hasMore,
      nextOffset: offset + messages.length,
    });
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) console.error(error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

const uploadMeetingAttachment = async (req, res) => {
  try {
    const appointment = await getMeetingAccess(
      req.params.appointmentId,
      req.meetingParticipant,
      { requireJoinWindow: true }
    );
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Choose an image or PDF file to send",
      });
    }

    const resourceType =
      req.file.mimetype === "application/pdf" ? "raw" : "image";
    const uploaded = await new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: `appointments/${appointment._id}`,
          resource_type: resourceType,
          type: "authenticated",
          allowed_formats:
            resourceType === "raw"
              ? ["pdf"]
              : ["jpg", "jpeg", "png", "webp"],
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      uploadStream.end(req.file.buffer);
    });

    const message = await appointmentMessageModel.create({
      appointmentId: appointment._id,
      senderId: req.meetingParticipant.id,
      senderRole: req.meetingParticipant.role,
      senderName:
        req.meetingParticipant.role === "doctor"
          ? appointment.docData.name
          : appointment.userData.name,
      text: typeof req.body.text === "string" ? req.body.text.trim() : "",
      attachment: {
        publicId: uploaded.public_id,
        resourceType: uploaded.resource_type,
        format: uploaded.format,
        name: req.file.originalname,
        contentType: req.file.mimetype,
      },
    });
    const serialized = serializeMessage(message);
    req.app.get("io").to(
      `appointment:${String(appointment._id)}`
    ).emit("meeting:message", serialized);
    res.status(201).json({ success: true, message: serialized });
  } catch (error) {
    console.error(error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

export {
  getMeeting,
  getMeetingHistory,
  getMeetingIceServers,
  getVoiceNote,
  serializeMessage,
  uploadMeetingAttachment,
  uploadVoiceNote,
};
