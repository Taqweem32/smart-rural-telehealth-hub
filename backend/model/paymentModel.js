import mongoose from "mongoose";

// Phase 7B. One row per online payment attempt (the payment ledger). The
// amount always comes from the server (the appointment fee or order total),
// never from the browser. A payment is "paid" only when the provider
// confirms it; test-provider payments are marked isTest and never count as
// money received.
export const paymentPurposes = ["appointment", "lab-order", "pharmacy-order"];
export const paymentStatuses = ["pending", "paid", "failed", "cancelled"];

const actorSchema = new mongoose.Schema(
  { kind: String, id: String, name: String },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    purpose: { type: String, enum: paymentPurposes, required: true },
    targetId: { type: String, required: true },
    // Display only (doctor, laboratory or pharmacy name).
    payeeName: { type: String, default: "" },
    amountRs: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "PKR" },
    provider: { type: String, required: true },
    isTest: { type: Boolean, default: false },
    status: { type: String, enum: paymentStatuses, default: "pending" },
    providerReference: { type: String, default: "" },
    failureReason: { type: String, default: "" },
    paidAt: { type: Date },
    // Set when the paid item could not take the payment (already paid, or
    // cancelled meanwhile) or was cancelled after payment. Refunds happen
    // outside the platform until a provider with refunds is integrated; an
    // admin records them here.
    refund: {
      status: { type: String, enum: ["none", "due", "refunded"], default: "none" },
      reason: { type: String, default: "" },
      dueAt: Date,
      recordedAt: Date,
      recordedBy: actorSchema,
      note: { type: String, default: "" },
    },
    history: {
      type: [
        {
          _id: false,
          status: String,
          at: { type: Date, default: Date.now },
          note: { type: String, default: "" },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261202000000-payments.js
paymentSchema.index({ userId: 1, createdAt: -1 });
paymentSchema.index({ purpose: 1, targetId: 1, status: 1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ "refund.status": 1, createdAt: -1 });

const paymentModel = mongoose.models.payment || mongoose.model("payment", paymentSchema);

export default paymentModel;
