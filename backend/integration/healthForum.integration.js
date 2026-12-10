import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import { integrationSkipReason, settle, startTestServer, testValues } from "./harness.js";

// Health forum through the real HTTP API: a patient asks, another patient
// sees only shared questions, a doctor without a checked registration cannot
// answer, a checked doctor answers once, and the asker is notified.
const skip = integrationSkipReason || false;
let api;
let close;
let models;
const password = "Doctor-Test-Pass-1";
const state = {};

const makeDoctor = async (name, email, credentialStatus) =>
  models.doctor.create({
    name,
    email,
    password: await bcrypt.hash(password, 4),
    image: "https://example.invalid/doctor.png",
    speciality: "General physician",
    degree: "MBBS",
    experience: "5 Years",
    about: "Test doctor",
    fee: 1000,
    address: { line1: "Test street", line2: "Lahore" },
    date: Date.now(),
    credentialStatus,
  });

const question = (overrides = {}) => ({
  title: "Headache every morning for a week",
  details: "I wake up with a dull headache most mornings. It goes away by noon.",
  gender: "female",
  askingFor: "self",
  age: 34,
  speciality: "General physician",
  city: "Multan",
  visibility: "private",
  agree: true,
  ...overrides,
});

before(async () => {
  if (skip) return;
  ({ api, close } = await startTestServer("forum"));
  models = { doctor: (await import("../model/doctorModel.js")).default };
  await makeDoctor("Dr. Checked", "checked@integration.test", "verified");
  await makeDoctor("Dr. Unchecked", "unchecked@integration.test", "submitted");
  for (const [key, email] of [["checked", "checked@integration.test"], ["unchecked", "unchecked@integration.test"]]) {
    const login = await api.post("/api/doctor/login", { email, password });
    state[`${key}Token`] = login.body.token;
  }
  for (const key of ["asker", "other"]) {
    const registered = await api.post("/api/user/register", {
      name: `Forum ${key}`,
      email: `forum.${key}@integration.test`,
      password: "Patient-Pass-1",
    });
    state[`${key}Token`] = registered.body.token;
  }
});

after(async () => {
  if (close) await close();
});

test("forum routes need a signed-in patient", { skip }, async () => {
  const response = await api.get("/api/forum/questions");
  assert.equal(response.status, 401);
});

test("private and shared questions reach the right readers", { skip }, async () => {
  const asker = { token: state.askerToken };
  const other = { token: state.otherToken };
  const privateOne = await api.post("/api/forum/questions", question(), { headers: asker });
  assert.equal(privateOne.status, 201);
  state.privateId = privateOne.body.questionId;
  const shared = await api.post("/api/forum/questions", question({ title: "Itchy rash on both arms", visibility: "community" }), { headers: asker });
  state.sharedId = shared.body.questionId;

  const missingAgreement = await api.post("/api/forum/questions", question({ agree: false }), { headers: asker });
  assert.equal(missingAgreement.status, 400);
  assert.equal(missingAgreement.body.messageCode, "FORUM_AGREE_TO_RULES");

  const community = await api.get("/api/forum/questions", { headers: other });
  assert.deepEqual(community.body.questions.map((item) => item._id), [state.sharedId]);
  assert.equal(JSON.stringify(community.body).includes("userId"), false);
  assert.equal((await api.get(`/api/forum/questions/${state.privateId}`, { headers: other })).status, 404);

  const mine = await api.get("/api/forum/questions/mine", { headers: asker });
  assert.equal(mine.body.questions.length, 2);
  assert.equal(mine.body.questions.every((item) => item.mine), true);

  // Doctors see both, private included, without the asker.
  const forDoctor = await api.get("/api/doctor/forum/questions?status=unanswered", {
    headers: { dtoken: state.checkedToken },
  });
  assert.equal(forDoctor.body.total, 2);
  assert.equal(forDoctor.body.canAnswer, true);
});

test("only a checked doctor answers, once; the asker is told", { skip }, async () => {
  const body = { questionId: state.privateId, body: "Please book a visit so a doctor can examine you." };
  const refused = await api.post("/api/doctor/forum/answers", body, { headers: { dtoken: state.uncheckedToken } });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.messageCode, "FORUM_ANSWER_NEEDS_REGISTRATION_CHECK");

  const posted = await api.post("/api/doctor/forum/answers", body, { headers: { dtoken: state.checkedToken } });
  assert.equal(posted.status, 201);
  const again = await api.post("/api/doctor/forum/answers", body, { headers: { dtoken: state.checkedToken } });
  assert.equal(again.status, 409);

  const view = await api.get(`/api/forum/questions/${state.privateId}`, { headers: { token: state.askerToken } });
  assert.equal(view.body.question.answerCount, 1);
  assert.equal(view.body.answers[0].doctorName, "Dr. Checked");

  await settle();
  const notes = await api.get("/api/notifications/my", { headers: { token: state.askerToken } });
  const note = notes.body.notifications.find((item) => item.type === "forum-question-answered");
  assert.ok(note);
  assert.equal(note.link, `/health-forum/questions/${state.privateId}`);
});

test("an admin hides an answer (with a reason) and shows it again", { skip }, async () => {
  const bootstrap = { email: testValues.ADMIN_EMAIL, password: testValues.ADMIN_PASSWORD };
  const login = await api.post("/api/admin/login", bootstrap);
  const headers = { atoken: login.body.token };
  const changed = await api.post(
    "/api/admin/change-password",
    { currentPassword: bootstrap.password, newPassword: "Forum-Admin-Changed-Pass-1" },
    { headers }
  );
  assert.equal(changed.body.success, true, changed.body.message);

  const list = await api.get("/api/admin/forum", { headers });
  assert.equal(list.status, 200);
  assert.equal(JSON.stringify(list.body).includes("userId"), false);
  const answer = list.body.questions.find((item) => item._id === state.privateId).answers[0];

  const noReason = await api.post("/api/admin/forum/moderate", { kind: "answer", id: answer._id, hidden: true }, { headers });
  assert.equal(noReason.status, 400);
  const hidden = await api.post(
    "/api/admin/forum/moderate",
    { kind: "answer", id: answer._id, hidden: true, reason: "Test moderation" },
    { headers }
  );
  assert.equal(hidden.body.success, true);
  const asker = { token: state.askerToken };
  let view = await api.get(`/api/forum/questions/${state.privateId}`, { headers: asker });
  assert.equal(view.body.answers.length, 0);
  assert.equal(view.body.question.answerCount, 0);

  await api.post("/api/admin/forum/moderate", { kind: "answer", id: answer._id, hidden: false }, { headers });
  view = await api.get(`/api/forum/questions/${state.privateId}`, { headers: asker });
  assert.equal(view.body.answers.length, 1);
  assert.equal(view.body.question.answerCount, 1);
});

test("the asker can remove their question; it disappears from every list", { skip }, async () => {
  const removed = await api.post("/api/forum/questions/remove", { questionId: state.sharedId }, { headers: { token: state.otherToken } });
  assert.equal(removed.status, 404); // not theirs
  const own = await api.post("/api/forum/questions/remove", { questionId: state.sharedId }, { headers: { token: state.askerToken } });
  assert.equal(own.status, 200);
  const community = await api.get("/api/forum/questions", { headers: { token: state.otherToken } });
  assert.equal(community.body.total, 0);
});
