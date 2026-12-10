import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import jwt from "jsonwebtoken";
import { io as createClient } from "socket.io-client";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import userModel from "../model/userModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import initializeMeetingSocket from "../socket/meetingSocket.js";
import { buildIceServers } from "../utils/iceServers.js";
import {
  getDoctorWaitingRoom,
  instantIsOn,
  instantStart,
  reportDoctorNoShow,
  requestInstantConsultation,
  setInstantAvailability,
} from "../controllers/telemedicineController.js";
import { markPatientNoShow } from "../controllers/doctorScheduleController.js";
import { summarizeEarnings } from "../controllers/doctorEarningsController.js";
import {
  appointmentIdBody,
  instantAvailabilityBody,
  instantConsultationBody,
} from "../validation/schemas.js";

const minute = 60 * 1000;
const docId = "64b000000000000000000001";
const userId = "64b000000000000000000002";
const appointmentId = "64b0000000000000000000a1";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const withEnv = async (values, task) => {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await task();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const iceEnv = {
  STUN_URLS: undefined,
  TURN_URLS: undefined,
  TURN_SHARED_SECRET: undefined,
  TURN_USERNAME: undefined,
  TURN_CREDENTIAL: undefined,
  TURN_CREDENTIAL_TTL_SECONDS: undefined,
};

test("ICE servers: public STUN by default, no relay without TURN settings", () =>
  withEnv(iceEnv, () => {
    const ice = buildIceServers({ role: "patient", id: userId });
    assert.deepEqual(ice, {
      iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
      relay: "none",
      expiresAt: null,
    });
  }));

test("ICE servers: shared-secret TURN credentials are short-lived and opaque", () =>
  withEnv(
    {
      ...iceEnv,
      STUN_URLS: "none",
      TURN_URLS: "turn:turn.example.test:3478, https://not-a-turn-url, turns:turn.example.test:5349",
      TURN_SHARED_SECRET: "a-test-secret-of-enough-length",
      TURN_CREDENTIAL_TTL_SECONDS: "600",
    },
    () => {
      const now = Date.UTC(2026, 10, 23, 10, 0, 0);
      const ice = buildIceServers({ role: "doctor", id: docId }, now);
      assert.equal(ice.relay, "temporary");
      assert.equal(ice.iceServers.length, 1);
      const [turn] = ice.iceServers;
      assert.deepEqual(turn.urls, ["turn:turn.example.test:3478", "turns:turn.example.test:5349"]);
      const [expiry, tag] = turn.username.split(":");
      assert.equal(Number(expiry), now / 1000 + 600);
      assert.equal(ice.expiresAt, new Date((now / 1000 + 600) * 1000).toISOString());
      // The username never carries the account id.
      assert.ok(!turn.username.includes(docId));
      assert.match(tag, /^[a-f\d]{16}$/);
      assert.equal(
        turn.credential,
        createHmac("sha1", "a-test-secret-of-enough-length").update(turn.username).digest("base64")
      );
    }
  ));

test("ICE servers: fixed provider credentials, and a short secret is ignored", () =>
  withEnv(
    {
      ...iceEnv,
      TURN_URLS: "turn:relay.example.test:3478",
      TURN_SHARED_SECRET: "short",
      TURN_USERNAME: "provider-user",
      TURN_CREDENTIAL: "provider-pass",
    },
    () => {
      const ice = buildIceServers({ role: "patient", id: userId });
      assert.equal(ice.relay, "static");
      assert.deepEqual(ice.iceServers[1], {
        urls: ["turn:relay.example.test:3478"],
        username: "provider-user",
        credential: "provider-pass",
      });
      assert.equal(ice.expiresAt, null);
    }
  ));

// ---------- meeting socket: join records, reconnection, media state ----------

const waitForEvent = (socket, event) =>
  new Promise((resolve) => socket.once(event, resolve));
const emitWithAck = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, payload, resolve));
const noEvent = (socket, event, ms = 150) =>
  new Promise((resolve, reject) => {
    const handler = () => reject(new Error(`unexpected ${event}`));
    socket.once(event, handler);
    setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, ms);
  });

test("meeting socket records first joins and handles reconnection signals", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originals = {
    findById: appointmentModel.findById,
    updateOne: appointmentModel.updateOne,
    doctorFindById: doctorModel.findById,
  };
  const appointment = {
    _id: "appointment-1",
    userId: "patient-1",
    docId: "doctor-1",
    approvalStatus: "approved",
    payment: true,
    cancelled: false,
    isCompleted: false,
    scheduledAt: new Date(Date.now() + 5 * minute),
    userData: { name: "Patient" },
    docData: { name: "Doctor" },
  };
  const joinUpdates = [];
  const server = createServer();
  const io = initializeMeetingSocket(server);
  const clients = [];
  process.env.JWT_SECRET = "telemedicine-socket-test-secret";
  appointmentModel.findById = async (id) => (id === "appointment-1" ? appointment : null);
  appointmentModel.updateOne = async (filter, update) => {
    joinUpdates.push({ filter, update });
    return { matchedCount: 1 };
  };
  doctorModel.findById = () => ({ select: async () => ({ approvalStatus: "approved" }) });

  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const connect = (id, role) =>
      new Promise((resolve, reject) => {
        const token = jwt.sign({ id }, process.env.JWT_SECRET);
        const client = createClient(`http://127.0.0.1:${port}`, {
          auth: role === "doctor" ? { dtoken: token } : { token },
          reconnection: false,
          transports: ["websocket"],
        });
        clients.push(client);
        client.once("connect", () => resolve(client));
        client.once("connect_error", reject);
      });

    const patient = await connect("patient-1", "patient");
    await emitWithAck(patient, "meeting:join", { appointmentId: "appointment-1" });
    const doctor = await connect("doctor-1", "doctor");
    await emitWithAck(doctor, "meeting:join", { appointmentId: "appointment-1" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(
      joinUpdates.map(({ update }) => Object.keys(update.$min)[0]),
      ["attendance.patientJoinedAt", "attendance.doctorJoinedAt"]
    );
    assert.ok(joinUpdates[0].update.$min["attendance.patientJoinedAt"] instanceof Date);

    // ICE restart request and restart-flagged offers reach the other side.
    const restartAsked = waitForEvent(doctor, "meeting:restart-ice");
    patient.emit("meeting:restart-ice");
    assert.ok((await restartAsked).socketId);
    const restartOffer = waitForEvent(patient, "meeting:offer");
    doctor.emit("meeting:offer", { data: { type: "offer", sdp: "x" }, restart: true });
    assert.deepEqual(await restartOffer, {
      socketId: doctor.id,
      data: { type: "offer", sdp: "x" },
      restart: true,
    });

    // Media state is reduced to two booleans.
    const mediaState = waitForEvent(doctor, "meeting:media-state");
    patient.emit("meeting:media-state", { data: { audio: false, video: true, extra: "x" } });
    assert.deepEqual((await mediaState).data, { audio: false, video: true });

    // The patient reopens the visit in a new tab: the doctor is told the
    // patient joined again, and gets no "left" event for the old connection.
    const replaced = waitForEvent(patient, "meeting:replaced");
    const rejoined = waitForEvent(doctor, "meeting:participant-joined");
    const noLeft = noEvent(doctor, "meeting:participant-left");
    const patientAgain = await connect("patient-1", "patient");
    const result = await emitWithAck(patientAgain, "meeting:join", {
      appointmentId: "appointment-1",
    });
    assert.equal(result.success, true);
    await replaced;
    assert.equal((await rejoined).role, "patient");
    await noLeft;

    // Leaving on purpose and dropping out are told apart.
    const left = waitForEvent(doctor, "meeting:participant-left");
    patientAgain.emit("meeting:leave");
    assert.deepEqual(await left, { reason: "left" });
    await emitWithAck(patientAgain, "meeting:join", { appointmentId: "appointment-1" });
    const dropped = waitForEvent(doctor, "meeting:participant-left");
    patientAgain.disconnect();
    assert.deepEqual(await dropped, { reason: "disconnected" });
  } finally {
    clients.forEach((client) => client.disconnect());
    await new Promise((resolve) => io.close(resolve));
    appointmentModel.findById = originals.findById;
    appointmentModel.updateOne = originals.updateOne;
    doctorModel.findById = originals.doctorFindById;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

// ---------- no-shows from join records ----------

const pastOnlineVisit = (fields = {}) => ({
  _id: appointmentId,
  userId,
  docId,
  consultationType: "video",
  approvalStatus: "approved",
  payment: true,
  cancelled: false,
  isCompleted: false,
  scheduledAt: new Date(Date.now() - 45 * minute),
  ...fields,
});

const stubAppointmentUpdate = (appointment) => {
  const originals = {
    findOne: appointmentModel.findOne,
    findOneAndUpdate: appointmentModel.findOneAndUpdate,
  };
  const state = { filter: null, update: null };
  appointmentModel.findOne = async () => appointment;
  appointmentModel.findOneAndUpdate = async (filter, update) => {
    state.filter = filter;
    state.update = update;
    return { ...appointment, ...update.$set };
  };
  state.restore = () => Object.assign(appointmentModel, originals);
  return state;
};

test("patient reports a doctor no-show only when the doctor never joined", async () => {
  const request = { body: { appointmentId }, userId };

  let state = stubAppointmentUpdate(pastOnlineVisit());
  try {
    const res = createResponse();
    await reportDoctorNoShow(request, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(
      { party: state.update.$set.noShow.party, by: state.update.$set.noShow.recordedBy },
      { party: "doctor", by: "patient" }
    );
    assert.deepEqual(state.filter["attendance.doctorJoinedAt"], { $exists: false });
    assert.equal(state.filter.payment, true);
  } finally {
    state.restore();
  }

  for (const visit of [
    pastOnlineVisit({ attendance: { doctorJoinedAt: new Date() } }),
    pastOnlineVisit({ scheduledAt: new Date(Date.now() - 10 * minute) }),
    pastOnlineVisit({ payment: false }),
    pastOnlineVisit({ consultationType: "clinic" }),
    pastOnlineVisit({ noShow: { party: "patient" } }),
  ]) {
    state = stubAppointmentUpdate(visit);
    try {
      const res = createResponse();
      await reportDoctorNoShow(request, res);
      assert.equal(res.statusCode, 409);
      assert.match(res.body.message, /only for a paid online visit/);
      assert.equal(state.update, null);
    } finally {
      state.restore();
    }
  }
});

test("doctor cannot record a patient no-show when the patient joined the room", async () => {
  const state = stubAppointmentUpdate(
    pastOnlineVisit({ attendance: { patientJoinedAt: new Date() } })
  );
  try {
    const res = createResponse();
    await markPatientNoShow({ body: { appointmentId }, doctorId: docId }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /patient joined the meeting room/);
    assert.equal(state.update, null);
  } finally {
    state.restore();
  }

  const allowed = stubAppointmentUpdate(pastOnlineVisit());
  try {
    const res = createResponse();
    await markPatientNoShow({ body: { appointmentId }, doctorId: docId }, res);
    assert.equal(res.body.success, true);
    assert.deepEqual(allowed.filter["attendance.patientJoinedAt"], { $exists: false });
  } finally {
    allowed.restore();
  }
});

test("earnings leave out paid visits the doctor did not attend", () => {
  const from = new Date(Date.now() - 30 * 24 * 60 * minute);
  const to = new Date(Date.now() + minute);
  const paid = { amount: 1000, payment: true, paymentStatus: "paid", paymentProvider: "easypaisa", paymentPaidAt: new Date() };
  const summary = summarizeEarnings(
    [paid, { ...paid, noShow: { party: "doctor" } }, { ...paid, noShow: { party: "patient" } }],
    { from, to, timeZone: "Asia/Karachi" }
  );
  assert.equal(summary.totals.received, 2000);
  assert.equal(summary.totals.doctorNoShowsExcluded, 1);
});

// ---------- instant consultations ----------

test("instant visits: on only while the time lasts and an online type is offered", () => {
  const now = Date.now();
  const doctor = { instantUntil: new Date(now + 10 * minute), consultationTypes: ["video"] };
  assert.equal(instantIsOn(doctor, now), true);
  assert.equal(instantIsOn({ ...doctor, instantUntil: new Date(now - minute) }, now), false);
  assert.equal(instantIsOn({ ...doctor, available: false }, now), false);
  assert.equal(instantIsOn({ ...doctor, approvalStatus: "pending" }, now), false);
  assert.equal(instantIsOn({ ...doctor, consultationTypes: ["clinic"] }, now), false);
  assert.equal(instantIsOn({ consultationTypes: ["video"] }, now), false);
  // Next whole minute plus one: always in the future, under two minutes away.
  const start = instantStart(now).getTime();
  assert.equal(start % minute, 0);
  assert.ok(start > now && start - now <= 2 * minute);
});

test("doctor turns instant visits on and off", async () => {
  const originals = {
    findById: doctorModel.findById,
    findByIdAndUpdate: doctorModel.findByIdAndUpdate,
  };
  let saved = null;
  let current = { approvalStatus: "approved", available: true, consultationTypes: ["video", "clinic"] };
  doctorModel.findById = () => ({ select: () => ({ lean: async () => current }) });
  doctorModel.findByIdAndUpdate = (id, update) => {
    saved = update;
    const next = update.$set ? { ...current, ...update.$set } : { ...current, instantUntil: undefined };
    return { select: () => ({ lean: async () => next }) };
  };
  try {
    let res = createResponse();
    await setInstantAvailability({ body: { minutes: 60 }, doctorId: docId }, res);
    assert.equal(res.body.message, "Instant visits are on");
    assert.equal(res.body.instant.active, true);
    const until = saved.$set.instantUntil.getTime();
    assert.ok(Math.abs(until - (Date.now() + 60 * minute)) < 5000);

    res = createResponse();
    await setInstantAvailability({ body: { minutes: 0 }, doctorId: docId }, res);
    assert.deepEqual(saved, { $unset: { instantUntil: "" } });
    assert.deepEqual(res.body.instant, { active: false, until: null });

    current = { ...current, consultationTypes: ["clinic"] };
    saved = null;
    res = createResponse();
    await setInstantAvailability({ body: { minutes: 30 }, doctorId: docId }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /Offer video or audio/);
    assert.equal(saved, null);
  } finally {
    Object.assign(doctorModel, originals);
  }
});

const stubInstantBooking = (doctorFields = {}) => {
  const originals = {
    doctorFindById: doctorModel.findById,
    doctorUpdateOne: doctorModel.updateOne,
    find: appointmentModel.find,
    findOne: appointmentModel.findOne,
    create: appointmentModel.create,
    userFindById: userModel.findById,
  };
  const plain = {
    _id: docId,
    name: "Dr. Instant",
    available: true,
    approvalStatus: "approved",
    fee: 1200,
    timeZone: "Asia/Karachi",
    consultationTypes: ["video", "audio"],
    instantUntil: new Date(Date.now() + 30 * minute),
    ...doctorFields,
  };
  const doctor = { ...plain, toObject: () => ({ ...plain }) };
  const state = { created: null, reservationFilter: null, openQuery: null };
  doctorModel.findById = () => ({
    select: () => {
      const result = Promise.resolve(doctor);
      result.lean = async () => plain;
      return result;
    },
  });
  doctorModel.updateOne = async (filter) => {
    if (filter.reservedMeetingMinutes) state.reservationFilter = filter;
    return { matchedCount: 1 };
  };
  appointmentModel.find = async () => [];
  appointmentModel.findOne = async (query) => {
    state.openQuery = query;
    return state.open || null;
  };
  appointmentModel.create = async (data) => {
    state.created = data;
    return { _id: "apt-instant", ...data };
  };
  userModel.findById = () => ({ select: async () => ({ name: "Patient One" }) });
  state.restore = () => {
    doctorModel.findById = originals.doctorFindById;
    doctorModel.updateOne = originals.doctorUpdateOne;
    appointmentModel.find = originals.find;
    appointmentModel.findOne = originals.findOne;
    appointmentModel.create = originals.create;
    userModel.findById = originals.userFindById;
  };
  return state;
};

test("instant consultation books an approved visit starting now", async () => {
  const state = stubInstantBooking();
  try {
    const res = createResponse();
    const before = Date.now();
    await requestInstantConsultation(
      { body: { docId, consultationType: "audio" }, userId },
      res
    );
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.appointmentId, "apt-instant");
    const created = state.created;
    assert.equal(created.isInstant, true);
    assert.equal(created.approvalStatus, "approved");
    assert.equal(created.consultationType, "audio");
    assert.equal(created.timeZone, "Asia/Karachi");
    assert.equal(created.payment, undefined);
    const start = created.scheduledAt.getTime();
    assert.ok(start > before && start - before <= 2 * minute);
    // The reservation also requires instant visits to be still on.
    assert.ok(state.reservationFilter.instantUntil.$gt instanceof Date);
    assert.equal(state.openQuery.isInstant, true);
    assert.equal(created.docData.instantUntil, undefined);
  } finally {
    state.restore();
  }
});

test("instant consultation is refused when off, or when one is already open", async () => {
  let state = stubInstantBooking({ instantUntil: new Date(Date.now() - minute) });
  try {
    const res = createResponse();
    await requestInstantConsultation({ body: { docId, consultationType: "video" }, userId }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /not taking instant visits/);
    assert.equal(state.created, null);
  } finally {
    state.restore();
  }

  state = stubInstantBooking();
  state.open = { _id: "apt-open" };
  try {
    const res = createResponse();
    await requestInstantConsultation({ body: { docId, consultationType: "video" }, userId }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /already have an instant visit/);
    assert.equal(state.created, null);
  } finally {
    state.restore();
  }

  // A day off: the normal booking rules apply to instant visits too.
  const isoDay = (offset) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(
      new Date(Date.now() + offset * 24 * 60 * minute)
    );
  state = stubInstantBooking({ daysOff: [isoDay(0), isoDay(1)] });
  try {
    const res = createResponse();
    await requestInstantConsultation({ body: { docId, consultationType: "video" }, userId }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(state.created, null);
  } finally {
    state.restore();
  }
});

test("waiting room lists visits where only the patient is in the room", async () => {
  const original = appointmentModel.find;
  appointmentModel.find = (filter) => ({
    select: () => ({
      lean: async () =>
        filter.bookingSource === "hub"
          ? []
          : [{ _id: "a1" }, { _id: "a2" }, { _id: "a3" }, { _id: "a4", meetingEndedAt: new Date() }],
    }),
  });
  const joinedAt = new Date();
  const rooms = {
    "appointment:a1": [{ data: { participant: { role: "patient" }, joinedAt } }],
    "appointment:a2": [
      { data: { participant: { role: "patient" } } },
      { data: { participant: { role: "doctor" } } },
    ],
    "appointment:a3": [],
    "appointment:a4": [{ data: { participant: { role: "patient" } } }],
  };
  const io = { in: (room) => ({ fetchSockets: async () => rooms[room] || [] }) };
  try {
    const res = createResponse();
    await getDoctorWaitingRoom({ doctorId: docId, app: { get: () => io } }, res);
    assert.deepEqual(res.body, {
      success: true,
      waiting: [{ appointmentId: "a1", since: joinedAt.toISOString() }],
      hubReady: [],
    });
  } finally {
    appointmentModel.find = original;
  }
});

test("waiting room lists hub patients the nurse marked ready, not discharged ones", async () => {
  const originalFind = appointmentModel.find;
  const originalVisitFind = hubVisitModel.find;
  const appointmentFilters = [];
  appointmentModel.find = (filter) => {
    appointmentFilters.push(filter);
    return {
      select: () => ({
        lean: async () => (filter.bookingSource === "hub" ? [{ _id: "h1" }] : [{ _id: "o1" }]),
      }),
    };
  };
  let visitFilter;
  const readyAt = new Date();
  hubVisitModel.find = (filter) => {
    visitFilter = filter;
    return {
      select: () => ({ lean: async () => [{ appointmentId: "h1", readyForDoctor: { at: readyAt } }] }),
    };
  };
  try {
    const res = createResponse();
    await getDoctorWaitingRoom({ doctorId: docId, app: { get: () => null } }, res);
    assert.deepEqual(visitFilter, {
      appointmentId: { $in: ["h1"] },
      "readyForDoctor.at": { $exists: true },
      "discharge.at": { $exists: false },
    });
    assert.deepEqual(res.body.hubReady, [{ appointmentId: "h1", since: readyAt.toISOString() }]);
    // The hub query covers the visit day, not just the meeting window.
    const hubFilter = appointmentFilters.find((filter) => filter.bookingSource === "hub");
    assert.equal(hubFilter.docId, String(docId));
    assert.equal(hubFilter.cancelled, false);
    const span = hubFilter.scheduledAt.$lte - hubFilter.scheduledAt.$gte;
    assert.equal(span, 24 * 60 * 60 * 1000);
  } finally {
    appointmentModel.find = originalFind;
    hubVisitModel.find = originalVisitFind;
  }
});

test("Phase 4B request schemas", () => {
  assert.equal(instantAvailabilityBody.safeParse({ minutes: 60 }).success, true);
  assert.equal(instantAvailabilityBody.safeParse({ minutes: 45 }).success, false);
  assert.equal(
    instantAvailabilityBody.safeParse({ minutes: "60" }).error.issues[0].message,
    "Choose how long to take instant visits"
  );
  assert.deepEqual(instantConsultationBody.parse({ docId }), { docId, consultationType: "video" });
  assert.equal(
    instantConsultationBody.safeParse({ docId, consultationType: "clinic" }).success,
    false
  );
  assert.equal(appointmentIdBody.safeParse({ appointmentId: { $ne: 1 } }).success, false);
});
