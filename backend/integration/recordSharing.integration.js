import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import { futureSlot, integrationSkipReason, settle, startTestServer } from "./harness.js";

// Phase 8C through the real HTTP API: a doctor edits a visit record (the
// earlier version is kept), the patient shares it with another doctor for
// a new visit, that doctor reads it, and the patient stops sharing.
const skip = integrationSkipReason || false;
let api;
let close;
let models;
const password = "Doctor-Test-Pass-1";
const patient = { name: "Sharing Patient", email: "sharing.patient@integration.test", password: "Patient-Pass-1" };
const state = {};

const makeDoctor = async (name, email, speciality) =>
  models.doctor.create({
    name,
    email,
    password: await bcrypt.hash(password, 4),
    image: "https://example.invalid/doctor.png",
    speciality,
    degree: "MBBS",
    experience: "5 Years",
    about: "Test doctor",
    fee: 1000,
    address: { line1: "Test street", line2: "Lahore" },
    date: Date.now(),
  });

before(async () => {
  if (skip) return;
  ({ api, close } = await startTestServer("sharing"));
  models = {
    doctor: (await import("../model/doctorModel.js")).default,
    appointment: (await import("../model/appointmentModel.js")).default,
  };
  const author = await makeDoctor("Dr. Author", "author@integration.test", "General physician");
  const reader = await makeDoctor("Dr. Reader", "reader@integration.test", "Dermatologist");
  state.authorId = String(author._id);
  state.readerId = String(reader._id);

  const registered = await api.post("/api/user/register", patient);
  state.patientToken = registered.body.token;
  const profile = await api.get("/api/user/get-profile", { headers: { token: state.patientToken } });
  state.userId = String(profile.body.userData._id);

  // An earlier, finished and paid visit with the first doctor.
  const earlier = await models.appointment.create({
    userId: state.userId,
    docId: state.authorId,
    slotDate: "2_11_2026",
    slotTime: "10:00",
    scheduledAt: new Date("2026-11-02T05:00:00Z"),
    userData: { name: patient.name, email: patient.email },
    docData: { name: "Dr. Author", speciality: "General physician" },
    amount: 1000,
    date: Date.now(),
    approvalStatus: "approved",
    payment: true,
    meetingEndedAt: new Date("2026-11-02T05:30:00Z"),
    isCompleted: true,
  });
  state.earlierId = String(earlier._id);

  for (const [name, email] of [["author", "author@integration.test"], ["reader", "reader@integration.test"]]) {
    const login = await api.post("/api/doctor/login", { email, password });
    state[`${name}Token`] = login.body.token;
  }
});

after(async () => {
  if (close) await close();
});

const recordBody = (diagnosis, medicine) => ({
  diagnosis,
  notes: "",
  medications: [{ name: medicine, strength: "", dosage: "1 tablet", frequency: "Twice daily", duration: "5 days", instructions: "" }],
  labTests: [],
});

test("editing a visit record keeps the earlier version", { skip }, async () => {
  const headers = { dtoken: state.authorToken };
  const first = await api.post(`/api/doctor/clinical-record/${state.earlierId}`, recordBody("First note", "Medicine A"), { headers });
  assert.equal(first.body.success, true, first.body.message);
  assert.equal(first.body.record.version, 1);

  const second = await api.post(`/api/doctor/clinical-record/${state.earlierId}`, recordBody("Corrected note", "Medicine B"), { headers });
  assert.equal(second.body.success, true, second.body.message);
  assert.equal(second.body.record.version, 2);
  state.recordId = String(second.body.record._id);

  const history = await api.get(`/api/doctor/clinical-record/${state.earlierId}/history`, { headers });
  assert.equal(history.body.success, true);
  assert.equal(history.body.revisions.length, 1);
  assert.equal(history.body.revisions[0].version, 1);
  assert.equal(history.body.revisions[0].medications[0].name, "Medicine A");

  const otherDoctor = await api.get(`/api/doctor/clinical-record/${state.earlierId}/history`, { headers: { dtoken: state.readerToken } });
  assert.equal(otherDoctor.status, 404);
});

test("without consent another doctor sees no earlier records", { skip }, async () => {
  const { slotDate } = futureSlot(4);
  const booked = await api.post(
    "/api/user/book-appointment",
    { docId: state.readerId, slotDate, slotTime: "11:00", timeZone: "Asia/Karachi" },
    { headers: { token: state.patientToken } }
  );
  assert.equal(booked.body.success, true, booked.body.message);
  state.newVisitId = String(booked.body.appointment._id);

  const headers = { dtoken: state.readerToken };
  const summary = await api.get(`/api/doctor/patient-summary/${state.newVisitId}`, { headers });
  assert.deepEqual(summary.body.summary.history, []);
  const shared = await api.get(`/api/doctor/shared-records/${state.newVisitId}`, { headers });
  assert.equal(shared.body.shared, false);
  assert.deepEqual(shared.body.records, []);
});

test("the patient chooses records and a time limit; the doctor is told", { skip }, async () => {
  const headers = { token: state.patientToken };
  const options = await api.get(`/api/user/record-sharing/${state.newVisitId}`, { headers });
  assert.equal(options.body.canShare, true);
  assert.equal(options.body.doctorName, "Dr. Reader");
  assert.deepEqual(options.body.records.map((item) => item.recordId), [state.recordId]);
  assert.equal(options.body.share, null);

  const badDays = await api.post("/api/user/record-sharing", { appointmentId: state.newVisitId, recordIds: [state.recordId], days: 365 }, { headers });
  assert.equal(badDays.status, 400);

  const shared = await api.post("/api/user/record-sharing", { appointmentId: state.newVisitId, recordIds: [state.recordId], days: 7 }, { headers });
  assert.equal(shared.body.success, true, shared.body.message);
  assert.equal(shared.body.share.status, "active");
  const days = (new Date(shared.body.share.expiresAt) - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(days > 6.9 && days <= 7);

  await settle();
  const inbox = await api.get("/api/notifications/doctor", { headers: { dtoken: state.readerToken } });
  assert.ok(inbox.body.notifications.some((item) => item.type === "records-shared"));

  // Another patient cannot share into this visit.
  const other = await api.post("/api/user/register", { name: "Other", email: "other.sharer@integration.test", password: "Other-Pass-12" });
  const intruder = await api.post(
    "/api/user/record-sharing",
    { appointmentId: state.newVisitId, recordIds: [state.recordId], days: 7 },
    { headers: { token: other.body.token } }
  );
  assert.equal(intruder.status, 404);
});

test("the doctor reads the shared record, marked with its author and version", { skip }, async () => {
  const shared = await api.get(`/api/doctor/shared-records/${state.newVisitId}`, { headers: { dtoken: state.readerToken } });
  assert.equal(shared.body.shared, true);
  assert.equal(shared.body.records.length, 1);
  const [record] = shared.body.records;
  assert.equal(record.writtenBy, "Dr. Author");
  assert.equal(record.diagnosis, "Corrected note");
  assert.equal(record.version, 2);

  // The author doctor has no appointment for the new visit.
  const wrongDoctor = await api.get(`/api/doctor/shared-records/${state.newVisitId}`, { headers: { dtoken: state.authorToken } });
  assert.equal(wrongDoctor.status, 404);

  const mine = await api.get("/api/user/record-sharing", { headers: { token: state.patientToken } });
  assert.equal(mine.body.shares[0].views.count, 1);
});

test("stopping sharing ends the doctor's access at once; history is kept", { skip }, async () => {
  const headers = { token: state.patientToken };
  const stopped = await api.post("/api/user/record-sharing/revoke", { appointmentId: state.newVisitId }, { headers });
  assert.equal(stopped.body.success, true, stopped.body.message);
  assert.equal(stopped.body.share.status, "revoked");

  const again = await api.post("/api/user/record-sharing/revoke", { appointmentId: state.newVisitId }, { headers });
  assert.equal(again.status, 404);

  const shared = await api.get(`/api/doctor/shared-records/${state.newVisitId}`, { headers: { dtoken: state.readerToken } });
  assert.equal(shared.body.shared, false);

  const mine = await api.get("/api/user/record-sharing", { headers });
  assert.deepEqual(mine.body.shares[0].history.map((item) => item.action), ["shared", "revoked"]);
});
