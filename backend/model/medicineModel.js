import mongoose from "mongoose";

// Phase 6B: a medicine a pharmacy sells. Entries are written by the
// pharmacy's manager; the platform does not supply drug information.
// `prescriptionRequired` defaults to true so a medicine is never sold without
// a prescription by mistake; the pharmacy switches it off for over-the-counter
// items.
export const medicineForms = ["tablet", "capsule", "syrup", "injection", "cream", "drops", "inhaler", "other"];

const medicineSchema = new mongoose.Schema(
  {
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "serviceProvider",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    // Lowercase name + strength: one entry per product at a pharmacy.
    nameKey: { type: String, required: true },
    genericName: { type: String, trim: true, default: "", maxlength: 160 },
    strength: { type: String, trim: true, default: "", maxlength: 80 },
    form: { type: String, enum: medicineForms, default: "tablet" },
    category: { type: String, trim: true, default: "", maxlength: 80 },
    priceRs: { type: Number, required: true, min: 0, max: 1000000 },
    prescriptionRequired: { type: Boolean, default: true },
    stockQty: { type: Number, default: 0, min: 0, max: 1000000 },
    lowStockThreshold: { type: Number, default: 10, min: 0, max: 100000 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

medicineSchema.index({ providerId: 1, nameKey: 1 }, { unique: true });
medicineSchema.index({ providerId: 1, active: 1 });

const medicineModel =
  mongoose.models.medicine || mongoose.model("medicine", medicineSchema, "pharmacymedicines");

export default medicineModel;
