import mongoose from "mongoose";

const appointmentMessageSchema = new mongoose.Schema({
  appointmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "appointment",
    required: true,
    index: true,
  },
  senderId: { type: String, required: true },
  senderRole: { type: String, enum: ["patient", "doctor"], required: true },
  senderName: { type: String, required: true },
  text: { type: String, default: "", maxlength: 4000 },
  attachment: {
    publicId: String,
    resourceType: String,
    format: String,
    name: String,
    contentType: String,
  },
  // A voice message: the clip is in `voicenotes` (see voiceNoteModel.js).
  voice: {
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: "voiceNote" },
    durationSeconds: Number,
    contentType: String,
  },
  createdAt: { type: Date, default: Date.now },
});

appointmentMessageSchema.index({ appointmentId: 1, createdAt: 1 });

const appointmentMessageModel =
  mongoose.models.appointmentMessage ||
  mongoose.model("appointmentMessage", appointmentMessageSchema);

export default appointmentMessageModel;
