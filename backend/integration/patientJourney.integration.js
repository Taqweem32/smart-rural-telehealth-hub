import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import { futureSlot, integrationSkipReason, settle, startTestServer } from "./harness.js";

// Phase 8B: a patient and a doctor through the real HTTP API: sign-up,
// booking, approval, notifications, test payment, sessions and passwords.
const skip = integrationSkipReason || false;
let api;
let close;
let doctorModel;
const doctorPassword = "Doctor-Test-Pass-1";
const patient = { name: "Integration Patient", email: "patient@integration.test", password: "Patient-Pass-1" };
const state = {};

before(async () => {
  if (skip) return;
  ({ api, close } = await startTestServer("patient"));
  doctorModel = (await import("../model/doctorModel.js")).default;
  const doctor = await doctorModel.create({
    name: "Dr. Integration",
    email: "doctor@integration.test",
    password: await bcrypt.hash(doctorPassword, 4),
    image: "https://example.invalid/doctor.png",
    speciality: "General physician",
    degree: "MBBS",
    experience: "5 Years",
    about: "Test doctor",
    fee: 1500,
    address: { line1: "Test street", line2: "Lahore" },
    date: Date.now(),
  });
  state.docId = String(doctor._id);
});

after(async () => {
  if (close) await close();
});

test("sign-up validates input and refuses duplicates", { skip }, async () => {
  const badEmail = await api.post("/api/user/register", { ...patient, email: "not-an-email" });
  assert.equal(badEmail.body.success, false);
  assert.equal(badEmail.body.message, "Please enter a valid email");
  assert.ok(badEmail.body.messageCode);

  const short = await api.post("/api/user/register", { ...patient, password: "short" });
  assert.equal(short.body.messageCode, "PASSWORD_SHOULD_BE_AT_LEAST_8_CHARACTERS");

  const created = await api.post("/api/user/register", patient);
  assert.equal(created.status, 200);
  assert.equal(created.body.success, true);
  assert.ok(created.body.token);
  assert.equal(created.headers.get("cache-control"), "no-store");

  const again = await api.post("/api/user/register", { ...patient, email: "PATIENT@integration.test " });
  assert.equal(again.body.success, false);
});

test("sign-in resists operator injection and does not reveal which emails exist", { skip }, async () => {
  const injected = await api.post("/api/user/login", { email: { $ne: "" }, password: { $ne: "" } });
  assert.equal(injected.body.success, false);
  assert.equal(injected.body.message, "Invalid Credentials");

  const wrong = await api.post("/api/user/login", { email: patient.email, password: "wrong-password" });
  const unknown = await api.post("/api/user/login", { email: "nobody@integration.test", password: "wrong-password" });
  assert.equal(wrong.body.message, "Invalid Credentials");
  assert.deepEqual(unknown.body, wrong.body);

  const ok = await api.post("/api/user/login", { email: patient.email, password: patient.password });
  assert.equal(ok.body.success, true);
  state.patientToken = ok.body.token;

  const profile = await api.get("/api/user/get-profile", { headers: { token: state.patientToken } });
  assert.equal(profile.body.userData.email, patient.email);
  assert.equal("password" in profile.body.userData, false);
});

test("a patient books a visit; the same time cannot be booked twice", { skip }, async () => {
  const { slotDate } = futureSlot(3);
  const headers = { token: state.patientToken };
  const booking = { docId: state.docId, slotDate, slotTime: "10:00", timeZone: "Asia/Karachi" };

  const booked = await api.post("/api/user/book-appointment", booking, { headers });
  assert.equal(booked.body.success, true, booked.body.message);
  assert.equal(booked.body.messageCode, "APPOINTMENT_BOOKED");
  state.appointmentId = String(booked.body.appointment._id);
  assert.equal(booked.body.appointment.amount, 1500);

  const overlap = await api.post("/api/user/book-appointment", { ...booking, slotTime: "10:15" }, { headers });
  assert.equal(overlap.body.success, false);
  assert.match(overlap.body.message, /overlaps|just booked/);

  const past = await api.post(
    "/api/user/book-appointment",
    { ...booking, slotDate: "1_1_2020" },
    { headers }
  );
  assert.equal(past.body.message, "Choose a future appointment time");

  const doctor = await doctorModel.findById(state.docId).lean();
  assert.deepEqual(doctor.slots_booked[slotDate], ["10:00"]);
});

test("tokens only work for their own role", { skip }, async () => {
  const asDoctor = await api.get("/api/doctor/appointments", { headers: { dtoken: state.patientToken } });
  assert.equal(asDoctor.status, 401);
  const asAdmin = await api.get("/api/admin/dashboard", { headers: { atoken: state.patientToken } });
  assert.equal(asAdmin.status, 401);
  const forged = await api.get("/api/user/appointments", { headers: { token: `${state.patientToken}x` } });
  assert.equal(forged.status, 401);
  assert.equal(forged.body.code, "AUTH_INVALID");
});

test("the doctor sees and approves the request; both are notified", { skip }, async () => {
  const login = await api.post("/api/doctor/login", { email: "doctor@integration.test", password: doctorPassword });
  assert.equal(login.body.success, true);
  assert.equal(login.body.mustChangePassword, false);
  state.doctorToken = login.body.token;
  const headers = { dtoken: state.doctorToken };

  const list = await api.get("/api/doctor/appointments", { headers });
  assert.ok(list.body.appointments.some((item) => String(item._id) === state.appointmentId));

  const approved = await api.post("/api/doctor/approve-appointment", { appointmentId: state.appointmentId }, { headers });
  assert.equal(approved.body.success, true, approved.body.message);
  await settle();

  const doctorInbox = await api.get("/api/notifications/doctor", { headers });
  assert.ok(doctorInbox.body.notifications.some((item) => item.type === "appointment-requested"));
  const patientInbox = await api.get("/api/notifications/my", { headers: { token: state.patientToken } });
  const approval = patientInbox.body.notifications.find((item) => item.type === "appointment-approved");
  assert.ok(approval);
  // Notices carry ids, names and times only.
  assert.deepEqual(Object.keys(approval.params).sort(), Object.keys(approval.params).filter((key) =>
    ["appointmentId", "scheduledAt", "timeZone", "doctorName", "patientName", "by", "test"].includes(key)
  ).sort());
});

test("test payment: the server sets the amount, pays once, and never as real money", { skip }, async () => {
  const headers = { token: state.patientToken };
  const options = await api.get("/api/payments/options", { headers });
  assert.equal(options.body.available, true);
  assert.equal(options.body.provider.isTest, true);

  const checkout = await api.post(
    "/api/payments/checkout",
    { purpose: "appointment", targetId: state.appointmentId, amountRs: 1 },
    { headers }
  );
  assert.equal(checkout.body.success, true, checkout.body.message);
  assert.equal(checkout.body.payment.amountRs, 1500);
  assert.equal(checkout.body.payment.isTest, true);

  const paid = await api.post(
    "/api/payments/demo/complete",
    { paymentId: checkout.body.payment._id, outcome: "paid" },
    { headers }
  );
  assert.equal(paid.body.result, "paid");
  assert.match(paid.body.message, /No money was charged/);

  const again = await api.post("/api/payments/checkout", { purpose: "appointment", targetId: state.appointmentId }, { headers });
  assert.equal(again.status, 409);

  const mine = await api.get("/api/user/appointments", { headers });
  const appointment = mine.body.appointments.find((item) => String(item._id) === state.appointmentId);
  assert.equal(appointment.payment, true);
  assert.equal(appointment.paymentProvider, "demo");

  const earnings = await api.get("/api/doctor/earnings", { headers: { dtoken: state.doctorToken } });
  if (earnings.status === 200 && earnings.body.totals) {
    assert.equal(earnings.body.totals.received, 0);
  }
});

test("another patient cannot see or pay this visit", { skip }, async () => {
  const other = await api.post("/api/user/register", {
    name: "Other Patient",
    email: "other@integration.test",
    password: "Other-Pass-1",
  });
  const headers = { token: other.body.token };
  const list = await api.get("/api/user/appointments", { headers });
  assert.deepEqual(list.body.appointments, []);
  const checkout = await api.post("/api/payments/checkout", { purpose: "appointment", targetId: state.appointmentId }, { headers });
  assert.equal(checkout.body.success, false);
  const record = await api.get(`/api/user/clinical-record/${state.appointmentId}`, { headers });
  assert.notEqual(record.body.success, true);
});

test("password change ends other sessions; sign-out ends this one", { skip }, async () => {
  const second = await api.post("/api/user/login", { email: patient.email, password: patient.password });
  const changed = await api.post(
    "/api/user/change-password",
    { currentPassword: patient.password, newPassword: "Patient-Pass-2" },
    { headers: { token: state.patientToken } }
  );
  assert.equal(changed.body.success, true);

  const otherDevice = await api.get("/api/user/appointments", { headers: { token: second.body.token } });
  assert.equal(otherDevice.status, 401);
  assert.equal(otherDevice.body.code, "SESSION_EXPIRED");

  const oldPassword = await api.post("/api/user/login", { email: patient.email, password: patient.password });
  assert.equal(oldPassword.body.success, false);

  const out = await api.post("/api/user/logout", {}, { headers: { token: state.patientToken } });
  assert.equal(out.body.success, true);
  const afterLogout = await api.get("/api/user/appointments", { headers: { token: state.patientToken } });
  assert.equal(afterLogout.status, 401);
});
