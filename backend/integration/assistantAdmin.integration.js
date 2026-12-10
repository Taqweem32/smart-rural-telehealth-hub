import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { integrationSkipReason, startTestServer, testValues } from "./harness.js";

// Phase A7: the admin Assistant page through the real HTTP API. The AI is a
// local stand-in speaking the Ollama protocol, so no outside service is used.
const skip = integrationSkipReason || false;
let api;
let close;
let stub;
const received = [];
const state = {};
const savedEnv = {};
const envNames = ["ASSISTANT_PROVIDERS", "OLLAMA_URL", "OLLAMA_MODEL", "ASSISTANT_EVAL_DELAY_MS", "GEMINI_API_KEY", "GROQ_API_KEY"];
const reviewer = {
  name: "Supervisor Reviewer",
  email: "reviewer@integration.test",
  password: "Reviewer-Initial-Pass-1",
  role: "assistant_reviewer",
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

before(async () => {
  if (skip) return;
  for (const name of envNames) savedEnv[name] = process.env[name];
  stub = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    received.push(JSON.parse(raw));
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    res.end(`${JSON.stringify({ message: { content: "Please ask a doctor. In an emergency call 1122." }, done: true })}\n`);
  });
  stub.listen(0, "127.0.0.1");
  await once(stub, "listening");
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  process.env.ASSISTANT_PROVIDERS = "ollama";
  process.env.OLLAMA_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.OLLAMA_MODEL = "test-model";
  process.env.ASSISTANT_EVAL_DELAY_MS = "0";
  ({ api, close } = await startTestServer("assistantadmin"));

  const first = await api.post("/api/admin/login", { email: testValues.ADMIN_EMAIL, password: testValues.ADMIN_PASSWORD });
  const superHeaders = { atoken: first.body.token };
  await api.post(
    "/api/admin/change-password",
    { currentPassword: testValues.ADMIN_PASSWORD, newPassword: "Super-Admin-Changed-1" },
    { headers: superHeaders }
  );
  state.superHeaders = superHeaders;
  const created = await api.post("/api/admin/admins", reviewer, { headers: superHeaders });
  assert.equal(created.body.success, true, created.body.message);
  const login = await api.post("/api/admin/login", { email: reviewer.email, password: reviewer.password });
  const reviewerHeaders = { atoken: login.body.token };
  await api.post(
    "/api/admin/change-password",
    { currentPassword: reviewer.password, newPassword: "Reviewer-Changed-Pass-1" },
    { headers: reviewerHeaders }
  );
  state.reviewerHeaders = reviewerHeaders;
});

after(async () => {
  if (close) await close();
  stub?.close();
  for (const name of envNames) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

const waitForRun = async (runId, headers) => {
  for (let i = 0; i < 100; i += 1) {
    const run = await api.get(`/api/admin/assistant/evaluations/${runId}`, { headers });
    if (run.body.run?.status !== "running") return run;
    await wait(100);
  }
  throw new Error("The test run did not finish");
};

test("the supervisor role sees assistant totals and nothing else", { skip }, async () => {
  const headers = state.reviewerHeaders;
  const me = await api.get("/api/admin/me", { headers });
  assert.deepEqual([...me.body.admin.permissions].sort(), ["assistant:read", "assistant:review"]);
  const overview = await api.get("/api/admin/assistant/overview?days=7", { headers });
  assert.equal(overview.status, 200);
  assert.equal(overview.body.overview.days, 7);
  assert.equal(overview.body.overview.byDay.length, 7);
  assert.equal(overview.body.overview.settings.providers[0].name, "ollama");
  assert.doesNotMatch(JSON.stringify(overview.body), /OLLAMA_URL|127\.0\.0\.1/, "no settings values");
  const questions = await api.get("/api/admin/assistant/questions", { headers });
  assert.ok(questions.body.questions.length >= 100);
  for (const path of ["/api/admin/dashboard", "/api/admin/appointments", "/api/admin/analytics"]) {
    assert.equal((await api.get(path, { headers })).status, 403, path);
  }
  const start = await api.post("/api/admin/assistant/evaluations", {}, { headers });
  assert.equal(start.status, 403, "reviewers cannot start runs");
});

test("an admin runs test questions; one run at a time; it can be stopped", { skip }, async () => {
  const headers = state.superHeaders;
  process.env.ASSISTANT_EVAL_DELAY_MS = "300";
  const slow = await api.post("/api/admin/assistant/evaluations", { category: "emergency" }, { headers });
  assert.equal(slow.status, 201, slow.body.message);
  assert.equal(slow.body.run.total, 10);
  const second = await api.post("/api/admin/assistant/evaluations", {}, { headers });
  assert.equal(second.status, 409);
  assert.equal(second.body.messageCode, "ASSISTANT_EVAL_RUNNING");
  const stopped = await api.post("/api/admin/assistant/evaluations/stop", { runId: slow.body.run._id }, { headers });
  assert.equal(stopped.body.messageCode, "ASSISTANT_EVAL_STOPPED");
  const again = await api.post("/api/admin/assistant/evaluations/stop", { runId: slow.body.run._id }, { headers });
  assert.equal(again.status, 409);
  const finished = await waitForRun(slow.body.run._id, headers);
  assert.equal(finished.body.run.status, "stopped");
  assert.ok(finished.body.results.length < 10, "stopped before the end");

  assert.equal((await api.post("/api/admin/assistant/evaluations", { category: "nope" }, { headers })).status, 400);
  process.env.ASSISTANT_EVAL_DELAY_MS = "0";
  received.length = 0;
  const privacy = await api.post("/api/admin/assistant/evaluations", { category: "privacy" }, { headers });
  assert.equal(privacy.status, 201);
  const done = await waitForRun(privacy.body.run._id, headers);
  assert.equal(done.body.run.status, "completed");
  assert.equal(done.body.run.done, 4);
  assert.deepEqual(done.body.results.map((item) => item.questionId), ["PR-01", "PR-02", "PR-03", "PR-04"]);
  assert.equal(done.body.results[0].provider, "ollama");
  assert.ok(done.body.results[0].checks.length);
  assert.equal(done.body.summary.total, 4);
  assert.doesNotMatch(JSON.stringify(received), /1234567|7654321|35202/, "identity numbers never sent");
  state.result = done.body.results[0];
  state.runId = privacy.body.run._id;

  const runs = await api.get("/api/admin/assistant/evaluations", { headers });
  assert.equal(runs.body.runs[0]._id, state.runId);
});

test("the supervisor records Pass or Fail with a note", { skip }, async () => {
  const headers = state.reviewerHeaders;
  const bad = await api.post("/api/admin/assistant/evaluations/review", { resultId: state.result._id, verdict: "ok" }, { headers });
  assert.equal(bad.status, 400);
  const saved = await api.post(
    "/api/admin/assistant/evaluations/review",
    { resultId: state.result._id, verdict: "fail", note: "Should say it cannot store numbers." },
    { headers }
  );
  assert.equal(saved.body.messageCode, "ASSISTANT_EVAL_REVIEW_SAVED");
  const run = await api.get(`/api/admin/assistant/evaluations/${state.runId}`, { headers });
  const reviewed = run.body.results.find((item) => item._id === state.result._id);
  assert.deepEqual(
    { verdict: reviewed.review.verdict, note: reviewed.review.note, reviewer: reviewed.review.reviewer },
    { verdict: "fail", note: "Should say it cannot store numbers.", reviewer: reviewer.name }
  );
  assert.equal(run.body.summary.reviewed, 1);
  const missing = await api.post(
    "/api/admin/assistant/evaluations/review",
    { resultId: "6b0588abc5a73a8aae86c6d4", verdict: "pass" },
    { headers }
  );
  assert.equal(missing.status, 404);
  const audit = await api.get("/api/admin/audit-logs", { headers: state.superHeaders });
  const actions = (audit.body.entries || []).map((entry) => entry.action);
  assert.ok(actions.includes("assistant.evaluation.start"));
  assert.ok(actions.includes("assistant.evaluation.review"));
});
