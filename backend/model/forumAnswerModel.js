import mongoose from "mongoose";

// Health forum: one doctor's answer to a question. Only approved doctors
// whose registration an admin checked may answer. Answers are not edited or
// deleted (a traceable record of what the doctor said); moderators hide them.
// The doctor's name, speciality and picture are copies made when answering.
const forumAnswerSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "forumQuestion", required: true },
    doctorId: { type: String, required: true },
    doctorName: { type: String, default: "", maxlength: 120 },
    doctorSpeciality: { type: String, default: "", maxlength: 80 },
    doctorImage: { type: String, default: "" },
    body: { type: String, required: true, trim: true, maxlength: 3000 },
    hiddenAt: { type: Date },
    hiddenReason: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261204000000-health-forum.js
forumAnswerSchema.index({ questionId: 1, doctorId: 1 }, { unique: true });
forumAnswerSchema.index({ doctorId: 1, createdAt: -1 });

const forumAnswerModel =
  mongoose.models.forumAnswer || mongoose.model("forumAnswer", forumAnswerSchema);

export default forumAnswerModel;
