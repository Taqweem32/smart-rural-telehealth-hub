import assert from "node:assert/strict";
import test from "node:test";
import userModel from "../model/userModel.js";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import doctorReviewModel from "../model/doctorReviewModel.js";
import { recordAudit } from "../utils/audit.js";
import {
  addDependent,
  getPatientSummaryForDoctor,
  normalizeHealthInfo,
  updateHealthProfile,
} from "../controllers/patientHealthController.js";
import { bookAppointment } from "../controllers/userController.js";
import rescheduleAppointment from "../utils/rescheduleAppointment.js";
import { getReservedEpochMinutes } from "../utils/appointmentSlots.js";
import {
  listDoctorReviews,
  moderateReview,
  submitDoctorReview,
} from "../controllers/doctorReviewController.js";
import {
  normalizeCredentials,
  reviewDoctorCredentials,
} from "../controllers/doctorCredentialController.js";
import { normalizeClinicalRecord } from "../controllers/clinicalRecordController.js";
import * as reviewIndexMigration from "../migrations/20261124000000-sessions-audit-reviews-indexes.js";

const ids = {
  patient: "64b000000000000000000001",
  otherPatient: "64b000000000000000000002",
  doctor: "64b0000000000000000000d1",
  otherDoctor: "64b0000000000000000000d2",
  appointment: "64b0000000000000000000a1",
  dependent: "64b0000000000000000000f1",
  review: "64b0000000000000000000e1",
};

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

// Replace model methods for one test and restore them afterwards.
const withStubs = async (stubs, run) => {
  const originals = stubs.map(([model, key]) => [model, key, model[key]]);
  for (const [model, key, value] of stubs) model[key] = value;
  try {
    return await run();
  } finally {
    for (const [model, key, value] of originals) model[key] = value;
  }
};

const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    limit: () => query,
    skip: () => query,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const daysFromNow = (days) => {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return {
    slotDate: `${date.getUTCDate()}_${date.getUTCMonth() + 1}_${date.getUTCFullYear()}`,
  };
};

// ---- Health profile and family members -------------------------------

test("health details accept known blood groups and short lists only", () => {
  assert.deepEqual(
    normalizeHealthInfo({
      bloodGroup: "O+",
      allergies: [" Penicillin ", "Penicillin", ""],
      currentMedications: [],
      conditions: ["Asthma"],
    }),
    {
      bloodGroup: "O+",
      allergies: ["Penicillin"],
      currentMedications: [],
      conditions: ["Asthma"],
    }
  );
  assert.ok(normalizeHealthInfo({ bloodGroup: "Z" }).error);
  assert.ok(normalizeHealthInfo({ allergies: "Penicillin" }).error);
  assert.ok(normalizeHealthInfo({ allergies: ["x".repeat(121)] }).error);
  assert.ok(normalizeHealthInfo({ conditions: Array(31).fill("a") }).error);
});

test("health profile saves only for the signed-in patient and is audited", async () => {
  const audits = [];
  let updatedId;
  recordAudit.allowWithoutConnection = true;
  await withStubs(
    [
      [userModel, "findByIdAndUpdate", async (id, update) => {
        updatedId = id;
        assert.equal(update.$set.bloodGroup, "A+");
        assert.equal(update.$set.emergencyContact.phone, "0300-1234567");
        return {};
      }],
      [(await import("../model/auditLogModel.js")).default, "create", async (entry) => {
        audits.push(entry);
      }],
    ],
    async () => {
      const response = createResponse();
      await updateHealthProfile(
        {
          userId: ids.patient,
          headers: {},
          body: {
            userId: ids.otherPatient,
            bloodGroup: "A+",
            emergencyContact: { name: "Sana", relationship: "Sister", phone: "0300-1234567" },
          },
        },
        response
      );
      assert.equal(response.body.success, true);
    }
  );
  recordAudit.allowWithoutConnection = false;
  assert.equal(updatedId, ids.patient);
  assert.equal(audits[0]?.action, "health-profile.write");
});

test("adding a family member is capped atomically at 10", async () => {
  let filter;
  await withStubs(
    [[userModel, "findOneAndUpdate", async (query) => {
      filter = query;
      return null;
    }]],
    async () => {
      const response = createResponse();
      await addDependent(
        { userId: ids.patient, body: { name: "Ali", relationship: "Son" } },
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(response.body.message, "You can add up to 10 family members");
    }
  );
  assert.deepEqual(filter, { _id: ids.patient, "dependents.9": { $exists: false } });
});

test("booking for a family member stores who the visit is for", async () => {
  const { slotDate } = daysFromNow(5);
  let created;
  await withStubs(
    [
      [userModel, "findById", () => chain({
        _id: ids.patient,
        name: "Account Holder",
        dependents: [
          { _id: ids.dependent, name: "Ali", relationship: "Son", dob: "2018-01-01", gender: "Male", archived: false },
        ],
      })],
      [doctorModel, "findById", () => chain({
        _id: ids.doctor,
        available: true,
        approvalStatus: "approved",
        fee: 1000,
        toObject: () => ({ _id: ids.doctor, name: "Dr. Test" }),
      })],
      [doctorModel, "updateOne", async () => ({ matchedCount: 1 })],
      [appointmentModel, "find", async () => []],
      [appointmentModel, "create", async (data) => {
        created = data;
        return { _id: ids.appointment, ...data };
      }],
    ],
    async () => {
      const response = createResponse();
      await bookAppointment(
        {
          body: {
            userId: ids.patient,
            docId: ids.doctor,
            slotDate,
            slotTime: "11:00",
            timeZone: "Asia/Karachi",
            dependentId: ids.dependent,
          },
        },
        response
      );
      assert.equal(response.body.success, true, response.body.message);

      const unknown = createResponse();
      await bookAppointment(
        { body: { userId: ids.patient, docId: ids.doctor, slotDate, slotTime: "12:00", dependentId: ids.review } },
        unknown
      );
      assert.equal(unknown.body.message, "Family member not found");
    }
  );
  assert.deepEqual(created.patientProfile, {
    kind: "dependent",
    dependentId: ids.dependent,
    name: "Ali",
    relationship: "Son",
    dob: "2018-01-01",
    gender: "Male",
  });
});

// ---- Rescheduling ------------------------------------------------------

const upcomingAppointment = (overrides = {}) => {
  const scheduledAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  scheduledAt.setUTCHours(10, 0, 0, 0);
  return {
    _id: ids.appointment,
    userId: ids.patient,
    docId: ids.doctor,
    bookingSource: "online",
    slotDate: "1_1_2030",
    slotTime: "10:00",
    timeZone: "UTC",
    scheduledAt,
    cancelled: false,
    isCompleted: false,
    rescheduleCount: 0,
    ...overrides,
  };
};

const availableDoctor = () =>
  chain({ _id: ids.doctor, available: true, approvalStatus: "approved" });

test("rescheduling reserves the new time, moves the visit, then frees the old time", async () => {
  const appointment = upcomingAppointment();
  const { slotDate } = daysFromNow(6);
  const doctorUpdates = [];
  let appointmentUpdate;
  await withStubs(
    [
      [appointmentModel, "findById", async () => appointment],
      [appointmentModel, "find", async () => []],
      [appointmentModel, "findOneAndUpdate", async (filter, update) => {
        appointmentUpdate = { filter, update };
        return { ...appointment, ...update.$set };
      }],
      [doctorModel, "findById", availableDoctor],
      [doctorModel, "updateOne", async (filter, update) => {
        doctorUpdates.push({ filter, update });
        return { matchedCount: 1 };
      }],
    ],
    async () => {
      const result = await rescheduleAppointment({
        appointmentId: ids.appointment,
        userId: ids.patient,
        slotDate,
        slotTime: "15:30",
        timeZone: "UTC",
      });
      assert.equal(result.success, true, result.message);
    }
  );
  // Guarded on the old time; approval must be given again; payment untouched.
  assert.equal(
    appointmentUpdate.filter.scheduledAt.getTime(),
    appointment.scheduledAt.getTime()
  );
  assert.equal(appointmentUpdate.update.$set.approvalStatus, "pending");
  assert.equal(appointmentUpdate.update.$set.payment, undefined);
  assert.equal(appointmentUpdate.update.$inc.rescheduleCount, 1);
  // First the reservation, then the release of the old minutes.
  assert.equal(doctorUpdates.length, 2);
  assert.ok(doctorUpdates[0].update.$addToSet);
  assert.deepEqual(
    doctorUpdates[1].update.$pull.reservedMeetingMinutes.$in,
    getReservedEpochMinutes(appointment.scheduledAt)
  );
  assert.equal(doctorUpdates[1].update.$pull["slots_booked.1_1_2030"], "10:00");
});

test("a small shift only checks minutes the appointment does not already hold", async () => {
  const appointment = upcomingAppointment({ timeZone: "UTC" });
  const shifted = new Date(appointment.scheduledAt.getTime() + 15 * 60 * 1000);
  const slotDate = `${shifted.getUTCDate()}_${shifted.getUTCMonth() + 1}_${shifted.getUTCFullYear()}`;
  const slotTime = `${String(shifted.getUTCHours()).padStart(2, "0")}:${String(shifted.getUTCMinutes()).padStart(2, "0")}`;
  const doctorUpdates = [];
  await withStubs(
    [
      [appointmentModel, "findById", async () => appointment],
      [appointmentModel, "find", async () => []],
      [appointmentModel, "findOneAndUpdate", async () => ({ ...appointment })],
      [doctorModel, "findById", availableDoctor],
      [doctorModel, "updateOne", async (filter, update) => {
        doctorUpdates.push({ filter, update });
        return { matchedCount: 1 };
      }],
    ],
    async () => {
      const result = await rescheduleAppointment({
        appointmentId: ids.appointment,
        userId: ids.patient,
        slotDate,
        slotTime,
        timeZone: "UTC",
      });
      assert.equal(result.success, true, result.message);
    }
  );
  const oldMinutes = getReservedEpochMinutes(appointment.scheduledAt);
  const newMinutes = getReservedEpochMinutes(shifted);
  const checked = doctorUpdates[0].filter.reservedMeetingMinutes.$not.$in;
  assert.deepEqual(checked, newMinutes.filter((minute) => !oldMinutes.includes(minute)));
  const released = doctorUpdates[1].update.$pull.reservedMeetingMinutes.$in;
  assert.deepEqual(released, oldMinutes.filter((minute) => !newMinutes.includes(minute)));
});

test("a lost race releases the new reservation and keeps the old one", async () => {
  const appointment = upcomingAppointment();
  const { slotDate } = daysFromNow(6);
  const doctorUpdates = [];
  await withStubs(
    [
      [appointmentModel, "findById", async () => appointment],
      [appointmentModel, "find", async () => []],
      [appointmentModel, "findOneAndUpdate", async () => null],
      [doctorModel, "findById", availableDoctor],
      [doctorModel, "updateOne", async (filter, update) => {
        doctorUpdates.push({ filter, update });
        return { matchedCount: 1 };
      }],
    ],
    async () => {
      const result = await rescheduleAppointment({
        appointmentId: ids.appointment,
        userId: ids.patient,
        slotDate,
        slotTime: "15:30",
        timeZone: "UTC",
      });
      assert.equal(result.success, false);
      assert.equal(result.message, "This appointment changed. Refresh and try again.");
    }
  );
  const released = doctorUpdates[1].update.$pull.reservedMeetingMinutes.$in;
  const oldMinutes = getReservedEpochMinutes(appointment.scheduledAt);
  assert.ok(released.every((minute) => !oldMinutes.includes(minute)));
  assert.equal(doctorUpdates[1].update.$pull["slots_booked.1_1_2030"], undefined);
});

test("rescheduling is refused for other patients, hub visits, past visits and after 3 moves", async () => {
  const { slotDate } = daysFromNow(6);
  const attempt = (appointment, userId = ids.patient) =>
    withStubs(
      [[appointmentModel, "findById", async () => appointment]],
      () =>
        rescheduleAppointment({
          appointmentId: ids.appointment,
          userId,
          slotDate,
          slotTime: "15:30",
          timeZone: "UTC",
        })
    );
  assert.equal((await attempt(upcomingAppointment(), ids.otherPatient)).message, "Appointment not found");
  assert.equal(
    (await attempt(upcomingAppointment({ bookingSource: "hub" }))).message,
    "Hub appointments are rescheduled by the care hub"
  );
  assert.equal(
    (await attempt(upcomingAppointment({ scheduledAt: new Date(Date.now() - 60000) }))).message,
    "Only upcoming appointments can be rescheduled"
  );
  assert.equal(
    (await attempt(upcomingAppointment({ rescheduleCount: 3 }))).message,
    "This appointment has already been rescheduled 3 times"
  );
});

// ---- Doctor's view of the patient -------------------------------------

test("doctors see a patient summary only through their own appointment", async () => {
  let recordFilter;
  const appointment = {
    _id: ids.appointment,
    userId: ids.patient,
    docId: ids.doctor,
    cancelled: false,
    approvalStatus: "approved",
    patientProfile: { kind: "dependent", dependentId: ids.dependent, name: "Ali" },
  };
  await withStubs(
    [
      [appointmentModel, "findById", async () => appointment],
      [appointmentModel, "find", () => chain([{ _id: "64b0000000000000000000a2", slotDate: "1_1_2026" }])],
      [userModel, "findById", () => chain({
        name: "Account Holder",
        allergies: ["Holder allergy"],
        emergencyContact: { name: "Sana" },
        dependents: [
          { _id: ids.dependent, name: "Ali", relationship: "Son", allergies: ["Peanuts"] },
        ],
      })],
      [clinicalRecordModel, "find", async (filter) => {
        recordFilter = filter;
        return [{ appointmentId: "64b0000000000000000000a2", diagnosis: "Earlier visit", medications: [], labTests: [] }];
      }],
    ],
    async () => {
      const denied = createResponse();
      await getPatientSummaryForDoctor(
        { doctorId: ids.otherDoctor, params: { appointmentId: ids.appointment }, headers: {} },
        denied
      );
      assert.equal(denied.statusCode, 404);
      assert.equal(denied.body.summary, undefined);

      const allowed = createResponse();
      await getPatientSummaryForDoctor(
        { doctorId: ids.doctor, params: { appointmentId: ids.appointment }, headers: {} },
        allowed
      );
      assert.equal(allowed.body.success, true);
      // The visit is for the family member, so their details are shown.
      assert.equal(allowed.body.summary.patient.name, "Ali");
      assert.deepEqual(allowed.body.summary.patient.allergies, ["Peanuts"]);
      assert.equal(allowed.body.summary.history[0].diagnosis, "Earlier visit");
    }
  );
  // Only this doctor's own earlier records are shared.
  assert.equal(recordFilter.doctorId, ids.doctor);
});

test("patient summary works for hub patients who have no online account", async () => {
  let userLookups = 0;
  await withStubs(
    [
      [appointmentModel, "findById", async () => ({
        _id: ids.appointment,
        userId: "hub-patient-1b2c3d",
        docId: ids.doctor,
        cancelled: false,
        approvalStatus: "approved",
        bookingSource: "hub",
        userData: { name: "Walk-in patient" },
      })],
      [appointmentModel, "find", () => chain([])],
      [userModel, "findById", () => {
        userLookups += 1;
        return chain(null);
      }],
    ],
    async () => {
      const response = createResponse();
      await getPatientSummaryForDoctor(
        { doctorId: ids.doctor, params: { appointmentId: ids.appointment }, headers: {} },
        response
      );
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.success, true);
      assert.equal(response.body.summary.patient.name, "Walk-in patient");
      assert.equal(userLookups, 0);
    }
  );
});

// ---- Reviews -------------------------------------------------------------

test("patients can review only their own completed visit, once", async () => {
  const completed = { _id: ids.appointment, userId: ids.patient, docId: ids.doctor, isCompleted: true, cancelled: false };
  let created = 0;
  await withStubs(
    [
      [appointmentModel, "findById", async () => completed],
      [doctorReviewModel, "create", async () => {
        created += 1;
        if (created > 1) throw Object.assign(new Error("dup"), { code: 11000 });
        return {};
      }],
    ],
    async () => {
      const send = async (userId, body) => {
        const response = createResponse();
        await submitDoctorReview({ userId, headers: {}, body: { appointmentId: ids.appointment, ...body } }, response);
        return response;
      };
      assert.equal((await send(ids.patient, { rating: 6 })).body.message, "Choose a rating from 1 to 5");
      assert.equal((await send(ids.otherPatient, { rating: 5 })).statusCode, 404);
      assert.equal((await send(ids.patient, { rating: 5, comment: "Clear advice" })).body.success, true);
      assert.equal((await send(ids.patient, { rating: 4 })).statusCode, 409);
    }
  );
  await withStubs(
    [[appointmentModel, "findById", async () => ({ ...completed, isCompleted: false })]],
    async () => {
      const response = createResponse();
      await submitDoctorReview(
        { userId: ids.patient, headers: {}, body: { appointmentId: ids.appointment, rating: 5 } },
        response
      );
      assert.equal(response.body.message, "You can review a doctor after a completed visit");
    }
  );
});

test("public reviews never include who wrote them, and hiding needs a reason", async () => {
  await withStubs(
    [[doctorReviewModel, "find", () => chain([
      { _id: ids.review, rating: 5, comment: "Good", patientId: ids.patient, appointmentId: ids.appointment, createdAt: new Date() },
    ])]],
    async () => {
      const response = createResponse();
      await listDoctorReviews({ params: { docId: ids.doctor } }, response);
      assert.equal(response.body.success, true);
      assert.deepEqual(Object.keys(response.body.reviews[0]).sort(), ["_id", "comment", "createdAt", "rating"]);
    }
  );
  const response = createResponse();
  await moderateReview(
    { admin: { id: "admin" }, headers: {}, body: { reviewId: ids.review, status: "hidden", reason: "" } },
    response
  );
  assert.equal(response.body.message, "Enter a reason for hiding this review");
});

// ---- Credentials ---------------------------------------------------------

test("doctor credentials need a registration number and a valid qualification", () => {
  assert.deepEqual(
    normalizeCredentials({
      pmdcNumber: " 12345-p ",
      qualifications: [{ degree: "MBBS", institution: "KEMU", year: "2015" }],
      subSpecialities: ["Diabetes"],
    }),
    {
      pmdcNumber: "12345-P",
      qualifications: [{ degree: "MBBS", institution: "KEMU", year: 2015 }],
      subSpecialities: ["Diabetes"],
    }
  );
  assert.ok(normalizeCredentials({ qualifications: [{ degree: "MBBS" }] }).error);
  assert.ok(normalizeCredentials({ pmdcNumber: "1", qualifications: [] }).error);
  assert.ok(normalizeCredentials({ pmdcNumber: "1", qualifications: [{ degree: "MBBS", year: 1800 }] }).error);
  assert.ok(normalizeCredentials({ pmdcNumber: "<script>", qualifications: [{ degree: "MBBS" }] }).error);
});

test("admins can only review submitted credentials and must explain a rejection", async () => {
  let filter;
  await withStubs(
    [[doctorModel, "findOneAndUpdate", async (query) => {
      filter = query;
      return null;
    }]],
    async () => {
      const missingNote = createResponse();
      await reviewDoctorCredentials(
        { admin: { id: "a" }, headers: {}, body: { docId: ids.doctor, decision: "rejected", note: "" } },
        missingNote
      );
      assert.equal(missingNote.body.message, "Explain what the doctor needs to correct");

      const notWaiting = createResponse();
      await reviewDoctorCredentials(
        { admin: { id: "a" }, headers: {}, body: { docId: ids.doctor, decision: "verified" } },
        notWaiting
      );
      assert.equal(notWaiting.statusCode, 409);
    }
  );
  assert.deepEqual(filter, { _id: ids.doctor, credentialStatus: "submitted" });
});

// ---- Follow-up advice ----------------------------------------------------

test("follow-up advice is optional and limited to 1-365 days", () => {
  const base = { diagnosis: "Review", notes: "", medications: [], labTests: [] };
  assert.deepEqual(
    normalizeClinicalRecord({ ...base, followUp: { inDays: "14", note: " Recheck BP " } }).followUp,
    { inDays: 14, note: "Recheck BP" }
  );
  assert.equal(normalizeClinicalRecord({ ...base, followUp: { inDays: "" } }).followUp, undefined);
  assert.ok(normalizeClinicalRecord({ ...base, followUp: { inDays: 0 } }).error);
  assert.ok(normalizeClinicalRecord({ ...base, followUp: { inDays: 400 } }).error);
  assert.ok(normalizeClinicalRecord({ ...base, followUp: { note: "No days" } }).error);
});

// ---- Migration -------------------------------------------------------------

test("index migration 2 creates session TTL and review indexes; down keeps integrity ones", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, keys, options]),
      dropIndex: async (indexName) => dropped.push([name, indexName]),
    }),
  };
  await reviewIndexMigration.up(db);
  assert.ok(
    created.some(
      ([name, keys, options]) =>
        name === "sessions" && keys.expiresAt === 1 && options.expireAfterSeconds === 0
    )
  );
  assert.ok(created.some(([name, keys, options]) => name === "doctorreviews" && keys.appointmentId === 1 && options.unique));
  await reviewIndexMigration.down(db);
  assert.ok(dropped.every(([, indexName]) => !["expiresAt_1", "sessionId_1", "email_1", "appointmentId_1"].includes(indexName)));
  assert.equal(dropped.length, reviewIndexMigration.queryIndexes.length);
});
