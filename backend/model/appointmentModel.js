import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  docId: { type: String, required: true },
  bookingSource: {
    type: String,
    enum: ["online", "hub"],
    default: "online",
  },
  hubId: { type: String },
  patientContactPhone: { type: String },
  slotDate: { type: String, required: true },
  slotTime: { type: String, required: true },
  timeZone: { type: String, default: "UTC" },
  scheduledAt: { type: Date },
  userData: { type: Object, required: true },
  docData: { type: Object, required: true },
  amount: { type: Number, required: true },
  date: { type: Number, required: true },
  cancelled: { type: Boolean, default: false },
  approvalStatus: {
    type: String,
    enum: ["pending", "approved", "rejected"],
    default: "pending",
  },
  approvedAt: { type: Date },
  payment: { type: Boolean, default: false },
  paymentStatus: {
    type: String,
    enum: ["unpaid", "deferred", "paid"],
    default: "unpaid",
  },
  paymentProvider: { type: String },
  paymentReference: { type: String },
  paymentPaidAt: { type: Date },
  meetingEndedAt: { type: Date },
  isCompleted: { type: Boolean, default: false },
  // Who the visit is for (Phase 3). Missing on older appointments, which are
  // always for the account holder. A snapshot, like userData.
  patientProfile: {
    kind: { type: String, enum: ["self", "dependent"] },
    dependentId: { type: String },
    name: { type: String },
    relationship: { type: String },
    dob: { type: String },
    gender: { type: String },
  },
  // Phase 4A. Missing on older appointments, which are video visits.
  consultationType: {
    type: String,
    enum: ["video", "audio", "clinic"],
    default: "video",
  },
  // Earlier completed visit with the same doctor that this one follows up.
  followUpOf: { type: String },
  // Recorded after the visit time passed without a consultation: by the
  // doctor when the patient did not attend, or (Phase 4B) by the patient
  // when the meeting's join records show the doctor never joined.
  noShow: {
    party: { type: String, enum: ["patient", "doctor"] },
    recordedAt: { type: Date },
    recordedBy: { type: String, enum: ["doctor", "patient"] },
  },
  // Phase 4B. First time each side joined the online meeting room, written
  // by the meeting socket. Missing on older appointments.
  attendance: {
    patientJoinedAt: { type: Date },
    doctorJoinedAt: { type: Date },
  },
  // Phase 4B. Booked through "See a doctor now" while the doctor offered
  // instant visits; starts within minutes and is approved on booking.
  isInstant: { type: Boolean },
  cancelledAt: { type: Date },
  cancelledBy: { type: String, enum: ["patient", "doctor", "admin", "hub"] },
  rescheduleCount: { type: Number, default: 0 },
  rescheduleHistory: {
    type: [
      {
        _id: false,
        fromScheduledAt: Date,
        toScheduledAt: Date,
        by: { type: String, enum: ["patient", "doctor", "admin", "hub"] },
        at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
});

// Also created in production by migrations/20261123000000-core-indexes.js
appointmentSchema.index({ docId: 1, scheduledAt: 1 });
appointmentSchema.index({ userId: 1, scheduledAt: -1 });
appointmentSchema.index({ hubId: 1, bookingSource: 1, scheduledAt: 1 });
// Also created in production by migrations/20261201000000-notifications.js
// (the reminder job's query).
appointmentSchema.index({ approvalStatus: 1, scheduledAt: 1 });
// Also created in production by migrations/20261126000000-follow-up-index.js
appointmentSchema.index(
  { followUpOf: 1 },
  { partialFilterExpression: { followUpOf: { $exists: true } } }
);

const appointmentModel =
  mongoose.models.appointment ||
  mongoose.model("appointment", appointmentSchema);

export default appointmentModel;
