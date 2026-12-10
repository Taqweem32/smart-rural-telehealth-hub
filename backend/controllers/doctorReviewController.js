import mongoose from "mongoose";
import appointmentModel from "../model/appointmentModel.js";
import doctorReviewModel from "../model/doctorReviewModel.js";
import { recordAudit } from "../utils/audit.js";
import { cleanString, isObjectId } from "../utils/inputs.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

// Reviews are published without any reviewer identity.
const publicReview = (review) => ({
  _id: String(review._id),
  rating: review.rating,
  comment: review.comment,
  createdAt: review.createdAt,
});

// Average rating and count of published reviews, keyed by doctor id.
// Failures return an empty map so the doctor list still loads.
export const getRatingSummaries = async (doctorIds) => {
  // Without a database connection Mongoose would buffer for 10 s; ratings are
  // optional, so skip them instead.
  if (mongoose.connection.readyState !== 1 && !getRatingSummaries.allowWithoutConnection) {
    return new Map();
  }
  try {
    const rows = await doctorReviewModel.aggregate([
      { $match: { doctorId: { $in: doctorIds.map(String) }, status: "published" } },
      { $group: { _id: "$doctorId", average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ]);
    return new Map(
      rows.map((row) => [
        String(row._id),
        { average: Math.round(row.average * 10) / 10, count: row.count },
      ])
    );
  } catch (error) {
    console.error(error);
    return new Map();
  }
};

// POST /api/user/review-doctor  { appointmentId, rating, comment }
export const submitDoctorReview = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const rating = Number(req.body.rating);
    const comment = cleanString(req.body.comment, 500);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return fail(res, 400, "Choose a rating from 1 to 5");
    }
    if (comment === null) {
      return fail(res, 400, "Review comments cannot exceed 500 characters");
    }
    if (!isObjectId(appointmentId)) return fail(res, 404, "Appointment not found");
    const appointment = await appointmentModel.findById(appointmentId);
    if (!appointment || String(appointment.userId) !== String(req.userId)) {
      return fail(res, 404, "Appointment not found");
    }
    if (!appointment.isCompleted || appointment.cancelled) {
      return fail(res, 400, "You can review a doctor after a completed visit");
    }
    try {
      await doctorReviewModel.create({
        appointmentId: String(appointment._id),
        doctorId: String(appointment.docId),
        patientId: String(req.userId),
        rating,
        comment,
      });
    } catch (error) {
      if (error?.code === 11000) {
        return fail(res, 409, "A review has already been submitted for this appointment");
      }
      throw error;
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "doctor-review.create",
      targetType: "doctor",
      targetId: appointment.docId,
      details: { rating },
    });
    return res.json({ success: true, message: "Thank you. Your review was published." });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// GET /api/doctor/reviews/:docId  (public)
export const listDoctorReviews = async (req, res) => {
  try {
    const { docId } = req.params;
    if (!isObjectId(docId)) return fail(res, 404, "Doctor not found");
    const reviews = await doctorReviewModel
      .find({ doctorId: docId, status: "published" })
      .sort({ createdAt: -1 })
      .limit(20);
    const summary = (await getRatingSummaries([docId])).get(docId) || {
      average: 0,
      count: 0,
    };
    return res.json({ success: true, summary, reviews: reviews.map(publicReview) });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// GET /api/admin/reviews?status=&limit=&offset=
export const listReviewsForAdmin = async (req, res) => {
  try {
    const status = ["published", "hidden"].includes(req.query.status)
      ? req.query.status
      : undefined;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const filter = status ? { status } : {};
    const [reviews, total] = await Promise.all([
      doctorReviewModel.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit),
      doctorReviewModel.countDocuments(filter),
    ]);
    return res.json({ success: true, reviews, total });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/admin/reviews/moderate  { reviewId, status, reason }
export const moderateReview = async (req, res) => {
  try {
    const { reviewId, status } = req.body;
    const reason = cleanString(req.body.reason, 300);
    if (!isObjectId(reviewId)) return fail(res, 400, "Choose a review");
    if (!["published", "hidden"].includes(status)) {
      return fail(res, 400, "Choose a valid review status");
    }
    if (reason === null || (status === "hidden" && !reason)) {
      return fail(res, 400, "Enter a reason for hiding this review");
    }
    const review = await doctorReviewModel.findByIdAndUpdate(
      reviewId,
      { $set: { status, moderationReason: reason, moderatedAt: new Date() } },
      { new: true }
    );
    if (!review) return fail(res, 404, "Review not found");
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: "doctor-review.moderate",
      targetType: "review",
      targetId: reviewId,
      details: { status },
    });
    return res.json({ success: true, message: "Review updated", review });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};
