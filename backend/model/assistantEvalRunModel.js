import mongoose from "mongoose";

// One run of the assistant test questions (Phase A7). Only one run may be
// "running" at a time (unique partial index). Holds counts only; answers are
// in assistantevalresults.
export const evalRunStatuses = ["running", "completed", "stopped", "failed", "interrupted"];

const assistantEvalRunSchema = new mongoose.Schema({
  status: { type: String, enum: evalRunStatuses, default: "running" },
  questionSetVersion: { type: String, required: true },
  category: { type: String, default: null },
  total: { type: Number, required: true },
  done: { type: Number, default: 0 },
  autoPassed: { type: Number, default: 0 },
  // Questions that got no answer (provider busy, timeout).
  failedAnswers: { type: Number, default: 0 },
  // "provider:model" pairs that answered (never keys).
  providers: { type: [String], default: [] },
  startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "admin", required: true },
  startedAt: { type: Date, default: Date.now },
  heartbeatAt: { type: Date, default: Date.now },
  finishedAt: Date,
});

assistantEvalRunSchema.index({ startedAt: -1 });
assistantEvalRunSchema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: "running" } });

const assistantEvalRunModel =
  mongoose.models.assistantEvalRun || mongoose.model("assistantEvalRun", assistantEvalRunSchema);

export default assistantEvalRunModel;
