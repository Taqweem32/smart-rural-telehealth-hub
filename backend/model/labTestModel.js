import mongoose from "mongoose";

// Phase 6A: a laboratory's own test catalog and prices. Preparation text is
// written by the lab; the platform does not supply clinical instructions.
export const labSampleTypes = ["blood", "urine", "stool", "swab", "sputum", "other"];

const labTestSchema = new mongoose.Schema(
  {
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "serviceProvider",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    // Lower-case copy of the name: one catalog entry per name per lab.
    nameKey: { type: String, required: true },
    code: { type: String, trim: true, default: "", maxlength: 40 },
    category: { type: String, trim: true, default: "", maxlength: 80 },
    sampleType: { type: String, enum: labSampleTypes, default: "blood" },
    priceRs: { type: Number, required: true, min: 0, max: 1000000 },
    turnaroundHours: { type: Number, required: true, min: 1, max: 720 },
    preparation: { type: String, trim: true, default: "", maxlength: 500 },
    homeCollection: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

labTestSchema.index({ providerId: 1, nameKey: 1 }, { unique: true });
labTestSchema.index({ providerId: 1, active: 1 });

const labTestModel =
  mongoose.models.labTest || mongoose.model("labTest", labTestSchema);

export default labTestModel;
