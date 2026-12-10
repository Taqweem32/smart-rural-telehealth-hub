import mongoose from "mongoose";

// Health forum: a question a patient asks for any doctor to answer. The
// asker's identity is never shown; only the details below. `visibility`
// is the patient's choice: "private" (the asker and doctors only) or
// "community" (also other signed-in patients). Nothing is deleted: the asker
// removes (`removedAt`) and moderators hide (`hiddenAt`), so decisions stay
// traceable.
export const forumGenders = ["male", "female", "other"];
export const forumAskingFor = ["self", "someone-else"];
export const forumVisibilities = ["private", "community"];

const forumQuestionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    details: { type: String, required: true, trim: true, maxlength: 3000 },
    // Patient-reported, as typed by the asker.
    patient: {
      gender: { type: String, enum: forumGenders, required: true },
      age: { type: Number, min: 0, max: 120, required: true },
      askingFor: { type: String, enum: forumAskingFor, required: true },
    },
    speciality: { type: String, default: "", maxlength: 80 },
    city: { type: String, default: "", trim: true, maxlength: 60 },
    visibility: { type: String, enum: forumVisibilities, default: "private" },
    answerCount: { type: Number, default: 0, min: 0 },
    lastAnsweredAt: { type: Date },
    removedAt: { type: Date },
    hiddenAt: { type: Date },
    hiddenReason: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261204000000-health-forum.js
forumQuestionSchema.index({ visibility: 1, createdAt: -1 });
forumQuestionSchema.index({ userId: 1, createdAt: -1 });
forumQuestionSchema.index({ answerCount: 1, createdAt: -1 });

const forumQuestionModel =
  mongoose.models.forumQuestion || mongoose.model("forumQuestion", forumQuestionSchema);

export default forumQuestionModel;
