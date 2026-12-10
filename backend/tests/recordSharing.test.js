import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import auditLogModel from "../model/auditLogModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import clinicalRecordRevisionModel from "../model/clinicalRecordRevisionModel.js";
import recordShareModel from "../model/recordShareModel.js";
import { recordAudit } from "../utils/audit.js";
import { saveDoctorClinicalRecord } from "../controllers/clinicalRecordController.js";
import { getSharedRecordsForDoctor, saveRecordShare } from "../controllers/recordSharingController.js";
import {
  appointmentAllowsSharing,
  shareForPatient,
  shareStatus,
  sharedRecordForDoctor,
  subjectKey,
} from "../utils/recordSharing.js";
import { recordShareBody } from "../validation/schemas.js";

// Phase 8C: record history and consent-based record sharing.

const createResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

// A query chain stub: find().select().sort().limit().lean()
const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    limit: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  const originalAllow = recordAudit.allowWithoutConnection;
  recordAudit.allowWithoutConnection = true;
  try {
    await run();
  } finally {
    for (const [target, key, value] of originals) target[key] = value;
    recordAudit.allowWithoutConnection = originalAllow;
  }
};

const id = (n) => n.toString(16).padStart(24, "0");

test("sharing rules: status, person, allowed visits", () => {
  const now = new Date("2026-11-23T10:00:00Z");
  assert.equal(shareStatus(null, now), "none");
  assert.equal(shareStatus({ expiresAt: new Date("2026-11-24T00:00:00Z") }, now), "active");
  assert.equal(shareStatus({ expiresAt: new Date("2026-11-22T00:00:00Z") }, now), "expired");
  assert.equal(
    shareStatus({ expiresAt: new Date("2026-11-24T00:00:00Z"), revokedAt: new Date("2026-11-23T09:00:00Z") }, now),
    "revoked"
  );
  assert.equal(subjectKey({ patientProfile: { kind: "dependent", dependentId: "dep-1" } }), "dep-1");
  assert.equal(subjectKey({ patientProfile: { kind: "self" } }), "");
  assert.equal(subjectKey({}), "");
  assert.equal(appointmentAllowsSharing({ docId: "d", cancelled: false }), true);
  assert.equal(appointmentAllowsSharing({ docId: "d", cancelled: true }), false);
  assert.equal(appointmentAllowsSharing({ docId: "d", approvalStatus: "rejected" }), false);
});

test("the doctor's view names the author; the patient view has no record content", () => {
  const view = sharedRecordForDoctor(
    { _id: id(1), diagnosis: "Example", medications: [{ name: "Medicine" }], labTests: [], version: 2 },
    { docData: { name: "Dr. Author", speciality: "General physician" }, slotDate: "1_11_2026" }
  );
  assert.equal(view.writtenBy, "Dr. Author");
  assert.equal(view.version, 2);
  const patientView = shareForPatient({
    appointmentId: id(2),
    doctorName: "Dr. Reader",
    recordIds: [id(1)],
    expiresAt: new Date(Date.now() + 1000 * 60),
    history: [{ action: "shared", at: new Date(), recordCount: 1 }],
  });
  assert.equal(patientView.status, "active");
  assert.equal(patientView.recordCount, 1);
  assert.equal("diagnosis" in patientView, false);
});

test("share requests: at least one record, no repeats, 7/30/90 days only", () => {
  const base = { appointmentId: id(1), recordIds: [id(2)], days: 30 };
  assert.equal(recordShareBody.safeParse(base).success, true);
  assert.equal(recordShareBody.safeParse({ ...base, recordIds: [] }).success, false);
  assert.equal(recordShareBody.safeParse({ ...base, recordIds: [id(2), id(2)] }).success, false);
  assert.equal(recordShareBody.safeParse({ ...base, days: 14 }).success, false);
  assert.equal(recordShareBody.safeParse({ ...base, days: "30" }).success, false);
  assert.equal(
    recordShareBody.safeParse({ ...base, recordIds: Array.from({ length: 21 }, (_, n) => id(n + 10)) }).success,
    false
  );
});

const endedVisit = {
  _id: id(50),
  docId: "doctor-1",
  userId: "patient-1",
  approvalStatus: "approved",
  payment: true,
  cancelled: false,
  meetingEndedAt: new Date(),
};
const editBody = {
  docId: "doctor-1",
  diagnosis: "Updated",
  notes: "",
  medications: [{ name: "Medicine B", dosage: "1", frequency: "Daily", duration: "3 days" }],
  labTests: [],
};

test("editing a record keeps the replaced version first", async () => {
  const existing = {
    _id: id(60),
    appointmentId: endedVisit._id,
    doctorId: "doctor-1",
    diagnosis: "Original",
    medications: [{ name: "Medicine A", dosage: "1", frequency: "Daily", duration: "5 days" }],
    labTests: [],
    version: 2,
    updatedAt: new Date("2026-11-20T00:00:00Z"),
  };
  const revisions = [];
  let updateFilter;
  let updateSet;
  await withStubs(
    [
      [appointmentModel, "findById", async () => endedVisit],
      [clinicalRecordModel, "findOne", () => chain(existing)],
      [clinicalRecordRevisionModel, "create", async (doc) => {
        revisions.push(doc);
        return { _id: "revision-1", ...doc };
      }],
      [clinicalRecordModel, "findOneAndUpdate", async (filter, update) => {
        updateFilter = filter;
        updateSet = update.$set;
        return { ...existing, ...update.$set };
      }],
      [auditLogModel, "create", async () => ({})],
    ],
    async () => {
      const response = createResponse();
      await saveDoctorClinicalRecord({ params: { appointmentId: endedVisit._id }, body: editBody, headers: {} }, response);
      assert.equal(response.statusCode, 200, response.body.message);
    }
  );
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0].version, 2);
  assert.equal(revisions[0].diagnosis, "Original");
  assert.equal(revisions[0].medications[0].name, "Medicine A");
  assert.equal(revisions[0].replacedBy, "doctor-1");
  assert.equal(updateFilter.version, 2);
  assert.equal(updateSet.version, 3);
});

test("a simultaneous edit is refused, never silently lost", async () => {
  const existing = { _id: id(61), appointmentId: endedVisit._id, doctorId: "doctor-1", diagnosis: "Original" };
  let updates = 0;
  let removed = 0;
  // 1) Another edit already kept this version: the revision insert collides.
  await withStubs(
    [
      [appointmentModel, "findById", async () => endedVisit],
      [clinicalRecordModel, "findOne", () => chain(existing)],
      [clinicalRecordRevisionModel, "create", async () => {
        throw Object.assign(new Error("duplicate"), { code: 11000 });
      }],
      [clinicalRecordModel, "findOneAndUpdate", async () => {
        updates += 1;
        return null;
      }],
    ],
    async () => {
      const response = createResponse();
      await saveDoctorClinicalRecord({ params: { appointmentId: endedVisit._id }, body: editBody, headers: {} }, response);
      assert.equal(response.statusCode, 409);
      assert.equal(response.body.message, "This visit record was changed elsewhere. Reload it and try again.");
    }
  );
  assert.equal(updates, 0);

  // 2) The guarded update finds a different version: the unused revision goes.
  let legacyFilter;
  await withStubs(
    [
      [appointmentModel, "findById", async () => endedVisit],
      [clinicalRecordModel, "findOne", () => chain(existing)],
      [clinicalRecordRevisionModel, "create", async (doc) => ({ _id: "revision-x", ...doc })],
      [clinicalRecordRevisionModel, "deleteOne", async () => {
        removed += 1;
      }],
      [clinicalRecordModel, "findOneAndUpdate", async (filter) => {
        legacyFilter = filter;
        return null;
      }],
    ],
    async () => {
      const response = createResponse();
      await saveDoctorClinicalRecord({ params: { appointmentId: endedVisit._id }, body: editBody, headers: {} }, response);
      assert.equal(response.statusCode, 409);
    }
  );
  // A record saved before versions existed is matched as "no version".
  assert.deepEqual(legacyFilter.version, { $exists: false });
  assert.equal(removed, 1);
});

const readerVisit = {
  _id: id(70),
  docId: "doctor-2",
  userId: id(80),
  cancelled: false,
  approvalStatus: "approved",
  patientProfile: { kind: "self" },
  docData: { name: "Dr. Reader" },
};

test("a doctor reads shared records only while the consent is active", async () => {
  const activeShare = {
    _id: "share-1",
    userId: id(80),
    doctorId: "doctor-2",
    recordIds: [id(91), id(92)],
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  };
  let share = null;
  let viewUpdates = 0;
  const audits = [];
  await withStubs(
    [
      [appointmentModel, "findById", () => chain(readerVisit)],
      [recordShareModel, "findOne", () => chain(share)],
      [recordShareModel, "updateOne", async () => {
        viewUpdates += 1;
      }],
      [clinicalRecordModel, "find", () =>
        chain([
          { _id: id(91), appointmentId: id(101), diagnosis: "Shared", medications: [], labTests: [] },
          // A family member's record cannot come through the account holder's consent.
          { _id: id(92), appointmentId: id(102), diagnosis: "Other person", medications: [], labTests: [] },
        ])],
      [appointmentModel, "find", () =>
        chain([
          { _id: id(101), docData: { name: "Dr. Author" }, patientProfile: { kind: "self" } },
          { _id: id(102), docData: { name: "Dr. Author" }, patientProfile: { kind: "dependent", dependentId: "dep-1" } },
        ])],
      [auditLogModel, "create", async (entry) => audits.push(entry)],
    ],
    async () => {
      const read = async (doctorId) => {
        const response = createResponse();
        await getSharedRecordsForDoctor({ doctorId, params: { appointmentId: readerVisit._id }, headers: {} }, response);
        return response;
      };

      const none = await read("doctor-2");
      assert.equal(none.body.shared, false);

      share = { ...activeShare, revokedAt: new Date() };
      assert.equal((await read("doctor-2")).body.shared, false);

      share = { ...activeShare, expiresAt: new Date(Date.now() - 1000) };
      assert.equal((await read("doctor-2")).body.shared, false);

      share = activeShare;
      const other = await read("doctor-3");
      assert.equal(other.statusCode, 404);

      const ok = await read("doctor-2");
      assert.equal(ok.body.shared, true);
      assert.deepEqual(ok.body.records.map((record) => record.diagnosis), ["Shared"]);
      assert.equal(ok.body.records[0].writtenBy, "Dr. Author");
      assert.equal(viewUpdates, 1);
    }
  );
  await new Promise((resolve) => setImmediate(resolve));
  const actions = audits.map((entry) => `${entry.action}:${entry.outcome}`);
  assert.ok(actions.includes("record-share.view:denied"));
  assert.ok(actions.includes("record-share.view:success"));
  assert.equal(JSON.stringify(audits).includes("Shared"), false);
});

test("a patient can share only records from the same person's own visits", async () => {
  let saved = 0;
  await withStubs(
    [
      [appointmentModel, "findOne", () => chain({ ...readerVisit, userId: "patient-1" })],
      // Only one of the two requested records qualifies.
      [clinicalRecordModel, "find", () => chain([{ _id: id(91), appointmentId: id(101) }])],
      [appointmentModel, "find", () => chain([{ _id: id(101), patientProfile: { kind: "self" } }])],
      [recordShareModel, "findOneAndUpdate", async () => {
        saved += 1;
        return null;
      }],
      [auditLogModel, "create", async () => ({})],
    ],
    async () => {
      const response = createResponse();
      await saveRecordShare(
        { userId: "patient-1", body: { appointmentId: readerVisit._id, recordIds: [id(91), id(93)], days: 30 }, headers: {} },
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(response.body.message, "Choose records from this person's own visits");
    }
  );
  assert.equal(saved, 0);

  await withStubs(
    [[appointmentModel, "findOne", () => chain({ ...readerVisit, cancelled: true })], [auditLogModel, "create", async () => ({})]],
    async () => {
      const response = createResponse();
      await saveRecordShare(
        { userId: "patient-1", body: { appointmentId: readerVisit._id, recordIds: [id(91)], days: 7 }, headers: {} },
        response
      );
      assert.equal(response.statusCode, 409);
    }
  );
});
