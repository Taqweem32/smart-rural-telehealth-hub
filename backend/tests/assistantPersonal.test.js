import assert from "node:assert/strict";
import test from "node:test";
import userModel from "../model/userModel.js";
import appointmentModel from "../model/appointmentModel.js";
import { ageFromDob, personalContext, profileLines, visitLines } from "../utils/assistantPersonal.js";
import { buildSystemPrompt } from "../utils/assistantPrompts.js";
import { assistantChatBody } from "../validation/schemas.js";

const now = new Date("2026-11-24T10:00:00Z");

test("age comes only from a real date of birth", () => {
  assert.equal(ageFromDob("1986-11-24", now), 40);
  assert.equal(ageFromDob("1986-11-25", now), 39);
  assert.equal(ageFromDob("Not Selected", now), null);
  assert.equal(ageFromDob("2030-01-01", now), null);
  assert.equal(ageFromDob(undefined, now), null);
});

test("the shared profile is labelled patient-reported, with amounts and numbers removed", () => {
  const lines = profileLines(
    {
      dob: "1986-11-24",
      gender: "Female",
      bloodGroup: "B+",
      conditions: ["Diabetes"],
      allergies: ["Penicillin"],
      currentMedications: ["Metformin 500 mg twice daily", "call 0300 1234567"],
      name: "Sample Person",
      phone: "0300 7654321",
    },
    now
  ).join("\n");
  assert.match(lines, /patient-reported, not checked by a doctor/);
  assert.match(lines, /age 40, gender female, blood group B\+/);
  assert.match(lines, /Allergies: Penicillin/);
  assert.match(lines, /Metformin/);
  assert.doesNotMatch(lines, /500|twice|0300|Sample Person/);
  assert.match(profileLines({}, now).join("\n"), /no age or gender given[\s\S]*Allergies: none listed/);
  assert.deepEqual(profileLines(null), []);
});

test("only upcoming visits are shared, without names", () => {
  const lines = visitLines(
    [
      { slotDate: "1_11_2026", slotTime: "10:00", scheduledAt: new Date("2026-11-01T10:00:00Z"), docData: { speciality: "Dermatologist" } },
      {
        slotDate: "28_11_2026",
        slotTime: "15:30",
        scheduledAt: new Date("2026-11-28T10:30:00Z"),
        consultationType: "clinic",
        approvalStatus: "pending",
        docData: { speciality: "General physician", name: "Dr. Sample" },
        patientProfile: { kind: "dependent", name: "Sample Child" },
      },
      { slotDate: "26_11_2026", slotTime: "09:00", timeZone: "UTC", docData: { speciality: "Pediatricians" } },
    ],
    now
  );
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Upcoming visit 1: Pediatricians, video call, on 26\/11\/2026 at 09:00\./);
  assert.match(lines[1], /General physician, clinic visit, .*\(for a family member\), waiting for the doctor to confirm/);
  assert.doesNotMatch(lines.join("\n"), /Dermatologist|Dr\. Sample|Sample Child/);
  assert.deepEqual(visitLines([], now), ["Upcoming visits on this website: none booked."]);
});

test("personal details are read only for the items chosen", async (t) => {
  const originalUser = userModel.findById;
  const originalFind = appointmentModel.find;
  t.after(() => {
    userModel.findById = originalUser;
    appointmentModel.find = originalFind;
  });
  const calls = [];
  const chain = (value) => ({ select: () => ({ lean: async () => value }) });
  userModel.findById = (id) => {
    calls.push(["user", String(id)]);
    return chain({ dob: "1986-11-24", allergies: ["Penicillin"] });
  };
  appointmentModel.find = (filter) => {
    calls.push(["appointments", filter]);
    return { sort: () => ({ limit: () => chain([]) }) };
  };

  assert.deepEqual(await personalContext({ userId: "u1", items: [] }), []);
  assert.deepEqual(await personalContext({ userId: null, items: ["profile"] }), []);
  assert.equal(calls.length, 0, "nothing is read without a choice");

  const profileOnly = (await personalContext({ userId: "u1", items: ["profile"], now })).join("\n");
  assert.match(profileOnly, /chose to share these details/);
  assert.match(profileOnly, /never diagnose from them/);
  assert.match(profileOnly, /Allergies: Penicillin/);
  assert.doesNotMatch(profileOnly, /Upcoming visit/);
  assert.deepEqual(calls, [["user", "u1"]]);

  const both = (await personalContext({ userId: "u1", items: ["profile", "appointments"], now })).join("\n");
  assert.match(both, /none booked/);
  const filter = calls.at(-1)[1];
  assert.equal(filter.userId, "u1", "only the patient's own visits");
  assert.deepEqual(filter.cancelled, { $ne: true });
});

test("sharing needs consent; stopping does not", () => {
  const base = { mode: "medical", message: "hi" };
  assert.equal(
    assistantChatBody.safeParse({ ...base, share: { items: ["profile"] } }).error.issues[0].message,
    "Tick the box to agree before sharing your health details"
  );
  assert.equal(
    assistantChatBody.safeParse({ ...base, share: { items: ["records"], consent: true } }).error.issues[0].message,
    "Choose what to share: your health profile or your upcoming visits"
  );
  assert.deepEqual(
    assistantChatBody.safeParse({ ...base, share: { items: ["profile", "profile", "appointments"], consent: true } }).data.share,
    { items: ["profile", "appointments"] }
  );
  assert.deepEqual(assistantChatBody.safeParse({ ...base, share: { items: [] } }).data.share, { items: [] });
});

test("Wellness mode is supportive and never diagnoses or suggests medicines", () => {
  const prompt = buildSystemPrompt({ mode: "wellness" });
  assert.match(prompt, /Mode: Wellness/);
  assert.match(prompt, /not a therapist/);
  assert.match(prompt, /Never diagnose|never diagnose/);
  assert.match(prompt, /never suggest or comment on medicines/);
  // Live check (A6): a sleeping-pill question was skipped, not answered.
  assert.match(prompt, /do not skip the question: say kindly that only a doctor can advise about medicines/);
  assert.match(prompt, /psychologist or psychiatrist/);
  assert.match(prompt, /1122/);
  assert.doesNotMatch(prompt, /Mode: Medical|Mode: General/);
  assert.match(buildSystemPrompt({ mode: "unknown" }), /Mode: General/);
});
