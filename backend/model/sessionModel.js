import mongoose from "mongoose";

// One document per signed-in device. The JWT carries only the session id
// (`sid`); the session can be revoked server-side at any time (logout,
// deactivation, password change) and expires automatically.
const sessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  role: {
    type: String,
    enum: ["patient", "doctor", "admin", "hub-staff", "lab-staff", "pharmacy-staff"],
    required: true,
  },
  subjectId: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
  revokedReason: { type: String },
  ip: { type: String, default: "" },
  userAgent: { type: String, default: "", maxlength: 300 },
});

sessionSchema.index({ role: 1, subjectId: 1 });
// MongoDB removes expired sessions automatically.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const sessionModel =
  mongoose.models.session || mongoose.model("session", sessionSchema);

export default sessionModel;
