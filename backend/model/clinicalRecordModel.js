import mongoose from "mongoose";

const medicationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    strength: { type: String, trim: true, default: "", maxlength: 80 },
    dosage: { type: String, required: true, trim: true, maxlength: 120 },
    frequency: { type: String, required: true, trim: true, maxlength: 120 },
    duration: { type: String, required: true, trim: true, maxlength: 120 },
    instructions: { type: String, trim: true, default: "", maxlength: 500 },
  },
  { _id: false }
);

const labTestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    instructions: { type: String, trim: true, default: "", maxlength: 500 },
  },
  { _id: false }
);

const clinicalRecordSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "appointment",
      required: true,
      unique: true,
      index: true,
    },
    patientId: { type: String, required: true, index: true },
    doctorId: { type: String, required: true, index: true },
    diagnosis: { type: String, trim: true, default: "", maxlength: 1000 },
    notes: { type: String, trim: true, default: "", maxlength: 3000 },
    medications: { type: [medicationSchema], default: [] },
    labTests: { type: [labTestSchema], default: [] },
    // Doctor's follow-up advice (Phase 3). The patient books it themselves.
    followUp: {
      inDays: { type: Number, min: 1, max: 365 },
      note: { type: String, trim: true, default: "", maxlength: 500 },
    },
    // Phase 8C: 1 for the first save, +1 per edit; earlier versions are in
    // clinicalrecordrevisions. Records saved before 8C have no version (= 1).
    version: { type: Number, min: 1 },
  },
  { timestamps: true }
);

const clinicalRecordModel =
  mongoose.models.clinicalRecord ||
  mongoose.model("clinicalRecord", clinicalRecordSchema);

export default clinicalRecordModel;
