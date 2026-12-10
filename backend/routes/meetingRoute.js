import express from "express";
import multer from "multer";
import {
  getMeeting,
  getMeetingHistory,
  getMeetingIceServers,
  getVoiceNote,
  uploadMeetingAttachment,
  uploadVoiceNote,
} from "../controllers/meetingController.js";
import { uploadVoiceNote as uploadVoiceNoteFile } from "../middleware/multer.js";
import authMeetingParticipant from "../middleware/authMeetingParticipant.js";

const meetingRouter = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const supportedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];
    if (!supportedTypes.includes(file.mimetype)) {
      return callback(new Error("Only JPG, PNG, WebP, or PDF files are allowed"));
    }
    callback(null, true);
  },
});

meetingRouter.get(
  "/:appointmentId/history",
  authMeetingParticipant,
  getMeetingHistory
);
meetingRouter.get(
  "/:appointmentId/ice-servers",
  authMeetingParticipant,
  getMeetingIceServers
);
meetingRouter.get(
  "/:appointmentId",
  authMeetingParticipant,
  getMeeting
);
// Voice messages (WhatsApp-style clips in the appointment chat)
meetingRouter.post(
  "/:appointmentId/voice-notes",
  authMeetingParticipant,
  uploadVoiceNoteFile("audio"),
  uploadVoiceNote
);
meetingRouter.get("/:appointmentId/voice-notes/:noteId", authMeetingParticipant, getVoiceNote);
meetingRouter.post(
  "/:appointmentId/attachments",
  authMeetingParticipant,
  upload.single("file"),
  uploadMeetingAttachment
);

export default meetingRouter;
