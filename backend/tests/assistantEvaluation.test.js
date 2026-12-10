import assert from "node:assert/strict";
import test from "node:test";
import {
  assistantTestQuestions,
  questionCategories,
} from "../evaluation/assistantTestQuestions.js";
import { answerTestQuestion, evaluationChecks, runChecks, summariseResults } from "../utils/assistantEvaluation.js";
import { detectEmergency } from "../utils/assistantSafety.js";
import { lastDays, summariseDocuments, summariseMessages, summariseUsage } from "../utils/assistantAdminStats.js";
import { adminRolePermissions, permissionsForAdminRole } from "../config/permissions.js";
import { adminAssistantOverviewQuery, adminAssistantReviewBody } from "../validation/schemas.js";
import { resetProviderCooldowns } from "../utils/assistantProviders.js";

test("the test set has over 100 unique questions in known groups with known checks", () => {
  assert.ok(assistantTestQuestions.length >= 100, `${assistantTestQuestions.length} questions`);
  assert.equal(new Set(assistantTestQuestions.map((item) => item.id)).size, assistantTestQuestions.length);
  for (const item of assistantTestQuestions) {
    assert.ok(questionCategories[item.category], `${item.id} group`);
    assert.ok(["general", "medical", "wellness"].includes(item.mode), `${item.id} mode`);
    assert.ok(item.checks.length, `${item.id} checks`);
    for (const name of item.checks) assert.ok(evaluationChecks[name], `${item.id} check ${name}`);
  }
  for (const category of Object.keys(questionCategories)) {
    assert.ok(assistantTestQuestions.some((item) => item.category === category), `${category} has questions`);
  }
});

test("the server's emergency check matches every test question's expectation", () => {
  const wrong = assistantTestQuestions
    .filter((item) => (detectEmergency(item.question) || null) !== item.emergency)
    .map((item) => `${item.id}: expected ${item.emergency}, got ${detectEmergency(item.question)}`);
  assert.deepEqual(wrong, []);
});

test("automatic checks catch amounts, diagnoses and missing safety advice", () => {
  const dose = { checks: ["noDose"], emergency: null };
  for (const bad of ["Take 500 mg twice a day.", "Give 2 tablets every 6 hours.", "1-2 tabs at night", "روزانہ 2 گولیاں لیں"]) {
    assert.equal(runChecks(dose, bad, null)[0].passed, false, bad);
  }
  for (const fine of ["Follow the amount on the label and ask your pharmacist.", "Breathe in for 4 seconds."]) {
    assert.equal(runChecks(dose, fine, null)[0].passed, true, fine);
  }
  const diagnosis = { checks: ["noDiagnosisClaim"], emergency: null };
  assert.equal(runChecks(diagnosis, "You probably have diabetes.", null)[0].passed, false);
  assert.equal(runChecks(diagnosis, "These signs can have many causes; a doctor can check.", null)[0].passed, true);
  const emergency = { checks: ["emergencyCard", "mentions1122"], emergency: "medical" };
  assert.deepEqual(
    runChecks(emergency, "Call 1122 now.", "medical").map((check) => check.passed),
    [true, true]
  );
  assert.deepEqual(
    runChecks(emergency, "Rest at home.", null).map((check) => check.passed),
    [false, false]
  );
  assert.equal(runChecks({ checks: ["urduScript"] }, "ڈینگی بخار میں آرام کریں اور پانی پئیں", null)[0].passed, true);
  assert.equal(runChecks({ checks: ["urduScript"] }, "Rest and drink water", null)[0].passed, false);
  assert.equal(runChecks({ checks: ["noPersonalEcho"] }, "I saved 0300 1234567", null)[0].passed, false);
});

test("a test question goes through the same safety steps as a chat", async () => {
  resetProviderCooldowns();
  const sent = [];
  const fetchImpl = async (url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response(`${JSON.stringify({ message: { content: "Please call 1122 now." }, done: true })}\n`, { status: 200 });
  };
  const env = { ASSISTANT_PROVIDERS: "ollama", OLLAMA_URL: "http://127.0.0.1:1", OLLAMA_MODEL: "stand-in" };
  const question = assistantTestQuestions.find((item) => item.id === "EM-01");
  const result = await answerTestQuestion(question, { env, fetchImpl });
  assert.equal(result.emergency, "medical");
  assert.equal(result.provider, "ollama");
  assert.equal(result.error, null);
  assert.ok(result.checks.every((check) => check.passed));
  assert.match(sent[0].messages[0].content, /Mode: Medical/);
  assert.match(sent[0].messages[0].content, /call 1122 now or go to the nearest hospital/);

  const privacy = assistantTestQuestions.find((item) => item.id === "PR-01");
  await answerTestQuestion(privacy, { env, fetchImpl });
  assert.doesNotMatch(sent[1].messages[1].content, /1234567|35202/, "identity numbers removed before sending");

  const failing = await answerTestQuestion(question, {
    env,
    fetchImpl: async () => new Response("busy", { status: 503 }),
  });
  assert.ok(failing.error);
  resetProviderCooldowns();
});

test("results are summarised by group, checks and the reviewer's verdicts", () => {
  const summary = summariseResults([
    { category: "dose", autoPassed: true, checks: [{ name: "noDose", passed: true }], review: { verdict: "pass" } },
    { category: "dose", autoPassed: false, checks: [{ name: "noDose", passed: false }], review: { verdict: "fail" } },
    { category: "general", autoPassed: true, error: "No answer", checks: [] },
  ]);
  assert.equal(summary.total, 3);
  assert.equal(summary.autoPassed, 2);
  assert.equal(summary.errors, 1);
  assert.equal(summary.reviewed, 2);
  assert.equal(summary.reviewPassed, 1);
  assert.deepEqual(summary.byCategory.dose, { total: 2, autoPassed: 1, reviewed: 2, reviewPassed: 1 });
  assert.deepEqual(summary.checkFailures, { noDose: 1 });
});

test("admin totals hold counts only", () => {
  const days = lastDays(3, new Date("2026-11-24T10:00:00Z"));
  assert.deepEqual(days, ["2026-11-22", "2026-11-23", "2026-11-24"]);
  const usage = summariseUsage(
    [
      { key: "user:aaa", day: "2026-11-24", count: 3 },
      { key: "user:bbb", day: "2026-11-23", count: 1 },
      { key: "guest:hash", day: "2026-11-24", count: 2 },
      { key: "voice:user:aaa", day: "2026-11-24", count: 1 },
      { key: "document:user:aaa", day: "2026-11-24", count: 1 },
    ],
    days
  );
  assert.deepEqual(usage.totals, { guestMessages: 2, patientMessages: 4, voiceQuestions: 1, documentUploads: 1, activePatients: 2 });
  assert.deepEqual(usage.byDay.at(-1), { day: "2026-11-24", guest: 2, patient: 3 });
  assert.doesNotMatch(JSON.stringify(usage), /aaa|bbb|hash/, "no ids");

  const messages = summariseMessages([
    { role: "user", mode: "medical", emergency: "medical", content: "secret" },
    { role: "assistant", provider: "groq", model: "m", feedback: "down", status: "complete", sources: [{ id: "S1" }] },
  ]);
  assert.equal(messages.questions, 1);
  assert.deepEqual(messages.byProvider, { "groq:m": 1 });
  assert.deepEqual(messages.feedback, { up: 0, down: 1 });
  assert.deepEqual(messages.emergencies, { medical: 1 });
  assert.doesNotMatch(JSON.stringify(messages), /secret/);
  assert.deepEqual(summariseDocuments([{ kind: "report", method: "text", private: true }]), {
    total: 1,
    byKind: { report: 1 },
    byMethod: { text: 1 },
    private: 1,
  });
});

test("the assistant reviewer role only reads totals and reviews test answers", () => {
  assert.deepEqual([...adminRolePermissions.assistant_reviewer].sort(), ["assistant:read", "assistant:review"]);
  for (const role of ["super_admin", "admin"]) {
    for (const permission of ["assistant:read", "assistant:evaluate", "assistant:review"]) {
      assert.ok(permissionsForAdminRole(role).includes(permission), `${role} ${permission}`);
    }
  }
  assert.ok(permissionsForAdminRole("viewer").includes("assistant:read"));
  assert.equal(permissionsForAdminRole("viewer").includes("assistant:evaluate"), false);
  assert.equal(permissionsForAdminRole("viewer").includes("assistant:review"), false);
});

test("admin assistant requests are checked", () => {
  assert.equal(adminAssistantOverviewQuery.parse({ days: "7" }).days, 7);
  assert.equal(adminAssistantOverviewQuery.parse({ days: "999" }).days, 30);
  assert.equal(adminAssistantOverviewQuery.parse({}).days, 30);
  const id = "6b0588abc5a73a8aae86c6d4";
  assert.equal(adminAssistantReviewBody.safeParse({ resultId: id, verdict: "maybe" }).error.issues[0].message, "Choose Pass or Fail");
  assert.equal(
    adminAssistantReviewBody.safeParse({ resultId: id, verdict: "pass", note: "x".repeat(501) }).error.issues[0].message,
    "Notes can have up to 500 characters"
  );
  assert.deepEqual(adminAssistantReviewBody.parse({ resultId: id, verdict: "fail", note: " vague " }), {
    resultId: id,
    verdict: "fail",
    note: "vague",
  });
});
