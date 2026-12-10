import assert from "node:assert/strict";
import test from "node:test";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import createAppointment from "../utils/createAppointment.js";
import { getMeetingAccess } from "../utils/meetingAccess.js";
import { getAppointmentDateTime } from "../utils/appointmentSlots.js";
import {
  consultationTypeProblem,
  listAvailableSlots,
  offeredConsultationTypes,
  scheduleProblem,
} from "../utils/doctorSchedule.js";
import {
  getAppointmentStatus,
  patientCancelProblem,
} from "../utils/appointmentStatus.js";
import { cancelAppointment } from "../controllers/userController.js";
import {
  markPatientNoShow,
  recordClinicPayment,
} from "../controllers/doctorScheduleController.js";
import { doctorScheduleBody } from "../validation/schemas.js";

const hour = 60 * 60 * 1000;
const docId = "64b000000000000000000001";
const appointmentId = "64b0000000000000000000a1";
const pastAppointmentId = "64b0000000000000000000a2";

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

// 23 Nov 2026 is a Monday.
const monday = "23_11_2026";
const at = (slotTime, slotDate = monday) =>
  getAppointmentDateTime(slotDate, slotTime, "Asia/Karachi");

const weekdaySchedule = {
  timeZone: "Asia/Karachi",
  weeklySchedule: [
    { day: 1, start: "09:00", end: "10:00" },
    { day: 1, start: "14:00", end: "15:00" },
  ],
  daysOff: [],
};

const everyDay = (start, end) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start, end }));

test("working hours: inside, outside, wrong weekday and days off", () => {
  assert.equal(scheduleProblem(weekdaySchedule, at("09:00")), null);
  assert.equal(scheduleProblem(weekdaySchedule, at("09:30")), null);
  // 09:45 would run past the 10:00 end of the period.
  assert.match(scheduleProblem(weekdaySchedule, at("09:45")).message, /working hours/);
  assert.match(scheduleProblem(weekdaySchedule, at("12:00")).message, /working hours/);
  // Tuesday has no periods.
  assert.match(scheduleProblem(weekdaySchedule, at("09:00", "24_11_2026")).message, /working hours/);
  assert.match(
    scheduleProblem({ ...weekdaySchedule, daysOff: ["2026-11-23"] }, at("09:00")).message,
    /not available on this day/
  );
  // No hours set: any time is fine, but a day off still blocks.
  assert.equal(scheduleProblem({ weeklySchedule: [] }, at("23:00")), null);
  assert.match(
    scheduleProblem({ weeklySchedule: [], daysOff: ["2026-11-23"] }, at("23:00")).message,
    /not available/
  );
});

test("working hours are read in the doctor's time zone, not the server's", () => {
  // 09:00 in London on that Monday is 14:00 in Karachi: inside the afternoon period.
  const londonNine = getAppointmentDateTime(monday, "09:00", "Europe/London");
  assert.equal(scheduleProblem(weekdaySchedule, londonNine), null);
  const londonEight = getAppointmentDateTime(monday, "08:00", "Europe/London");
  assert.match(scheduleProblem(weekdaySchedule, londonEight).message, /working hours/);
});

test("available slots skip past times, reserved minutes and days off", () => {
  const now = at("09:10").getTime();
  const reservedStart = Math.floor(at("14:30").getTime() / 60000);
  const doctor = {
    ...weekdaySchedule,
    reservedMeetingMinutes: [reservedStart + 5],
    daysOff: ["2026-11-30"],
  };
  const slots = listAvailableSlots(doctor, { from: "2026-11-23", days: 8, now });
  assert.deepEqual(
    slots.map((slot) => `${slot.date} ${slot.slotTime}`),
    // 09:00 has started, 14:30 is reserved, the next Monday is a day off.
    ["2026-11-23 09:30", "2026-11-23 14:00"]
  );
  assert.equal(slots[0].slotDate, "23_11_2026");
  assert.equal(slots[0].scheduledAt.toISOString(), at("09:30").toISOString());
  assert.deepEqual(listAvailableSlots({ weeklySchedule: [] }, { now }), []);
});

test("consultation types: older doctors offer video only", () => {
  assert.deepEqual(offeredConsultationTypes({}), ["video"]);
  assert.equal(consultationTypeProblem({}, "video"), null);
  assert.match(consultationTypeProblem({}, "clinic").message, /does not offer/);
  assert.match(consultationTypeProblem({}, { $ne: 1 }).message, /valid consultation type/);
  assert.equal(consultationTypeProblem({ consultationTypes: ["clinic"] }, "clinic"), null);
});

const futureSlotDate = (daysAhead = 10) => {
  const date = new Date(Date.now() + daysAhead * 24 * hour);
  return `${date.getUTCDate()}_${date.getUTCMonth() + 1}_${date.getUTCFullYear()}`;
};

const stubBooking = (doctorFields = {}) => {
  const originals = {
    findById: doctorModel.findById,
    updateOne: doctorModel.updateOne,
    find: appointmentModel.find,
    findOne: appointmentModel.findOne,
    create: appointmentModel.create,
  };
  const doctor = {
    _id: docId,
    available: true,
    approvalStatus: "approved",
    fee: 1500,
    ...doctorFields,
    toObject() {
      return { _id: docId, name: "Dr. Test", fee: 1500, ...doctorFields };
    },
  };
  const state = { created: null, reserved: 0, followUpQuery: null, original: null };
  doctorModel.findById = () => ({ select: async () => doctor });
  doctorModel.updateOne = async () => {
    state.reserved += 1;
    return { matchedCount: 1 };
  };
  appointmentModel.find = async () => [];
  appointmentModel.findOne = (query) => {
    state.followUpQuery = query;
    return { select: async () => state.original };
  };
  appointmentModel.create = async (data) => {
    state.created = data;
    return { _id: "apt-new", ...data };
  };
  state.restore = () => {
    doctorModel.findById = originals.findById;
    doctorModel.updateOne = originals.updateOne;
    appointmentModel.find = originals.find;
    appointmentModel.findOne = originals.findOne;
    appointmentModel.create = originals.create;
  };
  return state;
};

const book = (fields) =>
  createAppointment({
    userId: "patient-1",
    userData: { name: "Patient One" },
    docId,
    slotDate: futureSlotDate(),
    timeZone: "Asia/Karachi",
    ...fields,
  });

test("booking enforces working hours when the doctor has set them", async () => {
  const state = stubBooking({ weeklySchedule: everyDay("09:00", "17:00") });
  try {
    const outside = await book({ slotTime: "20:00" });
    assert.equal(outside.success, false);
    assert.match(outside.message, /working hours/);
    assert.equal(state.reserved, 0, "nothing is reserved for a rejected time");

    const inside = await book({ slotTime: "10:00" });
    assert.equal(inside.success, true, inside.message);
    assert.equal(state.created.consultationType, "video");
  } finally {
    state.restore();
  }
});

test("doctors without hours keep free-time booking", async () => {
  const state = stubBooking();
  try {
    const result = await book({ slotTime: "22:30" });
    assert.equal(result.success, true, result.message);
  } finally {
    state.restore();
  }
});

test("booking checks the consultation type; hub visits are always video", async () => {
  const state = stubBooking({ consultationTypes: ["clinic"] });
  try {
    const video = await book({ slotTime: "10:00" });
    assert.equal(video.success, false);
    assert.match(video.message, /does not offer/);

    const clinic = await book({ slotTime: "10:00", consultationType: "clinic" });
    assert.equal(clinic.success, true, clinic.message);
    assert.equal(state.created.consultationType, "clinic");
  } finally {
    state.restore();
  }

  const hubState = stubBooking({ consultationTypes: ["video", "clinic"] });
  try {
    const hub = await book({
      slotTime: "10:00",
      consultationType: "clinic",
      bookingSource: "hub",
      hubId: "hub-1",
    });
    assert.equal(hub.success, true, hub.message);
    assert.equal(hubState.created.consultationType, "video");
  } finally {
    hubState.restore();
  }
});

test("a follow-up must point at the patient's completed visit with the same doctor", async () => {
  const state = stubBooking();
  try {
    state.original = null;
    const unknown = await book({ slotTime: "10:00", followUpOf: pastAppointmentId });
    assert.equal(unknown.success, false);
    assert.match(unknown.message, /follow-up/);
    assert.deepEqual(state.followUpQuery, {
      _id: pastAppointmentId,
      userId: "patient-1",
      docId,
    });

    state.original = { isCompleted: false, cancelled: false };
    const notDone = await book({ slotTime: "10:00", followUpOf: pastAppointmentId });
    assert.equal(notDone.success, false);

    const invalid = await book({ slotTime: "10:00", followUpOf: { $gt: "" } });
    assert.equal(invalid.success, false);

    state.original = { isCompleted: true, cancelled: false };
    const ok = await book({ slotTime: "10:00", followUpOf: pastAppointmentId });
    assert.equal(ok.success, true, ok.message);
    assert.equal(state.created.followUpOf, pastAppointmentId);
  } finally {
    state.restore();
  }
});

test("clinic visits never open an online meeting", async () => {
  const original = appointmentModel.findById;
  appointmentModel.findById = async () => ({
    _id: appointmentId,
    userId: "patient-1",
    docId,
    consultationType: "clinic",
    approvalStatus: "approved",
    payment: true,
    scheduledAt: new Date(),
  });
  try {
    await assert.rejects(
      getMeetingAccess(appointmentId, { id: "patient-1", role: "patient" }),
      /In-clinic visits have no online meeting/
    );
  } finally {
    appointmentModel.findById = original;
  }
});

test("appointment status names", () => {
  const now = Date.now();
  const future = new Date(now + 5 * hour);
  const past = new Date(now - 5 * hour);
  const base = { approvalStatus: "approved", payment: true, scheduledAt: future };
  assert.equal(getAppointmentStatus({ ...base, cancelled: true }, now), "cancelled");
  assert.equal(getAppointmentStatus({ ...base, isCompleted: true }, now), "completed");
  assert.equal(getAppointmentStatus({ ...base, noShow: { party: "patient" } }, now), "no_show");
  assert.equal(getAppointmentStatus({ ...base, approvalStatus: "pending" }, now), "pending_approval");
  assert.equal(
    getAppointmentStatus({ ...base, approvalStatus: "pending", scheduledAt: past }, now),
    "expired"
  );
  assert.equal(getAppointmentStatus({ ...base, payment: false }, now), "awaiting_payment");
  assert.equal(
    getAppointmentStatus({ ...base, payment: false, paymentStatus: "deferred" }, now),
    "payment_deferred"
  );
  assert.equal(getAppointmentStatus(base, now), "confirmed");
  assert.equal(getAppointmentStatus({ ...base, scheduledAt: past }, now), "awaiting_completion");
  assert.equal(
    getAppointmentStatus({ ...base, meetingEndedAt: new Date(now) }, now),
    "awaiting_completion"
  );
});

test("cancellation cutoff applies to approved visits and can be configured", () => {
  const original = process.env.PATIENT_CANCEL_CUTOFF_HOURS;
  try {
    delete process.env.PATIENT_CANCEL_CUTOFF_HOURS;
    const soon = { approvalStatus: "approved", scheduledAt: new Date(Date.now() + hour) };
    assert.match(patientCancelProblem(soon).message, /too soon/);
    // A request the doctor has not approved can always be withdrawn.
    assert.equal(patientCancelProblem({ ...soon, approvalStatus: "pending" }), null);
    assert.equal(
      patientCancelProblem({ ...soon, scheduledAt: new Date(Date.now() + 3 * hour) }),
      null
    );
    process.env.PATIENT_CANCEL_CUTOFF_HOURS = "0";
    assert.equal(patientCancelProblem(soon), null);
    process.env.PATIENT_CANCEL_CUTOFF_HOURS = "not-a-number";
    assert.match(patientCancelProblem(soon).message, /too soon/);
    assert.match(patientCancelProblem({ ...soon, payment: true }).message, /refund/);
    assert.match(patientCancelProblem({ ...soon, isCompleted: true }).message, /Completed/);
  } finally {
    if (original === undefined) delete process.env.PATIENT_CANCEL_CUTOFF_HOURS;
    else process.env.PATIENT_CANCEL_CUTOFF_HOURS = original;
  }
});

test("patient cancellation is one guarded update that records who cancelled", async () => {
  const originals = {
    findById: appointmentModel.findById,
    findOneAndUpdate: appointmentModel.findOneAndUpdate,
    updateOne: doctorModel.updateOne,
  };
  const appointment = {
    _id: appointmentId,
    userId: "patient-1",
    docId,
    approvalStatus: "approved",
    cancelled: false,
    payment: false,
    slotDate: futureSlotDate(),
    slotTime: "10:00",
    scheduledAt: new Date(Date.now() + 48 * hour),
  };
  let filter;
  let update;
  let released = false;
  appointmentModel.findById = async () => appointment;
  appointmentModel.findOneAndUpdate = async (query, change) => {
    filter = query;
    update = change;
    return { ...appointment, ...change };
  };
  doctorModel.updateOne = async () => {
    released = true;
    return { matchedCount: 1 };
  };
  try {
    const response = createResponse();
    await cancelAppointment({ body: { userId: "patient-1", appointmentId } }, response);
    assert.equal(response.body.success, true, response.body.message);
    assert.equal(filter.approvalStatus, "approved");
    assert.equal(filter.payment, false);
    assert.ok(filter.scheduledAt.$gt instanceof Date);
    assert.equal(update.cancelledBy, "patient");
    assert.ok(released);

    appointment.scheduledAt = new Date(Date.now() + hour / 2);
    const tooLate = createResponse();
    await cancelAppointment({ body: { userId: "patient-1", appointmentId } }, tooLate);
    assert.equal(tooLate.body.success, false);
    assert.match(tooLate.body.message, /too soon/);
    assert.equal(tooLate.body.cancelCutoffHours, 2);

    appointmentModel.findOneAndUpdate = async () => null;
    appointment.scheduledAt = new Date(Date.now() + 48 * hour);
    const raced = createResponse();
    await cancelAppointment({ body: { userId: "patient-1", appointmentId } }, raced);
    assert.equal(raced.body.success, false);
    assert.match(raced.body.message, /changed/);
  } finally {
    Object.assign(appointmentModel, {
      findById: originals.findById,
      findOneAndUpdate: originals.findOneAndUpdate,
    });
    doctorModel.updateOne = originals.updateOne;
  }
});

const stubNoShow = (appointment) => {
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

const noShowRequest = () => ({
  doctorId: docId,
  body: { appointmentId },
  headers: {},
  ip: "127.0.0.1",
});

test("a no-show can be recorded only after the visit time has passed", async () => {
  const appointment = {
    _id: appointmentId,
    docId,
    approvalStatus: "approved",
    consultationType: "video",
    cancelled: false,
    isCompleted: false,
    scheduledAt: new Date(Date.now() - 20 * 60 * 1000),
  };
  const state = stubNoShow(appointment);
  try {
    // A video visit 20 minutes in: the meeting window (30 min) is still open.
    const early = createResponse();
    await markPatientNoShow(noShowRequest(), early);
    assert.equal(early.statusCode, 409);
    assert.equal(state.update, null);

    // A clinic visit 20 minutes in: past the 15-minute grace period.
    appointment.consultationType = "clinic";
    const clinic = createResponse();
    await markPatientNoShow(noShowRequest(), clinic);
    assert.equal(clinic.body.success, true, clinic.body.message);
    assert.equal(state.update.$set.noShow.party, "patient");
    assert.deepEqual(state.filter["noShow.party"], { $exists: false });
    assert.equal(state.filter.docId, docId);

    // A meeting that took place is not a no-show.
    appointment.meetingEndedAt = new Date();
    const met = createResponse();
    await markPatientNoShow(noShowRequest(), met);
    assert.equal(met.statusCode, 409);
  } finally {
    state.restore();
  }
});

test("clinic cash is recorded only for the doctor's own unpaid clinic visit", async () => {
  const original = appointmentModel.findOneAndUpdate;
  let filter;
  let update;
  appointmentModel.findOneAndUpdate = async (query, change) => {
    filter = query;
    update = change;
    return { _id: appointmentId, amount: 1500 };
  };
  try {
    const response = createResponse();
    await recordClinicPayment(noShowRequest(), response);
    assert.equal(response.body.success, true);
    assert.match(response.body.message, /No online payment/);
    assert.equal(filter.docId, docId);
    assert.equal(filter.consultationType, "clinic");
    assert.equal(filter.payment, false);
    assert.equal(update.paymentProvider, "clinic-cash");
    assert.match(update.paymentReference, /^CLINIC-CASH-/);

    appointmentModel.findOneAndUpdate = async () => null;
    const missing = createResponse();
    await recordClinicPayment(noShowRequest(), missing);
    assert.equal(missing.statusCode, 404);
  } finally {
    appointmentModel.findOneAndUpdate = original;
  }
});

test("working-hours input is validated and normalised", () => {
  const parsed = doctorScheduleBody.parse({
    timeZone: "Asia/Karachi",
    weeklySchedule: [
      { day: 1, start: "14:00", end: "17:00" },
      { day: 1, start: "09:00", end: "13:00" },
    ],
    daysOff: ["2026-12-25", "2026-12-01", "2026-12-25"],
    consultationTypes: ["video", "clinic", "video"],
  });
  assert.deepEqual(parsed.weeklySchedule.map((period) => period.start), ["09:00", "14:00"]);
  assert.deepEqual(parsed.daysOff, ["2026-12-01", "2026-12-25"]);
  assert.deepEqual(parsed.consultationTypes, ["video", "clinic"]);

  const valid = {
    timeZone: "Asia/Karachi",
    weeklySchedule: [{ day: 2, start: "09:00", end: "12:00" }],
    consultationTypes: ["video"],
  };
  const firstMessage = (body) => doctorScheduleBody.safeParse(body).error?.issues[0].message;
  assert.equal(doctorScheduleBody.safeParse(valid).success, true);
  assert.match(
    firstMessage({
      ...valid,
      weeklySchedule: [
        { day: 2, start: "09:00", end: "12:00" },
        { day: 2, start: "11:00", end: "13:00" },
      ],
    }),
    /must not overlap/
  );
  assert.match(
    firstMessage({ ...valid, weeklySchedule: [{ day: 2, start: "09:00", end: "09:15" }] }),
    /at least 30 minutes/
  );
  assert.match(
    firstMessage({ ...valid, weeklySchedule: [{ day: 7, start: "09:00", end: "12:00" }] }),
    /valid working hours/
  );
  assert.match(firstMessage({ ...valid, consultationTypes: [] }), /at least one/);
  assert.match(firstMessage({ ...valid, timeZone: "Mars/Base" }), /time zone/);
  assert.match(firstMessage({ ...valid, daysOff: ["2026-02-30"] }), /valid dates/);
});
