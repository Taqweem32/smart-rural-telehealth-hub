import mongoose from "mongoose";

// Phase 5B: patient documents brought to a hub visit (an earlier
// prescription, a lab report, a referral letter...), scanned by hub staff
// with the patient's agreement. Files are stored as private ("authenticated")
// Cloudinary assets and only ever opened through short-lived signed links
// (utils/documentStorage.js). Nothing here is a clinical record.
//
// A document added by mistake is hidden (`removedAt`), never deleted.

export const hubDocumentKinds = [
  "previous-prescription",
  "lab-report",
  "imaging-report",
  "referral-letter",
  "other",
];

const hubDocumentSchema = new mongoose.Schema(
  {
    hubId: { type: mongoose.Schema.Types.ObjectId, ref: "hub", required: true },
    appointmentId: { type: String, required: true },
    kind: { type: String, enum: hubDocumentKinds, required: true },
    title: { type: String, trim: true, default: "" },
    contentType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    storage: {
      provider: { type: String, enum: ["cloudinary"], required: true },
      publicId: { type: String, required: true },
      resourceType: { type: String, required: true },
      format: { type: String, required: true },
    },
    patientConsent: { type: Boolean, required: true },
    uploadedBy: {
      staffId: { type: mongoose.Schema.Types.ObjectId, ref: "hubStaff" },
      name: String,
    },
    removedAt: Date,
    removedBy: {
      staffId: { type: mongoose.Schema.Types.ObjectId, ref: "hubStaff" },
      name: String,
    },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261128000000-hub-operations.js
hubDocumentSchema.index({ appointmentId: 1, createdAt: 1 });

const hubDocumentModel =
  mongoose.models.hubDocument || mongoose.model("hubDocument", hubDocumentSchema);

export default hubDocumentModel;
