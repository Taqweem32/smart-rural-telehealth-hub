import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import doctorModel from "../model/doctorModel.js";
import hubModel from "../model/hubModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import hubResourceModel from "../model/hubResourceModel.js";
import hubDocumentModel from "../model/hubDocumentModel.js";
import {
  getDocumentLinkForDoctor,
  getDocumentLinkForStaff,
  getUtilizationForAdmin,
  listDocumentsForDoctor,
  removeDocumentForStaff,
  reportResourceStatus,
  rescheduleHubAppointment,
  saveResource,
  uploadDocumentForStaff,
} from "../controllers/hubOperationsController.js";
import { summarizeHubUtilization } from "../utils/hubAnalytics.js";
import { detectDocumentType, documentStorage } from "../utils/documentStorage.js";
import {
  adminHubAnalyticsQuery,
  hubAnalyticsQuery,
  hubDocumentFields,
  hubResourceBody,
  hubRescheduleBody,
} from "../validation/schemas.js";
import { up, down } from "../migrations/20261128000000-hub-operations.js";

const ids = {
  appointment: "65f100000000000000000001",
  hub: "65f1000000000000000000aa",
  otherHub: "65f1000000000000000000ab",
  staff: "65f1000000000000000000bb",
  doctor: "65f1000000000000000000dd",
  document: "65f1000000000000000000ee",
  resource: "65f1000000000000000000ff",
};
const hub = { _id: ids.hub };
const staff = { _id: ids.staff, name: "Sample Nurse", staffRole: "nurse" };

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

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  try {
    await run();
  } finally {
    for (const [target, key, value] of originals) target[key] = value;
  }
};

const chain = (value) => ({
  select: () => chain(value),
  sort: () => chain(value),
  limit: () => chain(value),
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});

const withCloudinaryEnv = async (run) => {
  const keys = ["CLOUDINARY_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_SECRET_KEY"];
  const saved = keys.map((key) => process.env[key]);
  keys.forEach((key) => (process.env[key] = "test-value"));
  try {
    await run();
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
};

const pdfBytes = Buffer.from("%PDF-1.4\n% test document\n");

// ---- Rescheduling ---------------------------------------------------------

test("hub staff reschedule only their hub's appointments, and not after check-in", async () => {
  const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const appointment = {
    _id: ids.appointment,
    userId: "hub-patient-1",
    docId: ids.doctor,
    bookingSource: "hub",
    hubId: ids.hub,
    cancelled: false,
    isCompleted: false,
    scheduledAt: future,
    slotDate: "1_1_2030",
    slotTime: "10:00",
    timeZone: "Asia/Karachi",
  };
  let checkedIn = false;
  let moved;
  await withStubs(
    [
      [appointmentModel, "findById", async () => appointment],
      [appointmentModel, "find", async () => []],
      [appointmentModel, "findOneAndUpdate", async (filter, update) => {
        moved = { filter, update };
        return { ...appointment, ...update.$set };
      }],
      [hubVisitModel, "exists", async () => checkedIn],
      [doctorModel, "findById", () => ({ select: async () => ({ _id: ids.doctor, approvalStatus: "approved", available: true }) })],
      [doctorModel, "updateOne", async () => ({ matchedCount: 1 })],
    ],
    async () => {
      const newDay = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
      const body = {
        appointmentId: ids.appointment,
        slotDate: `${newDay.getUTCDate()}_${newDay.getUTCMonth() + 1}_${newDay.getUTCFullYear()}`,
        slotTime: "11:00",
        timeZone: "UTC",
      };
      const other = createResponse();
      await rescheduleHubAppointment({ body, hub: { _id: ids.otherHub }, hubStaff: staff, headers: {} }, other);
      assert.equal(other.statusCode, 409);
      assert.equal(other.body.message, "Appointment not found");

      checkedIn = true;
      const blocked = createResponse();
      await rescheduleHubAppointment({ body, hub, hubStaff: staff, headers: {} }, blocked);
      assert.equal(blocked.body.message, "The patient is already checked in, so this visit cannot be moved");
      assert.equal(moved, undefined);

      checkedIn = false;
      const ok = createResponse();
      await rescheduleHubAppointment({ body, hub, hubStaff: staff, headers: {} }, ok);
      assert.equal(ok.body.success, true);
      assert.equal(moved.update.$set.approvalStatus, "pending");
      assert.equal(moved.update.$push.rescheduleHistory.by, "hub");
      assert.equal(new Date(moved.filter.scheduledAt).getTime(), future.getTime());
    }
  );
  assert.equal(hubRescheduleBody.safeParse({ appointmentId: ids.appointment, slotDate: "2030-01-01", slotTime: "10:00" }).success, false);
});

// ---- Equipment ------------------------------------------------------------

test("hub staff update equipment status only for their own hub", async () => {
  let filter;
  let update;
  await withStubs(
    [[hubResourceModel, "findOneAndUpdate", async (query, change) => {
      filter = query;
      update = change;
      return query.hubId === ids.hub ? { _id: ids.resource } : null;
    }]],
    async () => {
      const response = createResponse();
      await reportResourceStatus(
        { body: { resourceId: ids.resource, status: "needs-repair", note: "Cuff leaks" }, hub, hubStaff: staff, headers: {} },
        response
      );
      assert.equal(response.body.message, "Equipment status updated");
      assert.deepEqual(filter, { _id: ids.resource, hubId: ids.hub, active: true });
      assert.equal(update.updatedBy.role, "hub-staff");
      assert.ok(update.lastCheckedAt instanceof Date);

      const other = createResponse();
      await reportResourceStatus(
        { body: { resourceId: ids.resource, status: "working", note: "" }, hub: { _id: ids.otherHub }, hubStaff: staff, headers: {} },
        other
      );
      assert.equal(other.statusCode, 404);
    }
  );
});

test("admins add equipment to an existing hub; inputs are validated", async () => {
  let created;
  await withStubs(
    [
      [hubModel, "exists", async (query) => query._id === ids.hub],
      [hubResourceModel, "create", async (data) => {
        created = data;
        return { _id: ids.resource, ...data };
      }],
    ],
    async () => {
      const body = hubResourceBody.parse({ hubId: ids.hub, name: " BP monitor ", category: "measurement-device", quantity: "2" });
      assert.equal(body.name, "BP monitor");
      assert.equal(body.quantity, 2);
      assert.equal(body.status, "working");
      const response = createResponse();
      await saveResource({ body, admin: { id: "admin-1", name: "Admin" }, headers: {} }, response);
      assert.equal(response.statusCode, 201);
      assert.equal(created.hubId, ids.hub);
      assert.equal(created.updatedBy.role, "admin");

      const missing = createResponse();
      await saveResource({ body: { ...body, hubId: ids.otherHub }, admin: { id: "admin-1" }, headers: {} }, missing);
      assert.equal(missing.statusCode, 400);
    }
  );
  assert.equal(hubResourceBody.safeParse({ hubId: ids.hub, name: "X", category: "weapon" }).success, false);
  assert.equal(hubResourceBody.safeParse({ hubId: ids.hub, name: "X", category: "room", quantity: -1 }).success, false);
});

// ---- Documents --------------------------------------------------------------

test("document types are detected by content, not by name", () => {
  assert.equal(detectDocumentType(pdfBytes).contentType, "application/pdf");
  assert.equal(detectDocumentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])).contentType, "image/png");
  assert.equal(detectDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).contentType, "image/jpeg");
  assert.equal(detectDocumentType(Buffer.from("<html><script>")), null);
  assert.equal(detectDocumentType(Buffer.from("MZ executable")), null);
  assert.equal(detectDocumentType("not a buffer"), null);
  assert.equal(hubDocumentFields.safeParse({ kind: "lab-report", patientConsent: "false" }).success, false);
  assert.equal(hubDocumentFields.safeParse({ kind: "diagnosis", patientConsent: "true" }).success, false);
});

test("uploads are off without storage credentials", async () => {
  const keys = ["CLOUDINARY_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_SECRET_KEY"];
  const saved = keys.map((key) => process.env[key]);
  keys.forEach((key) => delete process.env[key]);
  try {
    const response = createResponse();
    await uploadDocumentForStaff(
      { params: { appointmentId: ids.appointment }, body: {}, file: { buffer: pdfBytes, size: pdfBytes.length }, hub, hubStaff: staff },
      response
    );
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.message, "Document uploads are not configured on this server");
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] !== undefined) process.env[key] = saved[index];
    });
  }
});

test("hub document upload needs consent, a real PDF/JPG/PNG and this hub's appointment", async () => {
  let stored;
  let created;
  await withCloudinaryEnv(() =>
    withStubs(
      [
        [documentStorage, "store", async (buffer, options) => {
          stored = options;
          return { public_id: "hub-documents/x/file", resource_type: "raw", format: "pdf" };
        }],
        [appointmentModel, "findOne", (query) => chain(query.hubId === ids.hub ? { _id: ids.appointment, cancelled: false } : null)],
        [hubDocumentModel, "create", async (data) => {
          created = data;
          return { _id: ids.document, createdAt: new Date(), ...data };
        }],
      ],
      async () => {
        const request = (overrides = {}) => ({
          params: { appointmentId: ids.appointment },
          body: { kind: "lab-report", title: "CBC from last month", patientConsent: "true" },
          file: { buffer: pdfBytes, size: pdfBytes.length },
          hub,
          hubStaff: staff,
          headers: {},
          ...overrides,
        });
        const noConsent = createResponse();
        await uploadDocumentForStaff(request({ body: { kind: "lab-report", patientConsent: "false" } }), noConsent);
        assert.equal(noConsent.body.message, "Confirm that the patient agreed to share this document");

        const fake = createResponse();
        const html = Buffer.from("<html>not a pdf</html>");
        await uploadDocumentForStaff(request({ file: { buffer: html, size: html.length } }), fake);
        assert.equal(fake.statusCode, 400);
        assert.equal(stored, undefined);

        const otherHub = createResponse();
        await uploadDocumentForStaff(request({ hub: { _id: ids.otherHub } }), otherHub);
        assert.equal(otherHub.statusCode, 404);
        assert.equal(stored, undefined);

        const ok = createResponse();
        await uploadDocumentForStaff(request(), ok);
        assert.equal(ok.statusCode, 201);
        assert.equal(stored.type.resourceType, "raw");
        assert.equal(stored.folder, `hub-documents/${ids.appointment}`);
        assert.equal(created.patientConsent, true);
        assert.equal(created.contentType, "application/pdf");
        // The response never carries the storage id or a link.
        assert.equal(JSON.stringify(ok.body).includes("hub-documents/x/file"), false);
      }
    )
  );
});

test("document links are short-lived and limited to the hub or the appointment's doctor", async () => {
  const document = {
    _id: ids.document,
    hubId: ids.hub,
    appointmentId: ids.appointment,
    storage: { publicId: "p", resourceType: "raw", format: "pdf" },
  };
  let expiry;
  await withCloudinaryEnv(() =>
    withStubs(
      [
        [documentStorage, "signedUrl", (storage, expiresAt) => {
          expiry = expiresAt;
          return "https://signed.example/doc";
        }],
        [hubDocumentModel, "findOne", (query) =>
          chain(!query.hubId || query.hubId === ids.hub ? document : null)],
        [appointmentModel, "findOne", (query) => chain(query.docId === ids.doctor ? { _id: ids.appointment } : null)],
        [hubDocumentModel, "find", () => chain([{ ...document, kind: "lab-report", title: "", contentType: "application/pdf", sizeBytes: 10 }])],
      ],
      async () => {
        const staffLink = createResponse();
        await getDocumentLinkForStaff({ body: { documentId: ids.document }, hub, hubStaff: staff, headers: {} }, staffLink);
        assert.equal(staffLink.body.url, "https://signed.example/doc");
        const minutes = (expiry.getTime() - Date.now()) / 60000;
        assert.ok(minutes > 14 && minutes <= 15);

        const otherHub = createResponse();
        await getDocumentLinkForStaff({ body: { documentId: ids.document }, hub: { _id: ids.otherHub }, hubStaff: staff, headers: {} }, otherHub);
        assert.equal(otherHub.statusCode, 404);

        const doctorLink = createResponse();
        await getDocumentLinkForDoctor({ body: { documentId: ids.document }, doctorId: ids.doctor, headers: {} }, doctorLink);
        assert.equal(doctorLink.body.success, true);
        const otherDoctor = createResponse();
        await getDocumentLinkForDoctor({ body: { documentId: ids.document }, doctorId: "someone-else", headers: {} }, otherDoctor);
        assert.equal(otherDoctor.statusCode, 404);

        const list = createResponse();
        await listDocumentsForDoctor({ params: { appointmentId: ids.appointment }, doctorId: ids.doctor }, list);
        assert.equal(list.body.documents.length, 1);
        assert.equal(list.body.documents[0].storage, undefined);
      }
    )
  );
});

test("removing a document hides it and keeps the file", async () => {
  let update;
  await withStubs(
    [[hubDocumentModel, "findOneAndUpdate", async (query, change) => {
      update = { query, change };
      return { _id: ids.document, appointmentId: ids.appointment };
    }]],
    async () => {
      const response = createResponse();
      await removeDocumentForStaff({ body: { documentId: ids.document }, hub, hubStaff: staff, headers: {} }, response);
      assert.equal(response.body.message, "Document removed from this visit");
      assert.deepEqual(update.query.removedAt, { $exists: false });
      assert.equal(update.query.hubId, ids.hub);
      assert.ok(update.change.removedAt instanceof Date);
    }
  );
});

// ---- Utilization ------------------------------------------------------------

test("hub utilization counts visits and medians without health details", () => {
  const at = (minutes) => new Date(Date.UTC(2026, 10, 20, 5, minutes));
  const summary = summarizeHubUtilization({
    timeZone: "Asia/Karachi",
    appointments: [
      { _id: "a1", docId: "d1", docData: { name: "Dr. A" }, scheduledAt: at(0), isCompleted: true, payment: true, paymentProvider: "hub-cash", attendance: { doctorJoinedAt: at(20) } },
      { _id: "a2", docId: "d1", docData: { name: "Dr. A" }, scheduledAt: at(30), cancelled: true },
      { _id: "a3", docId: "d2", docData: { name: "Dr. B" }, scheduledAt: at(60), noShow: { party: "patient" }, rescheduleCount: 1 },
    ],
    visits: [
      {
        appointmentId: "a1",
        checkIn: { at: at(0) },
        vitals: [{ heartRate: 80 }],
        readyForDoctor: { at: at(10) },
        discharge: { at: at(50), outcome: "seen-by-doctor" },
      },
    ],
    resources: [{ status: "working" }, { status: "needs-repair" }, { status: "working", active: false }],
  });
  assert.equal(summary.totals.booked, 3);
  assert.equal(summary.totals.cancelled, 1);
  assert.equal(summary.totals.completed, 1);
  assert.equal(summary.totals.patientNoShows, 1);
  assert.equal(summary.totals.checkedIn, 1);
  assert.equal(summary.totals.withVitals, 1);
  assert.equal(summary.totals.dischargedSeen, 1);
  assert.equal(summary.totals.paidAtHub, 1);
  assert.equal(summary.totals.rescheduled, 1);
  assert.equal(summary.medians.readyToDoctorJoinMinutes, 10);
  assert.equal(summary.medians.checkInToDischargeMinutes, 50);
  assert.deepEqual(summary.byDay, [{ day: "2026-11-20", booked: 3, checkedIn: 1, completed: 1 }]);
  assert.equal(summary.byDoctor[0].docId, "d1");
  assert.deepEqual(summary.resourceStatus, { working: 1, "needs-repair": 1, "out-of-service": 0 });
  assert.equal(JSON.stringify(summary).includes("heartRate"), false);
});

test("utilization ranges are validated and admin reads need an existing hub", async () => {
  const parsed = hubAnalyticsQuery.parse({ from: "2026-11-01", to: "2026-11-30" });
  assert.ok(parsed.from < parsed.to);
  assert.equal(hubAnalyticsQuery.safeParse({ from: "2026-01-01", to: "2026-12-31" }).success, false);
  assert.equal(hubAnalyticsQuery.safeParse({ from: "2026-11-30", to: "2026-11-01" }).success, false);
  assert.equal(adminHubAnalyticsQuery.safeParse({}).success, false);

  await withStubs([[hubModel, "exists", async () => false]], async () => {
    const response = createResponse();
    await getUtilizationForAdmin({ validQuery: { hubId: ids.hub, ...parsed } }, response);
    assert.equal(response.statusCode, 404);
  });
});

test("hub operations migration adds and removes only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, options.name]),
      dropIndex: async (indexName) => dropped.push([name, indexName]),
    }),
  };
  await up(db);
  await down(db);
  assert.deepEqual(created, [
    ["hubresources", "hubId_1_active_1"],
    ["hubdocuments", "appointmentId_1_createdAt_1"],
  ]);
  assert.deepEqual(dropped, created);
});
