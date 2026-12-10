import mongoose from "mongoose";

// Phase 7A. In-app notifications. Each one names an event type and a few
// small parameters (ids, names, a time); the apps turn the type into text in
// the reader's language. Never store clinical content here (no medicines,
// results, diagnoses or notes): notifications may later be sent by SMS or
// email, which are not private channels.
export const notificationRecipientRoles = ["user", "doctor"];

export const notificationTypes = [
  // Patient (recipientRole "user")
  "appointment-approved",
  "appointment-cancelled",
  "appointment-reminder",
  "visit-record-ready",
  "lab-report-ready",
  "lab-order-cancelled",
  "pharmacy-prescription-approved",
  "pharmacy-prescription-rejected",
  "pharmacy-order-ready",
  "pharmacy-order-out-for-delivery",
  "pharmacy-order-cancelled",
  "payment-received",
  "forum-question-answered",
  // Doctor (recipientRole "doctor")
  "appointment-requested",
  "appointment-cancelled-by-patient",
  "appointment-rescheduled-by-patient",
  "records-shared",
];

const notificationSchema = new mongoose.Schema(
  {
    recipientRole: { type: String, enum: notificationRecipientRoles, required: true },
    recipientId: { type: String, required: true },
    type: { type: String, enum: notificationTypes, required: true },
    // Small display values only: ids, names, a time, who acted.
    params: { type: Object, default: {} },
    // In-app route the notification opens, e.g. "/my-appointments".
    link: { type: String, default: "" },
    // Same event never notifies twice (reminders, retried requests).
    dedupeKey: { type: String },
    readAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Also created in production by migrations/20261201000000-notifications.js
notificationSchema.index({ recipientRole: 1, recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientRole: 1, recipientId: 1, readAt: 1 });
notificationSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } }
);

const notificationModel =
  mongoose.models.notification || mongoose.model("notification", notificationSchema);

export default notificationModel;
