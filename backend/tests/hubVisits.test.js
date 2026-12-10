import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import hubStaffModel from "../model/hubStaffModel.js";
import { applyHubVisitOp, maxOpsPerVisit } from "../utils/hubVisitOps.js";
import { hubVisitOpBody, hubStaffRoleBody } from "../validation/schemas.js";
import { getHubIntakeForDoctor } from "../controllers/hubIntakeController.js";
import { createHubStaff, setHubStaffRole } from "../controllers/adminController.js";
import { up, down } from "../migrations/20261127000000-hub-visits.js";

const appointmentId = "65f000000000000000000001";
const hub = { _id: "65f0000000000000000000aa" };
const nurse = { _id: "65f0000000000000000000bb", name: "Nurse Amina", staffRole: "nurse" };
const coordinator = { _id: "65f0000000000000000000cc", name: "Desk", staffRole: "coordinator" };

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

const op = (type, data, extra = {}) => ({
  opId: `op-${type}-12345678`,
  appointmentId,
  type,
  occurredAt: new Date().toISOString(),
  data,
  ...extra,
});

// Stubs the three models used by applyHubVisitOp and restores them after.
const withModels = async (
  { appointment, visit = null, latest, updated = null },
  run
) => {
  const original = {
    appointmentFindOne: appointmentModel.findOne,
    visitFindOne: hubVisitModel.findOne,
    visitCreate: hubVisitModel.create,
    visitUpdate: hubVisitModel.findOneAndUpdate,
  };
  const calls = { appointmentFilter: null, update: null, created: null, visitReads: 0 };
  appointmentModel.findOne = (filter) => {
    calls.appointmentFilter = filter;
    return { select: () => ({ lean: async () => appointment }) };
  };
  hubVisitModel.findOne = () => ({
    lean: async () => {
      calls.visitReads += 1;
      return calls.visitReads === 1 ? visit : latest ?? visit;
    },
  });
  hubVisitModel.create = async (data) => {
    calls.created = data;
    return data;
  };
  hubVisitModel.findOneAndUpdate = async (filter, update) => {
    calls.update = { filter, update };
    return updated;
  };
  try {
    await run(calls);
  } finally {
    appointmentModel.findOne = original.appointmentFindOne;
    hubVisitModel.findOne = original.visitFindOne;
    hubVisitModel.create = original.visitCreate;
    hubVisitModel.findOneAndUpdate = original.visitUpdate;
  }
};

const approvedAppointment = (extra = {}) => ({
  _id: appointmentId,
  cancelled: false,
  isCompleted: false,
  approvalStatus: "approved",
  payment: true,
  scheduledAt: new Date(Date.now() + 30 * 60 * 1000),
  ...extra,
});

test("hub visit operations are validated: ranges, blood pressure pairs, identity and versions", () => {
  assert.equal(hubVisitOpBody.safeParse(op("vitals", { heartRate: 72 })).success, true);
  const outOfRange = hubVisitOpBody.safeParse(op("vitals", { heartRate: 720 }));
  assert.equal(outOfRange.success, false);
  assert.equal(outOfRange.error.issues[0].message, "Enter measurements within the allowed ranges");
  assert.equal(
    hubVisitOpBody.safeParse(op("vitals", { note: "calm" })).error.issues[0].message,
    "Enter at least one measurement"
  );
  assert.equal(
    hubVisitOpBody.safeParse(op("vitals", { systolic: 120 })).error.issues[0].message,
    "Enter both blood pressure numbers"
  );
  assert.equal(hubVisitOpBody.safeParse(op("vitals", { systolic: 80, diastolic: 120 })).success, false);
  assert.equal(
    hubVisitOpBody.safeParse(op("check-in", { identityMethod: "fingerprint" })).error.issues[0].message,
    "Choose how the patient's identity was checked"
  );
  // History edits must say which version they were based on.
  assert.equal(hubVisitOpBody.safeParse(op("history", { allergies: "None" })).success, false);
  assert.equal(
    hubVisitOpBody.safeParse(op("history", { allergies: "None" }, { baseVersion: 2 })).success,
    true
  );
  assert.equal(hubVisitOpBody.safeParse(op("check-in", { identityMethod: "cnic-seen" }, { opId: "x" })).success, false);
  assert.equal(hubVisitOpBody.safeParse({ ...op("ready-for-doctor", {}), type: "diagnose" }).success, false);
  assert.equal(hubStaffRoleBody.safeParse({ staffId: hub._id, staffRole: "doctor" }).success, false);
});

test("check-in is one guarded update that records the op id, staff and identity method", async () => {
  const updated = { appointmentId, version: 1, appliedOps: ["op-check-in-12345678"], checkIn: { at: new Date() } };
  await withModels({ appointment: approvedAppointment(), updated }, async (calls) => {
    const result = await applyHubVisitOp({
      op: op("check-in", { identityMethod: "cnic-seen" }),
      hub,
      staff: coordinator,
    });
    assert.equal(result.ok, true);
    assert.equal(result.body.message, "Patient checked in");
    assert.equal(result.body.visit.appliedOps, undefined);
    assert.deepEqual(calls.appointmentFilter, { _id: appointmentId, hubId: hub._id, bookingSource: "hub" });
    assert.deepEqual(calls.created, { appointmentId, hubId: hub._id });
    const { filter, update } = calls.update;
    assert.deepEqual(filter.appliedOps, { $ne: "op-check-in-12345678" });
    assert.deepEqual(filter["checkIn.at"], { $exists: false });
    assert.deepEqual(filter["discharge.at"], { $exists: false });
    assert.deepEqual(filter[`appliedOps.${maxOpsPerVisit - 1}`], { $exists: false });
    assert.deepEqual(update.$push, { appliedOps: "op-check-in-12345678" });
    assert.deepEqual(update.$inc, { version: 1 });
    assert.equal(update.$set.identity.method, "cnic-seen");
    assert.equal(update.$set.checkIn.by.name, "Desk");
  });
});

test("a replayed operation is not applied twice", async () => {
  const visit = { appointmentId, version: 3, appliedOps: ["op-vitals-12345678"], vitals: [{ heartRate: 70 }] };
  await withModels({ appointment: approvedAppointment(), visit }, async (calls) => {
    const result = await applyHubVisitOp({ op: op("vitals", { heartRate: 70 }), hub, staff: nurse });
    assert.equal(result.ok, true);
    assert.equal(result.body.duplicate, true);
    assert.equal(calls.update, null);
    assert.equal(calls.created, null);
  });
});

test("only nurses and health workers record vitals and history", async () => {
  await withModels({ appointment: approvedAppointment() }, async (calls) => {
    const result = await applyHubVisitOp({ op: op("vitals", { heartRate: 70 }), hub, staff: coordinator });
    assert.equal(result.status, 403);
    assert.equal(result.body.message, "Only a nurse or health worker can record vitals and history");
    assert.equal(calls.appointmentFilter, null);
  });
  const visit = { appointmentId, version: 1, appliedOps: ["a"], checkIn: { at: new Date() } };
  await withModels(
    { appointment: approvedAppointment(), visit, updated: { ...visit, version: 2, vitals: [{ heartRate: 70 }] } },
    async (calls) => {
      const result = await applyHubVisitOp({
        op: op("vitals", { heartRate: 70, spo2: 97, note: "" }),
        hub,
        staff: { ...nurse, staffRole: "health-worker" },
      });
      assert.equal(result.ok, true);
      const reading = calls.update.update.$push.vitals;
      assert.equal(reading.heartRate, 70);
      assert.equal(reading.spo2, 97);
      assert.equal(reading.opId, "op-vitals-12345678");
      assert.equal("systolic" in reading, false);
      assert.deepEqual(calls.update.filter["checkIn.at"], { $exists: true });
    }
  );
});

test("a stale history edit is a conflict and returns the newer visit instead of overwriting", async () => {
  const visit = { appointmentId, version: 4, historyVersion: 3, appliedOps: ["a", "b"], checkIn: { at: new Date() } };
  await withModels({ appointment: approvedAppointment(), visit, latest: visit }, async (calls) => {
    const result = await applyHubVisitOp({
      op: op("history", { allergies: "Penicillin", currentMedicines: "", knownConditions: "", reasonForVisit: "" }, { baseVersion: 2 }),
      hub,
      staff: nurse,
    });
    assert.equal(calls.update.filter.historyVersion, 2);
    assert.deepEqual(calls.update.update.$inc, { historyVersion: 1, version: 1 });
    assert.equal(result.status, 409);
    assert.equal(result.body.conflict, true);
    assert.equal(result.body.message, "Someone else changed this record. Review the latest version and try again.");
    assert.equal(result.body.visit.version, 4);
    assert.equal(result.body.visit.appliedOps, undefined);
  });
});

test("visits refuse changes after discharge, before check-in and for cancelled appointments", async () => {
  const discharged = { appointmentId, version: 5, appliedOps: ["a"], checkIn: { at: new Date() }, discharge: { at: new Date() } };
  await withModels({ appointment: approvedAppointment(), visit: discharged }, async () => {
    const result = await applyHubVisitOp({ op: op("ready-for-doctor", {}), hub, staff: coordinator });
    assert.equal(result.status, 409);
    assert.equal(result.body.message, "This hub visit has already been discharged");
  });
  const fresh = { appointmentId, version: 0, appliedOps: [] };
  await withModels({ appointment: approvedAppointment(), visit: fresh }, async () => {
    const result = await applyHubVisitOp({ op: op("ready-for-doctor", {}), hub, staff: coordinator });
    assert.equal(result.body.message, "Check the patient in first");
  });
  await withModels({ appointment: approvedAppointment({ cancelled: true }) }, async (calls) => {
    const result = await applyHubVisitOp({ op: op("check-in", { identityMethod: "known-to-staff" }), hub, staff: coordinator });
    assert.equal(result.status, 409);
    assert.equal(result.body.message, "This appointment was cancelled, so the hub visit cannot change");
    assert.equal(calls.update, null);
  });
  await withModels({ appointment: null }, async () => {
    const result = await applyHubVisitOp({ op: op("check-in", { identityMethod: "known-to-staff" }), hub, staff: coordinator });
    assert.equal(result.status, 404);
  });
});

test("check-in is limited to the visit day and to approved appointments", async () => {
  await withModels(
    { appointment: approvedAppointment({ scheduledAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000) }) },
    async (calls) => {
      const result = await applyHubVisitOp({ op: op("check-in", { identityMethod: "cnic-seen" }), hub, staff: coordinator });
      assert.equal(result.body.message, "Patients can be checked in only on the day of their appointment");
      assert.equal(calls.update, null);
    }
  );
  await withModels({ appointment: approvedAppointment({ approvalStatus: "pending" }) }, async () => {
    const result = await applyHubVisitOp({ op: op("check-in", { identityMethod: "cnic-seen" }), hub, staff: coordinator });
    assert.equal(result.body.message, "The doctor must approve the appointment before check-in");
  });
});

test("discharge as seen by the doctor needs the doctor to have joined or completed the visit", async () => {
  const visit = { appointmentId, version: 2, appliedOps: ["a"], checkIn: { at: new Date() } };
  await withModels({ appointment: approvedAppointment(), visit }, async (calls) => {
    const result = await applyHubVisitOp({
      op: op("discharge", { outcome: "seen-by-doctor", note: "" }),
      hub,
      staff: coordinator,
    });
    assert.equal(result.body.message, "The doctor has not joined this visit yet");
    assert.equal(calls.update, null);
  });
  await withModels(
    {
      appointment: approvedAppointment({ attendance: { doctorJoinedAt: new Date() } }),
      visit,
      updated: { ...visit, version: 3, discharge: { at: new Date(), outcome: "seen-by-doctor" } },
    },
    async (calls) => {
      const result = await applyHubVisitOp({
        op: op("discharge", { outcome: "seen-by-doctor", note: "Went home" }),
        hub,
        staff: coordinator,
      });
      assert.equal(result.ok, true);
      assert.equal(calls.update.update.$set.discharge.outcome, "seen-by-doctor");
    }
  );
});

test("queued operations with a future or very old device time are refused", async () => {
  for (const offsetMs of [60 * 60 * 1000, -8 * 24 * 60 * 60 * 1000]) {
    await withModels({ appointment: approvedAppointment() }, async (calls) => {
      const result = await applyHubVisitOp({
        op: op("check-in", { identityMethod: "cnic-seen" }, { occurredAt: new Date(Date.now() + offsetMs).toISOString() }),
        hub,
        staff: coordinator,
      });
      assert.equal(result.status, 400);
      assert.equal(calls.appointmentFilter, null);
    });
  }
});

test("doctors see hub intake only for their own hub appointments, without staff ids", async () => {
  const originalAppointment = appointmentModel.findOne;
  const originalVisit = hubVisitModel.findOne;
  let appointmentFilter;
  appointmentModel.findOne = (filter) => {
    appointmentFilter = filter;
    return { select: () => ({ lean: async () => (filter.docId === "doc-1" ? { _id: appointmentId } : null) }) };
  };
  hubVisitModel.findOne = () => ({
    select: () => ({
      lean: async () => ({
        appointmentId,
        checkIn: { at: new Date(), by: { staffId: "staff-id", name: "Desk" } },
        identity: { method: "cnic-seen" },
        vitals: [{ opId: "op", receivedAt: new Date(), measuredAt: new Date(), heartRate: 80, recordedBy: { staffId: "s", name: "Nurse Amina" } }],
        history: { allergies: "None", currentMedicines: "", knownConditions: "", reasonForVisit: "Cough", updatedAt: new Date(), updatedBy: { staffId: "s", name: "Nurse Amina" } },
      }),
    }),
  });
  try {
    const response = createResponse();
    await getHubIntakeForDoctor({ params: { appointmentId }, doctorId: "doc-1" }, response);
    assert.deepEqual(appointmentFilter, { _id: appointmentId, docId: "doc-1", bookingSource: "hub" });
    const { intake } = response.body;
    assert.equal(intake.vitals[0].recordedBy, "Nurse Amina");
    assert.equal(intake.vitals[0].opId, undefined);
    assert.equal(intake.history.recordedBy, "Nurse Amina");
    assert.equal(JSON.stringify(intake).includes("staff-id"), false);

    const other = createResponse();
    await getHubIntakeForDoctor({ params: { appointmentId }, doctorId: "doc-2" }, other);
    assert.equal(other.statusCode, 404);
    const bad = createResponse();
    await getHubIntakeForDoctor({ params: { appointmentId: { $ne: null } }, doctorId: "doc-1" }, bad);
    assert.equal(bad.statusCode, 404);
  } finally {
    appointmentModel.findOne = originalAppointment;
    hubVisitModel.findOne = originalVisit;
  }
});

test("admins set hub staff roles; invalid roles are refused at creation", async () => {
  const originalUpdate = hubStaffModel.findByIdAndUpdate;
  let update;
  hubStaffModel.findByIdAndUpdate = async (id, change) => {
    update = { id, change };
    return { _id: id, ...change };
  };
  try {
    const response = createResponse();
    await setHubStaffRole(
      { body: { staffId: nurse._id, staffRole: "nurse" }, headers: {}, admin: { _id: "admin-1" } },
      response
    );
    assert.equal(response.body.success, true);
    assert.deepEqual(update, { id: nurse._id, change: { staffRole: "nurse" } });

    const created = createResponse();
    await createHubStaff(
      { body: { hubId: hub._id, name: "X", email: "x@example.com", password: "long-password", staffRole: "doctor" } },
      created
    );
    assert.equal(created.statusCode, 400);
    assert.equal(created.body.message, "Choose a valid staff role");
  } finally {
    hubStaffModel.findByIdAndUpdate = originalUpdate;
  }
});

test("hub visit migration creates a unique appointment index and down drops only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push({ name, keys, options }),
      dropIndex: async (indexName) => {
        dropped.push(indexName);
        if (indexName === "hubId_1_createdAt_-1") throw Object.assign(new Error("missing"), { code: 27 });
      },
    }),
  };
  await up(db);
  assert.equal(created[0].name, "hubvisits");
  assert.deepEqual(created[0].keys, { appointmentId: 1 });
  assert.equal(created[0].options.unique, true);
  await down(db);
  assert.deepEqual(dropped, ["appointmentId_1", "hubId_1_createdAt_-1"]);
});
