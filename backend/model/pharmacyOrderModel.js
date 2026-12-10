import mongoose from "mongoose";

// Phase 6B: a patient's medicine order at one pharmacy.
//   pending-verification  has prescription-only medicines; a pharmacist must
//                         check the linked prescription first
//   confirmed             ready to be prepared (no check needed, or approved)
//   preparing -> ready-for-pickup | out-for-delivery -> completed
//   cancelled             by the patient (before preparing) or the pharmacy
//   rejected              a pharmacist refused the prescription (with reason)
// Stock is reserved when the order is placed and returned once if the order
// is cancelled or rejected (`stockReleased`).
export const pharmacyOrderStatuses = [
  "pending-verification",
  "confirmed",
  "preparing",
  "ready-for-pickup",
  "out-for-delivery",
  "completed",
  "cancelled",
  "rejected",
];

const actorSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["patient", "pharmacy-staff", "system"], required: true },
    id: { type: String, default: "" },
    name: { type: String, default: "" },
  },
  { _id: false }
);

const itemSchema = new mongoose.Schema(
  {
    medicineId: { type: String, required: true },
    name: { type: String, required: true },
    genericName: { type: String, default: "" },
    strength: { type: String, default: "" },
    form: { type: String, default: "" },
    prescriptionRequired: { type: Boolean, default: true },
    quantity: { type: Number, required: true, min: 1, max: 100 },
    priceRs: { type: Number, required: true, min: 0 },
    lineTotalRs: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const prescribedSchema = new mongoose.Schema(
  {
    name: String,
    strength: String,
    dosage: String,
    frequency: String,
    duration: String,
  },
  { _id: false }
);

const pharmacyOrderSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    patient: {
      kind: { type: String, enum: ["self", "dependent"], default: "self" },
      dependentId: { type: String, default: "" },
      name: { type: String, default: "" },
      accountName: { type: String, default: "" },
      phone: { type: String, default: "" },
    },
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: "serviceProvider", required: true },
    providerName: { type: String, default: "" },
    items: { type: [itemSchema], default: [] },
    itemsTotalRs: { type: Number, required: true, min: 0 },
    deliveryFeeRs: { type: Number, default: 0, min: 0 },
    totalRs: { type: Number, required: true, min: 0 },
    // Copy of the doctor's prescription (a clinical record of the patient's
    // own appointment) the order relies on.
    prescription: {
      appointmentId: { type: String },
      doctorId: { type: String },
      doctorName: { type: String },
      issuedAt: { type: Date },
      medicines: { type: [prescribedSchema], default: undefined },
    },
    verification: {
      status: { type: String, enum: ["not-needed", "pending", "approved", "rejected"], default: "not-needed" },
      at: Date,
      by: actorSchema,
      note: { type: String, default: "" },
    },
    fulfilment: {
      method: { type: String, enum: ["pickup", "delivery"], required: true },
      address: {
        line1: { type: String, default: "" },
        city: { type: String, default: "" },
        phone: { type: String, default: "" },
      },
    },
    status: { type: String, enum: pharmacyOrderStatuses, required: true },
    statusHistory: {
      type: [
        new mongoose.Schema(
          { status: String, at: Date, by: actorSchema, note: { type: String, default: "" } },
          { _id: false }
        ),
      ],
      default: [],
    },
    payment: {
      status: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
      method: { type: String, default: "" },
      // Phase 7B: online payments link to the payments ledger.
      paymentId: { type: String },
      isTest: { type: Boolean },
      recordedAt: Date,
      recordedBy: actorSchema,
    },
    stockReleased: { type: Boolean, default: false },
    cancellation: {
      at: Date,
      by: actorSchema,
      reason: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

pharmacyOrderSchema.index({ userId: 1, createdAt: -1 });
pharmacyOrderSchema.index({ providerId: 1, status: 1, createdAt: -1 });
pharmacyOrderSchema.index({ "prescription.appointmentId": 1 });

const pharmacyOrderModel =
  mongoose.models.pharmacyOrder || mongoose.model("pharmacyOrder", pharmacyOrderSchema);

export default pharmacyOrderModel;
