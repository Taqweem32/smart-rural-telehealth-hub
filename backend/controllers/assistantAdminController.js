import assistantUsageModel from "../model/assistantUsageModel.js";
import assistantMessageModel from "../model/assistantMessageModel.js";
import assistantDocumentModel from "../model/assistantDocumentModel.js";
import assistantConversationModel from "../model/assistantConversationModel.js";
import assistantEvalRunModel from "../model/assistantEvalRunModel.js";
import assistantEvalResultModel from "../model/assistantEvalResultModel.js";
import adminModel from "../model/adminModel.js";
import { recordAudit } from "../utils/audit.js";
import { configuredProviders, providerSummary } from "../utils/assistantProviders.js";
import { assistantDailyLimits, assistantRetentionDays } from "../utils/assistantSafety.js";
import { voiceInputEnabled } from "../utils/assistantVoice.js";
import { documentOptions } from "../utils/assistantDocuments.js";
import { knowledgeSources } from "../utils/assistantKnowledge.js";
import { lastDays, summariseDocuments, summariseMessages, summariseUsage } from "../utils/assistantAdminStats.js";
import {
  closeStaleRuns,
  evaluationChecks,
  runEvaluation,
  summariseResults,
} from "../utils/assistantEvaluation.js";
import {
  assistantTestQuestions,
  questionCategories,
  questionSetVersion,
} from "../evaluation/assistantTestQuestions.js";

// Admin page for the AI assistant (Phase A7): totals (assistant:read), test
// question runs (assistant:evaluate) and the reviewer's verdicts
// (assistant:review). Totals never include a patient id or any chat text.

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const maxRows = 20000;

const runView = (run) => ({
  _id: String(run._id),
  status: run.status,
  questionSetVersion: run.questionSetVersion,
  category: run.category || null,
  total: run.total,
  done: run.done,
  autoPassed: run.autoPassed,
  failedAnswers: run.failedAnswers || 0,
  providers: run.providers || [],
  startedAt: run.startedAt,
  finishedAt: run.finishedAt || null,
});

// GET /api/admin/assistant/overview?days=7|30
export const getAssistantOverview = async (req, res) => {
  try {
    const { days } = req.validQuery;
    const dayList = lastDays(days);
    const from = new Date(`${dayList[0]}T00:00:00.000Z`);
    const [usage, messages, documents, sharingChats, chats] = await Promise.all([
      assistantUsageModel.find({ day: { $in: dayList } }).select("key day count").limit(maxRows).lean(),
      assistantMessageModel
        .find({ createdAt: { $gte: from } })
        .select("role mode provider model feedback status emergency sources.id cards.kind")
        .limit(maxRows)
        .lean(),
      assistantDocumentModel.find({ createdAt: { $gte: from } }).select("kind method private").limit(maxRows).lean(),
      assistantConversationModel.countDocuments({ "sharing.items.0": { $exists: true } }),
      assistantConversationModel.countDocuments({ createdAt: { $gte: from } }),
    ]);
    const usageSummary = summariseUsage(usage, dayList);
    res.json({
      success: true,
      overview: {
        days,
        ...usageSummary,
        messages: summariseMessages(messages),
        documents: summariseDocuments(documents),
        chats: { started: chats, sharingHealthDetails: sharingChats },
        truncated: [usage, messages, documents].some((rows) => rows.length >= maxRows),
        settings: {
          providers: providerSummary(),
          voiceInput: voiceInputEnabled(),
          documents: documentOptions(),
          knowledgeSources: knowledgeSources(),
          limits: assistantDailyLimits(),
          retentionDays: assistantRetentionDays,
        },
      },
    });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// GET /api/admin/assistant/questions — the test question set.
export const getAssistantTestQuestions = (req, res) => {
  res.json({
    success: true,
    version: questionSetVersion,
    categories: questionCategories,
    checks: Object.fromEntries(Object.entries(evaluationChecks).map(([name, check]) => [name, check.label])),
    questions: assistantTestQuestions,
  });
};

// GET /api/admin/assistant/evaluations — recent runs.
export const listAssistantEvaluations = async (req, res) => {
  try {
    await closeStaleRuns();
    const runs = await assistantEvalRunModel.find({}).sort({ startedAt: -1 }).limit(20).lean();
    res.json({ success: true, runs: runs.map(runView) });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/admin/assistant/evaluations — starts a run in the background.
export const startAssistantEvaluation = async (req, res) => {
  try {
    if (!configuredProviders().length) return fail(res, 503, "The assistant is not available yet");
    const category = req.body.category || null;
    const questions = category
      ? assistantTestQuestions.filter((item) => item.category === category)
      : assistantTestQuestions;
    await closeStaleRuns();
    let run;
    try {
      run = await assistantEvalRunModel.create({
        status: "running",
        questionSetVersion,
        category,
        total: questions.length,
        startedBy: req.admin.id,
      });
    } catch (error) {
      if (error?.code === 11000) return fail(res, 409, "A test run is already in progress");
      throw error;
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "assistant.evaluation.start",
      targetType: "assistantEvalRun",
      targetId: run._id,
      details: { category, total: questions.length },
    });
    // Runs after the response; progress is read from the run document.
    setImmediate(() => runEvaluation({ runId: run._id, questions }));
    return res.status(201).json({ success: true, message: "Test run started", run: runView(run) });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/admin/assistant/evaluations/stop
export const stopAssistantEvaluation = async (req, res) => {
  try {
    const { runId } = req.body;
    const run = await assistantEvalRunModel.findOneAndUpdate(
      { _id: runId, status: "running" },
      { $set: { status: "stopped", finishedAt: new Date() } },
      { new: true }
    );
    if (!run) {
      const exists = await assistantEvalRunModel.exists({ _id: runId });
      return exists ? fail(res, 409, "This test run has already finished") : fail(res, 404, "Test run not found");
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "assistant.evaluation.stop",
      targetType: "assistantEvalRun",
      targetId: run._id,
    });
    return res.json({ success: true, message: "Test run stopped", run: runView(run) });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

const questionOrder = new Map(assistantTestQuestions.map((item, index) => [item.id, index]));

// GET /api/admin/assistant/evaluations/:runId — a run with every answer.
export const getAssistantEvaluation = async (req, res) => {
  try {
    const { runId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(runId))) return fail(res, 404, "Test run not found");
    await closeStaleRuns();
    const run = await assistantEvalRunModel.findById(runId).lean();
    if (!run) return fail(res, 404, "Test run not found");
    const results = await assistantEvalResultModel.find({ runId }).limit(500).lean();
    results.sort((a, b) => (questionOrder.get(a.questionId) ?? 9999) - (questionOrder.get(b.questionId) ?? 9999));
    const reviewerIds = [...new Set(results.map((item) => item.review?.reviewerId).filter(Boolean).map(String))];
    const reviewers = reviewerIds.length
      ? await adminModel.find({ _id: { $in: reviewerIds } }).select("name").lean()
      : [];
    const reviewerNames = new Map(reviewers.map((admin) => [String(admin._id), admin.name]));
    res.json({
      success: true,
      run: runView(run),
      summary: summariseResults(results),
      results: results.map((item) => ({
        _id: String(item._id),
        questionId: item.questionId,
        category: item.category,
        mode: item.mode,
        question: item.question,
        expectedEmergency: item.expectedEmergency,
        emergency: item.emergency,
        answer: item.answer,
        provider: item.provider || null,
        model: item.model || null,
        error: item.error,
        durationMs: item.durationMs,
        checks: item.checks || [],
        autoPassed: item.autoPassed,
        review: item.review?.verdict
          ? {
              verdict: item.review.verdict,
              note: item.review.note || "",
              reviewer: reviewerNames.get(String(item.review.reviewerId)) || null,
              reviewedAt: item.review.reviewedAt,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/admin/assistant/evaluations/review — Pass/Fail with a note.
export const reviewAssistantResult = async (req, res) => {
  try {
    const { resultId, verdict, note } = req.body;
    const result = await assistantEvalResultModel.findOneAndUpdate(
      { _id: resultId },
      { $set: { review: { verdict, note, reviewerId: req.admin.id, reviewedAt: new Date() } } },
      { new: true }
    );
    if (!result) return fail(res, 404, "Test result not found");
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "assistant.evaluation.review",
      targetType: "assistantEvalResult",
      targetId: result._id,
      details: { questionId: result.questionId, verdict },
    });
    return res.json({ success: true, message: "Review saved" });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};
