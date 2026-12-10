import mongoose from "mongoose";

// Phase 8C. A patient's consent for one doctor to read chosen earlier visit
// records (written by other doctors), given for one appointment with that
// doctor. One document per appointment; changes are appended to `history`
// and nothing is deleted, so the consent trail stays traceable.

const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ["shared", "revoked"], required: true },
    at: { type: Date, required: true },
    recordCount: { type: Number, min: 0 },
    expiresAt: { type: Date },
  },
  { _id: false }
);

const recordShareSchema = new mongoose.Schema(
  {
    // The patient account that gave consent.
    userId: { type: String, required: true },
    appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: "appointment", required: true },
    // The doctor who may read the records (the appointment's doctor).
    doctorId: { type: String, required: true },
    doctorName: { type: String, default: "", maxlength: 120 },
    // The person the records are about (the account holder or a family member).
    patient: {
      kind: { type: String, enum: ["self", "dependent"], default: "self" },
      dependentId: { type: String },
      name: { type: String, default: "", maxlength: 120 },
    },
    recordIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    history: { type: [historySchema], default: [] },
    views: {
      count: { type: Number, default: 0 },
      lastViewedAt: { type: Date },
    },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261203000000-record-sharing.js
recordShareSchema.index({ appointmentId: 1 }, { unique: true });
recordShareSchema.index({ userId: 1, updatedAt: -1 });
recordShareSchema.index({ doctorId: 1, appointmentId: 1 });

const recordShareModel =
  mongoose.models.recordShare || mongoose.model("recordShare", recordShareSchema);

export default recordShareModel;
