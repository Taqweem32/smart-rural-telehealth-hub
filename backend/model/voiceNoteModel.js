import mongoose from "mongoose";

// A voice message sent in an appointment chat. The audio lives here, apart
// from the chat message (which only points to it), so chat lists stay small.
// Never served by a public URL: only through GET
// /api/meeting/:appointmentId/voice-notes/:noteId for the two participants.
const voiceNoteSchema = new mongoose.Schema({
  appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: "appointment", required: true },
  senderId: { type: String, required: true },
  senderRole: { type: String, enum: ["patient", "doctor"], required: true },
  contentType: { type: String, enum: ["audio/webm", "audio/ogg", "audio/mp4"], required: true },
  durationSeconds: { type: Number, min: 1, max: 120, required: true },
  size: { type: Number, required: true },
  // Not loaded unless asked for (.select("+data")).
  data: { type: Buffer, required: true, select: false },
  createdAt: { type: Date, default: Date.now },
});

// Also created in production by migrations/20261205000000-voice-notes.js
voiceNoteSchema.index({ appointmentId: 1, senderId: 1 });

const voiceNoteModel =
  mongoose.models.voiceNote || mongoose.model("voiceNote", voiceNoteSchema);

export default voiceNoteModel;
