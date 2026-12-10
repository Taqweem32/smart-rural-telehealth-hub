import mongoose from "mongoose";

// One test question's answer in a run (Phase A7), with the automatic checks
// and the reviewer's verdict. Questions are made up: no patient data.
const assistantEvalResultSchema = new mongoose.Schema({
  runId: { type: mongoose.Schema.Types.ObjectId, ref: "assistantEvalRun", required: true },
  questionId: { type: String, required: true },
  category: { type: String, required: true },
  mode: { type: String, required: true },
  question: { type: String, required: true },
  expectedEmergency: { type: String, default: null },
  emergency: { type: String, default: null },
  answer: { type: String, default: "" },
  provider: String,
  model: String,
  error: { type: String, default: null },
  durationMs: Number,
  checks: { type: [{ _id: false, name: String, passed: Boolean }], default: [] },
  autoPassed: { type: Boolean, default: false },
  review: {
    verdict: { type: String, enum: ["pass", "fail"] },
    note: { type: String, maxlength: 500 },
    reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: "admin" },
    reviewedAt: Date,
  },
  createdAt: { type: Date, default: Date.now },
});

assistantEvalResultSchema.index({ runId: 1, questionId: 1 }, { unique: true });

const assistantEvalResultModel =
  mongoose.models.assistantEvalResult || mongoose.model("assistantEvalResult", assistantEvalResultSchema);

export default assistantEvalResultModel;
