import mongoose from "mongoose";

// Phase 6A: a patient's laboratory booking. Test names and prices are copied
// at booking time (like appointment snapshots). Status changes only through
// the guarded transitions in utils/labOrders.js.
export const labOrderStatuses = [
  "booked",
  "sample-collected",
  "processing",
  "report-ready",
  "cancelled",
];
export const collectionWindows = [
  "08:00-10:00",
  "10:00-12:00",
  "12:00-14:00",
  "14:00-16:00",
  "16:00-18:00",
];

const actorSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["patient", "lab-staff", "system"], required: true },
    id: { type: String, default: "" },
    name: { type: String, default: "" },
  },
  { _id: false }
);

const orderTestSchema = new mongoose.Schema(
  {
    testId: { type: String, required: true },
    name: { type: String, required: true },
    code: { type: String, default: "" },
    sampleType: { type: String, default: "" },
    priceRs: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    storage: {
      provider: { type: String, default: "cloudinary" },
      publicId: { type: String, required: true },
      resourceType: { type: String, required: true },
      format: { type: String, default: "" },
    },
    contentType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    note: { type: String, trim: true, default: "", maxlength: 500 },
    uploadedAt: { type: Date, required: true },
    uploadedBy: actorSchema,
    publishedAt: { type: Date },
    publishedBy: actorSchema,
  },
  { _id: false }
);

const labOrderSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    patient: {
      kind: { type: String, enum: ["self", "dependent"], default: "self" },
      dependentId: { type: String },
      name: { type: String, default: "" },
      // Account holder's contact, copied at booking so the lab can reach them.
      accountName: { type: String, default: "" },
      phone: { type: String, default: "" },
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "serviceProvider",
      required: true,
    },
    providerName: { type: String, default: "" },
    tests: { type: [orderTestSchema], required: true },
    testsTotalRs: { type: Number, required: true, min: 0 },
    homeCollectionFeeRs: { type: Number, default: 0, min: 0 },
    totalRs: { type: Number, required: true, min: 0 },
    // A doctor's lab referral from one of the patient's own appointments.
    referral: {
      appointmentId: { type: String },
      doctorId: { type: String },
      doctorName: { type: String, default: "" },
      requestedTests: { type: [String], default: [] },
    },
    // The patient decides whether the referring doctor may open the report.
    shareWithDoctor: { type: Boolean, default: false },
    collection: {
      method: { type: String, enum: ["lab-visit", "home"], required: true },
      date: { type: String, required: true }, // YYYY-MM-DD, the lab's local day
      window: { type: String, enum: collectionWindows, required: true },
      address: {
        line1: { type: String, trim: true, default: "" },
        city: { type: String, trim: true, default: "" },
        phone: { type: String, trim: true, default: "" },
      },
      collectedAt: { type: Date },
      collectedBy: actorSchema,
    },
    status: { type: String, enum: labOrderStatuses, default: "booked" },
    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            status: { type: String, enum: labOrderStatuses, required: true },
            at: { type: Date, required: true },
            by: actorSchema,
            note: { type: String, default: "" },
          },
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
      recordedAt: { type: Date },
      recordedBy: actorSchema,
    },
    reports: { type: [reportSchema], default: [] },
    reportSeenAt: { type: Date },
    cancellation: {
      at: { type: Date },
      by: actorSchema,
      reason: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

labOrderSchema.index({ userId: 1, createdAt: -1 });
labOrderSchema.index({ providerId: 1, status: 1, createdAt: -1 });
labOrderSchema.index({ "referral.appointmentId": 1 });

const labOrderModel =
  mongoose.models.labOrder || mongoose.model("labOrder", labOrderSchema);

export default labOrderModel;
