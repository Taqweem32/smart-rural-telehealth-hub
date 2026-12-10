import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import { integrationSkipReason, startTestServer } from "./harness.js";

// Voice messages through the real HTTP API: a multipart upload during an
// open video visit, playback by both participants, and the refusals.
const skip = integrationSkipReason || false;
let api;
let base;
let close;
const state = {};
const password = "Doctor-Test-Pass-1";
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 7)]);

const sendVoice = async (headers, { bytes = webm, type = "audio/webm", duration = "4" } = {}) => {
  const form = new FormData();
  form.append("duration", duration);
  form.append("audio", new Blob([bytes], { type }), "voice.webm");
  const response = await fetch(`${base}/api/meeting/${state.appointmentId}/voice-notes`, {
    method: "POST",
    headers,
    body: form,
  });
  return { status: response.status, body: await response.json() };
};

before(async () => {
  if (skip) return;
  ({ api, base, close } = await startTestServer("voice"));
  const doctorModel = (await import("../model/doctorModel.js")).default;
  const appointmentModel = (await import("../model/appointmentModel.js")).default;
  const doctor = await doctorModel.create({
    name: "Dr. Voice",
    email: "voice.doctor@integration.test",
    password: await bcrypt.hash(password, 4),
    image: "https://example.invalid/doctor.png",
    speciality: "General physician",
    degree: "MBBS",
    experience: "5 Years",
    about: "Test doctor",
    fee: 1000,
    address: { line1: "Test street", line2: "Lahore" },
    date: Date.now(),
  });
  const login = await api.post("/api/doctor/login", { email: "voice.doctor@integration.test", password });
  state.doctorToken = login.body.token;

  const register = async (name, email) => {
    const registered = await api.post("/api/user/register", { name, email, password: "Patient-Pass-1" });
    const profile = await api.get("/api/user/get-profile", { headers: { token: registered.body.token } });
    return { token: registered.body.token, id: String(profile.body.userData._id) };
  };
  const patient = await register("Voice Patient", "voice.patient@integration.test");
  const stranger = await register("Other Patient", "voice.other@integration.test");
  state.patientToken = patient.token;
  state.strangerToken = stranger.token;

  // A paid, approved video visit that is open right now.
  const appointment = await appointmentModel.create({
    userId: patient.id,
    docId: String(doctor._id),
    slotDate: "1_1_2026",
    slotTime: "10:00",
    scheduledAt: new Date(),
    userData: { name: "Voice Patient", email: "voice.patient@integration.test" },
    docData: { name: "Dr. Voice", speciality: "General physician" },
    amount: 1000,
    date: Date.now(),
    approvalStatus: "approved",
    payment: true,
  });
  state.appointmentId = String(appointment._id);
});

after(async () => {
  if (close) await close();
});

test("a patient sends a voice message and the doctor plays it", { skip }, async () => {
  const sent = await sendVoice({ token: state.patientToken });
  assert.equal(sent.status, 201, sent.body.message);
  assert.equal(sent.body.message.voice.durationSeconds, 4);
  assert.equal(sent.body.message.voice.contentType, "audio/webm");
  assert.equal(sent.body.message.senderRole, "patient");
  state.noteId = sent.body.message.voice.id;

  const played = await fetch(`${base}/api/meeting/${state.appointmentId}/voice-notes/${state.noteId}`, {
    headers: { dtoken: state.doctorToken },
  });
  assert.equal(played.status, 200);
  assert.equal(played.headers.get("content-type"), "audio/webm");
  assert.equal(played.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await played.arrayBuffer()), webm);

  const meeting = await api.get(`/api/meeting/${state.appointmentId}`, { headers: { token: state.patientToken } });
  assert.equal(meeting.body.success, true);
  assert.equal(meeting.body.messages.at(-1).voice.id, state.noteId);
  assert.equal(JSON.stringify(meeting.body).includes("data"), false);
});

test("strangers cannot play or send voice messages", { skip }, async () => {
  const played = await api.get(`/api/meeting/${state.appointmentId}/voice-notes/${state.noteId}`, {
    headers: { token: state.strangerToken },
  });
  assert.equal(played.status, 404);

  const sent = await sendVoice({ token: state.strangerToken });
  assert.equal(sent.status, 404);

  const anonymous = await sendVoice({});
  assert.equal(anonymous.status, 401);
});

test("unreadable, oversized and badly timed clips are refused", { skip }, async () => {
  const headers = { token: state.patientToken };
  const disguised = await sendVoice(headers, { bytes: Buffer.from("%PDF-1.7 not really audio") });
  assert.equal(disguised.status, 400);
  assert.equal(disguised.body.messageCode, "VOICE_NOTE_UNREADABLE");

  const wrongType = await sendVoice(headers, { type: "application/pdf" });
  assert.equal(wrongType.status, 400);
  assert.equal(wrongType.body.messageCode, "VOICE_NOTE_UNREADABLE");

  const oversized = await sendVoice(headers, {
    bytes: Buffer.concat([webm, Buffer.alloc(3 * 1024 * 1024)]),
  });
  assert.equal(oversized.status, 400);
  assert.equal(oversized.body.messageCode, "VOICE_NOTE_TOO_LARGE");

  const tooLong = await sendVoice(headers, { duration: "300" });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.messageCode, "VOICE_NOTE_DURATION");
});
