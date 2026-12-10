import mongoose from "mongoose";

// A patient's review of a completed visit. One per appointment. Reviewers are
// shown publicly only as "Verified patient"; names are never published.
const doctorReviewSchema = new mongoose.Schema(
  {
    appointmentId: { type: String, required: true, unique: true },
    doctorId: { type: String, required: true },
    patientId: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, default: "", maxlength: 500 },
    status: {
      type: String,
      enum: ["published", "hidden"],
      default: "published",
    },
    moderationReason: { type: String, trim: true, default: "", maxlength: 300 },
    moderatedAt: { type: Date },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261124000000-sessions-audit-reviews-indexes.js
doctorReviewSchema.index({ doctorId: 1, status: 1, createdAt: -1 });

const doctorReviewModel =
  mongoose.models.doctorReview ||
  mongoose.model("doctorReview", doctorReviewSchema);

export default doctorReviewModel;
