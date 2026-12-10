import assert from "node:assert/strict";
import test from "node:test";
import auditLogModel from "../model/auditLogModel.js";
import doctorModel from "../model/doctorModel.js";
import forumAnswerModel from "../model/forumAnswerModel.js";
import forumQuestionModel from "../model/forumQuestionModel.js";
import notificationModel from "../model/notificationModel.js";
import { permissionsForAdminRole } from "../config/permissions.js";
import { recordAudit } from "../utils/audit.js";
import { notify } from "../utils/notifications.js";
import {
  answerForumQuestion,
  createForumQuestion,
  getForumQuestion,
  moderateForumPost,
} from "../controllers/healthForumController.js";
import {
  doctorCanAnswer,
  forumListFilter,
  patientCanRead,
  questionView,
} from "../utils/healthForum.js";
import { forumAnswerBody, forumModerateBody, forumQuestionBody } from "../validation/schemas.js";

// Health forum: patients ask, doctors whose registration was checked answer.

const createResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  const originalAudit = recordAudit.allowWithoutConnection;
  const originalNotify = notify.allowWithoutConnection;
  recordAudit.allowWithoutConnection = true;
  notify.allowWithoutConnection = true;
  try {
    await run();
  } finally {
    for (const [target, key, value] of originals) target[key] = value;
    recordAudit.allowWithoutConnection = originalAudit;
    notify.allowWithoutConnection = originalNotify;
  }
};

const id = (n) => n.toString(16).padStart(24, "0");
const quiet = [
  [auditLogModel, "create", async () => ({})],
];

const validQuestion = {
  title: "Headache every morning for a week",
  details: "I wake up with a dull headache most mornings. It goes away by noon.",
  gender: "female",
  askingFor: "self",
  age: 34,
  speciality: "General physician",
  city: "Multan",
  visibility: "private",
  agree: true,
};

test("question requests: lengths, age, speciality list, explicit agreement", () => {
  assert.equal(forumQuestionBody.safeParse(validQuestion).success, true);
  const parsed = forumQuestionBody.parse({ ...validQuestion, speciality: undefined, city: undefined });
  assert.equal(parsed.speciality, "");
  assert.equal(parsed.city, "");
  for (const change of [
    { title: "Too short" },
    { details: "short" },
    { age: 12.5 },
    { age: 121 },
    { age: "34" },
    { gender: "unknown" },
    { askingFor: "neighbour" },
    { speciality: "Astrologer" },
    { visibility: "public" },
    { agree: false },
  ]) {
    assert.equal(forumQuestionBody.safeParse({ ...validQuestion, ...change }).success, false, JSON.stringify(change));
  }
  assert.equal(
    forumQuestionBody.safeParse({ ...validQuestion, agree: undefined }).error.issues[0].message,
    "Agree to the forum rules to post your question"
  );
});

test("answer and moderation requests", () => {
  assert.equal(forumAnswerBody.safeParse({ questionId: id(1), body: "x".repeat(19) }).success, false);
  assert.equal(forumAnswerBody.safeParse({ questionId: id(1), body: "x".repeat(20) }).success, true);
  assert.equal(forumModerateBody.safeParse({ kind: "answer", id: id(1), hidden: true }).success, false);
  assert.equal(
    forumModerateBody.safeParse({ kind: "answer", id: id(1), hidden: true, reason: "Personal details" }).success,
    true
  );
  assert.equal(forumModerateBody.safeParse({ kind: "question", id: id(1), hidden: false }).success, true);
});

test("only approved doctors with a checked registration may answer", () => {
  assert.equal(doctorCanAnswer({ credentialStatus: "verified" }), true);
  assert.equal(doctorCanAnswer({ approvalStatus: "approved", credentialStatus: "verified" }), true);
  assert.equal(doctorCanAnswer({ approvalStatus: "approved", credentialStatus: "submitted" }), false);
  assert.equal(doctorCanAnswer({ approvalStatus: "pending", credentialStatus: "verified" }), false);
  assert.equal(doctorCanAnswer(null), false);
});

test("reading rules: own questions, shared questions, never the asker's id", () => {
  const question = { _id: id(1), userId: "patient-1", visibility: "private", title: "T", patient: {} };
  assert.equal(patientCanRead(question, "patient-1"), true);
  assert.equal(patientCanRead(question, "patient-2"), false);
  assert.equal(patientCanRead({ ...question, visibility: "community" }, "patient-2"), true);
  assert.equal(patientCanRead({ ...question, visibility: "community", hiddenAt: new Date() }, "patient-2"), false);
  assert.equal(patientCanRead({ ...question, removedAt: new Date() }, "patient-1"), false);
  const mine = questionView(question, { viewerUserId: "patient-1" });
  const theirs = questionView({ ...question, visibility: "community" }, { viewerUserId: "patient-2" });
  assert.equal(mine.mine, true);
  assert.equal(mine.visibility, "private");
  assert.equal(theirs.mine, false);
  assert.equal("visibility" in theirs, false);
  assert.equal("userId" in mine, false);
  assert.equal("userId" in theirs, false);
});

test("list filters skip hidden/removed posts and escape search text", () => {
  const filter = forumListFilter({ status: "unanswered", speciality: "Dermatologist", q: "a+b (c)" });
  assert.deepEqual(filter.hiddenAt, { $exists: false });
  assert.deepEqual(filter.removedAt, { $exists: false });
  assert.equal(filter.answerCount, 0);
  assert.equal(filter.speciality, "Dermatologist");
  assert.equal(filter.title.$regex, "a\\+b \\(c\\)");
  assert.deepEqual(forumListFilter({ status: "answered" }).answerCount, { $gt: 0 });
});

test("posting: stored for the signed-in patient, five a day at most", async () => {
  let created;
  let recent = 0;
  await withStubs(
    [
      ...quiet,
      [forumQuestionModel, "countDocuments", async () => recent],
      [forumQuestionModel, "create", async (doc) => (created = { _id: id(9), ...doc })],
    ],
    async () => {
      const body = forumQuestionBody.parse(validQuestion);
      const res = createResponse();
      await createForumQuestion({ userId: "patient-1", body: { ...body, userId: "someone-else" } }, res);
      assert.equal(res.statusCode, 201);
      assert.equal(created.userId, "patient-1");
      assert.deepEqual(created.patient, { gender: "female", age: 34, askingFor: "self" });
      assert.equal(created.visibility, "private");

      recent = 5;
      created = undefined;
      const limited = createResponse();
      await createForumQuestion({ userId: "patient-1", body }, limited);
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.body.message, "You can ask up to 5 questions a day");
      assert.equal(created, undefined);
    }
  );
});

test("another patient's private question is not found; a shared one hides the asker", async () => {
  const stored = {
    _id: id(1),
    userId: "patient-1",
    title: "Question title here",
    details: "Details",
    patient: { gender: "male", age: 40, askingFor: "self" },
    visibility: "private",
    answerCount: 1,
  };
  let question = stored;
  await withStubs(
    [
      [forumQuestionModel, "findById", () => chain(question)],
      [
        forumAnswerModel,
        "find",
        () => chain([{ _id: id(2), doctorId: "doctor-1", doctorName: "Dr. A", body: "General advice text" }]),
      ],
    ],
    async () => {
      const hidden = createResponse();
      await getForumQuestion({ userId: "patient-2", params: { questionId: id(1) } }, hidden);
      assert.equal(hidden.statusCode, 404);

      question = { ...stored, visibility: "community" };
      const shown = createResponse();
      await getForumQuestion({ userId: "patient-2", params: { questionId: id(1) } }, shown);
      assert.equal(shown.statusCode, 200);
      assert.equal(JSON.stringify(shown.body).includes("patient-1"), false);
      assert.equal(JSON.stringify(shown.body).includes("doctor-1"), false);
      assert.equal(shown.body.answers[0].doctorName, "Dr. A");
    }
  );
});

test("answering: registration check, one answer per doctor, asker notified", async () => {
  let doctor = { _id: "doctor-1", name: "Dr. A", speciality: "General physician", credentialStatus: "submitted" };
  let createError;
  const answers = [];
  const notifications = [];
  let increments = 0;
  await withStubs(
    [
      ...quiet,
      [doctorModel, "findById", () => chain(doctor)],
      [forumQuestionModel, "findOne", () => chain({ _id: id(1), userId: "patient-1" })],
      [
        forumAnswerModel,
        "create",
        async (doc) => {
          if (createError) throw createError;
          const answer = { _id: id(answers.length + 10), createdAt: new Date(), ...doc };
          answers.push(answer);
          return answer;
        },
      ],
      [forumQuestionModel, "updateOne", async () => (increments += 1)],
      [notificationModel, "create", async (doc) => (notifications.push(doc), doc)],
    ],
    async () => {
      const req = { doctorId: "doctor-1", body: { questionId: id(1), body: "Please see a doctor in person soon." } };
      const refused = createResponse();
      await answerForumQuestion(req, refused);
      assert.equal(refused.statusCode, 403);
      assert.equal(answers.length, 0);

      doctor = { ...doctor, credentialStatus: "verified" };
      const posted = createResponse();
      await answerForumQuestion(req, posted);
      assert.equal(posted.statusCode, 201);
      assert.equal(answers[0].doctorName, "Dr. A");
      assert.equal(answers[0].doctorId, "doctor-1");
      assert.equal(increments, 1);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(notifications.length, 1);
      assert.equal(notifications[0].recipientId, "patient-1");
      assert.equal(notifications[0].type, "forum-question-answered");
      assert.deepEqual(Object.keys(notifications[0].params).sort(), ["doctorName", "questionId"]);

      createError = Object.assign(new Error("duplicate"), { code: 11000 });
      const again = createResponse();
      await answerForumQuestion(req, again);
      assert.equal(again.statusCode, 409);
      assert.equal(increments, 1);
    }
  );
});

test("hiding an answer removes it from the count once; repeating is harmless", async () => {
  let current = { _id: id(2), questionId: id(1) };
  const counts = [];
  await withStubs(
    [
      ...quiet,
      [forumAnswerModel, "findOneAndUpdate", async () => current],
      [forumAnswerModel, "exists", async () => ({ _id: id(2) })],
      [forumQuestionModel, "updateOne", async (filter, update) => counts.push([filter, update])],
    ],
    async () => {
      const body = { kind: "answer", id: id(2), hidden: true, reason: "Personal details" };
      const res = createResponse();
      await moderateForumPost({ admin: { id: "admin-1" }, body }, res);
      assert.equal(res.body.success, true);
      assert.deepEqual(counts[0][1], { $inc: { answerCount: -1 } });
      assert.deepEqual(counts[0][0].answerCount, { $gt: 0 });

      current = null; // already hidden: the guarded update matches nothing
      const again = createResponse();
      await moderateForumPost({ admin: { id: "admin-1" }, body }, again);
      assert.equal(again.body.success, true);
      assert.equal(counts.length, 1);
    }
  );
});

test("forum moderation is for admins, not viewers", () => {
  assert.equal(permissionsForAdminRole("admin").includes("forum:moderate"), true);
  assert.equal(permissionsForAdminRole("super_admin").includes("forum:read"), true);
  assert.equal(permissionsForAdminRole("viewer").includes("forum:read"), false);
});
