import mongoose from "mongoose";

// Phase 8C. When a doctor edits a visit record, the version being replaced is
// kept here first. Revisions are never edited or deleted, so every change to
// a prescription or referral stays traceable.

const clinicalRecordRevisionSchema = new mongoose.Schema({
  recordId: { type: mongoose.Schema.Types.ObjectId, ref: "clinicalRecord", required: true },
  appointmentId: { type: mongoose.Schema.Types.ObjectId, ref: "appointment", required: true },
  doctorId: { type: String, required: true },
  // The version number of the replaced content (1 = the first saved version).
  version: { type: Number, required: true, min: 1 },
  // When that version was written, and when it was replaced and by whom.
  writtenAt: { type: Date },
  replacedAt: { type: Date, required: true },
  replacedBy: { type: String, required: true },
  diagnosis: { type: String, default: "" },
  notes: { type: String, default: "" },
  medications: { type: [Object], default: [] },
  labTests: { type: [Object], default: [] },
  followUp: { type: Object },
});

// Also created in production by migrations/20261203000000-record-sharing.js.
// Unique: two edits of the same version cannot both succeed.
clinicalRecordRevisionSchema.index({ recordId: 1, version: 1 }, { unique: true });

const clinicalRecordRevisionModel =
  mongoose.models.clinicalRecordRevision ||
  mongoose.model("clinicalRecordRevision", clinicalRecordRevisionSchema);

export default clinicalRecordRevisionModel;
