import mongoose from "mongoose";

// Append-only trail of security-relevant and clinical-access events. There is
// intentionally no API to edit or delete entries.
const auditLogSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  actorRole: {
    type: String,
    enum: ["patient", "doctor", "admin", "hub-staff", "lab-staff", "pharmacy-staff", "hub-patient", "anonymous", "system"],
    required: true,
  },
  actorId: { type: String, default: "" },
  action: { type: String, required: true },
  outcome: {
    type: String,
    enum: ["success", "denied", "failure"],
    default: "success",
  },
  targetType: { type: String, default: "" },
  targetId: { type: String, default: "" },
  ip: { type: String, default: "" },
  userAgent: { type: String, default: "" },
  details: { type: Object, default: {} },
});

auditLogSchema.index({ at: -1 });
auditLogSchema.index({ actorRole: 1, actorId: 1, at: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, at: -1 });
auditLogSchema.index({ action: 1, at: -1 });

const auditLogModel =
  mongoose.models.auditLog || mongoose.model("auditLog", auditLogSchema);

export default auditLogModel;
