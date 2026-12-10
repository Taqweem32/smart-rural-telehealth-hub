import doctorModel from "../model/doctorModel.js";
import forumAnswerModel from "../model/forumAnswerModel.js";
import forumQuestionModel from "../model/forumQuestionModel.js";
import { recordAudit } from "../utils/audit.js";
import { isObjectId } from "../utils/inputs.js";
import { notify } from "../utils/notifications.js";
import {
  answerView,
  answerViewForAdmin,
  doctorCanAnswer,
  forumDailyQuestionLimit,
  forumListFilter,
  forumPageSize,
  patientCanRead,
  questionView,
  questionViewForAdmin,
} from "../utils/healthForum.js";

// Health forum: patients ask, doctors whose registration was checked answer.
// Asker identity never reaches doctors, other patients or moderators.

const fail = (res, status, message) => res.status(status).json({ success: false, message });

const serverError = (res, error) => {
  console.error(error);
  return fail(res, 500, "An unexpected server error occurred");
};

const questionFields =
  "userId title details patient speciality city visibility answerCount lastAnsweredAt removedAt hiddenAt hiddenReason createdAt";
const answerFields =
  "questionId doctorId doctorName doctorSpeciality doctorImage body hiddenAt hiddenReason createdAt";

const page = (query) => query?.page || 1;

const listPage = async (filter, query) => {
  const [rows, total] = await Promise.all([
    forumQuestionModel
      .find(filter)
      .select(questionFields)
      .sort({ createdAt: -1 })
      .skip((page(query) - 1) * forumPageSize)
      .limit(forumPageSize)
      .lean(),
    forumQuestionModel.countDocuments(filter),
  ]);
  return { rows, total, page: page(query), pageSize: forumPageSize };
};

const visibleAnswers = (questionId) =>
  forumAnswerModel
    .find({ questionId, hiddenAt: { $exists: false } })
    .select(answerFields)
    .sort({ createdAt: 1 })
    .lean();

// ---------------------------------------------------------------- patients

// GET /api/forum/questions  (questions other patients chose to share)
export const listForumQuestions = async (req, res) => {
  try {
    const query = req.validQuery || {};
    const filter = { ...forumListFilter(query), visibility: "community" };
    const result = await listPage(filter, query);
    return res.json({
      success: true,
      questions: result.rows.map((row) => questionView(row, { viewerUserId: req.userId })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// GET /api/forum/questions/mine
export const listMyForumQuestions = async (req, res) => {
  try {
    const query = req.validQuery || {};
    const filter = { userId: String(req.userId), removedAt: { $exists: false } };
    const result = await listPage(filter, query);
    return res.json({
      success: true,
      questions: result.rows.map((row) => questionView(row, { viewerUserId: req.userId })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// GET /api/forum/questions/:questionId
export const getForumQuestion = async (req, res) => {
  try {
    const { questionId } = req.params;
    if (!isObjectId(questionId)) return fail(res, 404, "Question not found");
    const question = await forumQuestionModel.findById(questionId).select(questionFields).lean();
    if (!patientCanRead(question, req.userId)) return fail(res, 404, "Question not found");
    const answers = await visibleAnswers(question._id);
    return res.json({
      success: true,
      question: questionView(question, { viewerUserId: req.userId }),
      answers: answers.map((answer) => answerView(answer)),
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// POST /api/forum/questions
export const createForumQuestion = async (req, res) => {
  try {
    const { title, details, gender, age, askingFor, speciality, city, visibility } = req.body;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = await forumQuestionModel.countDocuments({
      userId: String(req.userId),
      createdAt: { $gte: since },
    });
    if (recent >= forumDailyQuestionLimit) {
      return fail(res, 429, "You can ask up to 5 questions a day");
    }
    const question = await forumQuestionModel.create({
      userId: String(req.userId),
      title,
      details,
      patient: { gender, age, askingFor },
      speciality,
      city,
      visibility,
    });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "forum-question.create",
      targetType: "forum-question",
      targetId: question._id,
      details: { visibility },
    });
    return res.status(201).json({
      success: true,
      message: "Your question was posted. A doctor will answer it here.",
      questionId: String(question._id),
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// POST /api/forum/questions/remove  { questionId }
// The asker takes their question down; it is kept (not deleted) for the record.
export const removeMyForumQuestion = async (req, res) => {
  try {
    const question = await forumQuestionModel.findOneAndUpdate(
      { _id: req.body.questionId, userId: String(req.userId), removedAt: { $exists: false } },
      { $set: { removedAt: new Date() } },
      { new: true }
    );
    if (!question) return fail(res, 404, "Question not found");
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "forum-question.remove",
      targetType: "forum-question",
      targetId: question._id,
    });
    return res.json({ success: true, message: "Question removed" });
  } catch (error) {
    return serverError(res, error);
  }
};

// ----------------------------------------------------------------- doctors

const loadAnsweringDoctor = (doctorId) =>
  doctorModel
    .findById(doctorId)
    .select("name speciality image approvalStatus credentialStatus")
    .lean();

// GET /api/doctor/forum/questions?status=&speciality=&q=&page=
// Doctors see every question that is not hidden or removed (private ones
// too: the asker posted them for doctors to answer), never the asker.
export const listForumQuestionsForDoctor = async (req, res) => {
  try {
    const query = req.validQuery || {};
    const filter = forumListFilter(query);
    if (query.status === "mine") {
      const mine = await forumAnswerModel
        .find({ doctorId: req.doctorId })
        .select("questionId")
        .sort({ createdAt: -1 })
        .limit(500)
        .lean();
      filter._id = { $in: mine.map((answer) => answer.questionId) };
    }
    const [doctor, result] = await Promise.all([
      loadAnsweringDoctor(req.doctorId),
      listPage(filter, query),
    ]);
    const answered = new Set(
      (
        await forumAnswerModel
          .find({ doctorId: req.doctorId, questionId: { $in: result.rows.map((row) => row._id) } })
          .select("questionId")
          .lean()
      ).map((answer) => String(answer.questionId))
    );
    return res.json({
      success: true,
      canAnswer: doctorCanAnswer(doctor),
      questions: result.rows.map((row) => ({
        ...questionView(row),
        answeredByMe: answered.has(String(row._id)),
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// GET /api/doctor/forum/questions/:questionId
export const getForumQuestionForDoctor = async (req, res) => {
  try {
    const { questionId } = req.params;
    if (!isObjectId(questionId)) return fail(res, 404, "Question not found");
    const question = await forumQuestionModel
      .findOne({ _id: questionId, hiddenAt: { $exists: false }, removedAt: { $exists: false } })
      .select(questionFields)
      .lean();
    if (!question) return fail(res, 404, "Question not found");
    const [doctor, answers] = await Promise.all([
      loadAnsweringDoctor(req.doctorId),
      // Visible answers, plus this doctor's own even if hidden by moderators.
      forumAnswerModel
        .find({
          questionId: question._id,
          $or: [{ hiddenAt: { $exists: false } }, { doctorId: req.doctorId }],
        })
        .select(answerFields)
        .sort({ createdAt: 1 })
        .lean(),
    ]);
    return res.json({
      success: true,
      canAnswer: doctorCanAnswer(doctor),
      question: questionView(question),
      answers: answers.map((answer) => answerView(answer, { viewerDoctorId: req.doctorId })),
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// POST /api/doctor/forum/answers  { questionId, body }
export const answerForumQuestion = async (req, res) => {
  try {
    const { questionId, body } = req.body;
    const doctor = await loadAnsweringDoctor(req.doctorId);
    if (!doctorCanAnswer(doctor)) {
      return fail(res, 403, "Only doctors whose registration has been checked can answer questions");
    }
    const question = await forumQuestionModel
      .findOne({ _id: questionId, hiddenAt: { $exists: false }, removedAt: { $exists: false } })
      .select("userId")
      .lean();
    if (!question) return fail(res, 404, "Question not found");
    let answer;
    try {
      answer = await forumAnswerModel.create({
        questionId: question._id,
        doctorId: String(req.doctorId),
        doctorName: doctor.name || "",
        doctorSpeciality: doctor.speciality || "",
        doctorImage: doctor.image || "",
        body,
      });
    } catch (error) {
      if (error?.code === 11000) return fail(res, 409, "You have already answered this question");
      throw error;
    }
    await forumQuestionModel.updateOne(
      { _id: question._id },
      { $inc: { answerCount: 1 }, $set: { lastAnsweredAt: answer.createdAt || new Date() } }
    );
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "forum-answer.create",
      targetType: "forum-question",
      targetId: question._id,
    });
    notify({
      recipientRole: "user",
      recipientId: question.userId,
      type: "forum-question-answered",
      params: { doctorName: doctor.name, questionId: question._id },
      link: `/health-forum/questions/${question._id}`,
      dedupeKey: `forum-answer:${answer._id}`,
    });
    return res.status(201).json({ success: true, message: "Answer posted" });
  } catch (error) {
    return serverError(res, error);
  }
};

// ------------------------------------------------------------------ admins

// GET /api/admin/forum?status=&page=
export const listForumForAdmin = async (req, res) => {
  try {
    const query = req.validQuery || {};
    const filter = {};
    if (query.status === "visible") filter.hiddenAt = { $exists: false };
    if (query.status === "hidden") filter.hiddenAt = { $exists: true };
    const result = await listPage(filter, query);
    const answers = await forumAnswerModel
      .find({ questionId: { $in: result.rows.map((row) => row._id) } })
      .select(answerFields)
      .sort({ createdAt: 1 })
      .lean();
    const byQuestion = new Map();
    for (const answer of answers) {
      const key = String(answer.questionId);
      byQuestion.set(key, [...(byQuestion.get(key) || []), answerViewForAdmin(answer)]);
    }
    return res.json({
      success: true,
      questions: result.rows.map((row) => ({
        ...questionViewForAdmin(row),
        answers: byQuestion.get(String(row._id)) || [],
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    });
  } catch (error) {
    return serverError(res, error);
  }
};

// POST /api/admin/forum/moderate  { kind, id, hidden, reason }
// Hide or show again; nothing is deleted. Repeating a decision is harmless.
export const moderateForumPost = async (req, res) => {
  try {
    const { kind, id, hidden, reason } = req.body;
    const model = kind === "question" ? forumQuestionModel : forumAnswerModel;
    const update = hidden
      ? { $set: { hiddenAt: new Date(), hiddenReason: reason } }
      : { $unset: { hiddenAt: "", hiddenReason: "" } };
    const changed = await model.findOneAndUpdate(
      { _id: id, hiddenAt: { $exists: !hidden } },
      update,
      { new: true }
    );
    if (!changed) {
      const exists = await model.exists({ _id: id });
      if (!exists) return fail(res, 404, kind === "question" ? "Question not found" : "Answer not found");
      return res.json({ success: true, message: "Forum post updated" });
    }
    // A hidden answer no longer counts as an answer to the question.
    if (kind === "answer") {
      await forumQuestionModel.updateOne(
        { _id: changed.questionId, ...(hidden ? { answerCount: { $gt: 0 } } : {}) },
        { $inc: { answerCount: hidden ? -1 : 1 } }
      );
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: "forum.moderate",
      targetType: kind === "question" ? "forum-question" : "forum-answer",
      targetId: id,
      details: { hidden },
    });
    return res.json({ success: true, message: "Forum post updated" });
  } catch (error) {
    return serverError(res, error);
  }
};
