import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import labOrderModel from "../model/labOrderModel.js";
import labTestModel from "../model/labTestModel.js";
import labStaffModel from "../model/labStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import userModel from "../model/userModel.js";
import {
  bookLabOrder,
  cancelMyLabOrder,
  getLabReportLinkForDoctor,
  getMyLabReportLink,
  listLabOrdersForDoctor,
} from "../controllers/patientLabController.js";
import {
  publishLabReport,
  updateLabOrderStatus,
  uploadLabReport,
} from "../controllers/labController.js";
import { createLabStaff } from "../controllers/labAdminController.js";
import authLabStaff, { requireLabRole } from "../middleware/authLabStaff.js";
import { documentStorage } from "../utils/documentStorage.js";
import {
  collectionDayAllowed,
  orderForDoctor,
  orderForLab,
  orderForPatient,
  summarizeLabOrders,
} from "../utils/labOrders.js";
import { labBookingBody, labOrderStatusBody, labTestBody } from "../validation/schemas.js";
import { up, down } from "../migrations/20261129000000-laboratory.js";

const ids = {
  lab: "65f2000000000000000000a1",
  otherLab: "65f2000000000000000000a2",
  testA: "65f2000000000000000000b1",
  testB: "65f2000000000000000000b2",
  user: "65f2000000000000000000c1",
  otherUser: "65f2000000000000000000c2",
  appointment: "65f2000000000000000000d1",
  doctor: "65f2000000000000000000e1",
  order: "65f2000000000000000000f1",
  staff: "65f2000000000000000000f9",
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
  skip: () => chain(value),
  limit: () => chain(value),
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});

const withStorageEnv = async (configured, run) => {
  const keys = ["CLOUDINARY_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_SECRET_KEY"];
  const saved = keys.map((key) => process.env[key]);
  keys.forEach((key) => {
    if (configured) process.env[key] = "test-value";
    else delete process.env[key];
  });
  try {
    await run();
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
};

const karachiDay = (offsetDays) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000)
  );

const lab = { _id: ids.lab, name: "Sample Lab", labSettings: { homeCollection: false, homeCollectionFeeRs: 300 } };
const catalog = [
  { _id: ids.testA, name: "Complete blood count", code: "CBC", sampleType: "blood", priceRs: 800, homeCollection: true },
  { _id: ids.testB, name: "Urine routine", code: "", sampleType: "urine", priceRs: 400, homeCollection: false },
];
const labStaff = (labRole = "technician") => ({ _id: ids.staff, name: "Sample Technician", labRole, providerId: ids.lab });
const pdfBytes = Buffer.from("%PDF-1.4\n% lab report\n");

const bookingStubs = (overrides = []) => [
  [userModel, "findById", () => chain({ name: "Sample Patient", phone: "03001234567" })],
  [serviceProviderModel, "findOne", (query) => chain(query._id === ids.lab && query.type === "lab" ? lab : null)],
  [labTestModel, "find", (query) =>
    chain(query.providerId === ids.lab ? catalog.filter((item) => query._id.$in.includes(item._id)) : [])],
  ...overrides,
];

// ---- Booking ------------------------------------------------------------------

test("booking validates tests, collection and home-collection rules", () => {
  const base = {
    providerId: ids.lab,
    testIds: [ids.testA],
    collectionMethod: "lab-visit",
    collectionDate: "2026-12-01",
    collectionWindow: "08:00-10:00",
  };
  assert.equal(labBookingBody.safeParse(base).success, true);
  assert.equal(labBookingBody.safeParse({ ...base, testIds: [] }).success, false);
  assert.equal(labBookingBody.safeParse({ ...base, testIds: [ids.testA, ids.testA] }).success, false);
  assert.equal(labBookingBody.safeParse({ ...base, collectionWindow: "02:00-04:00" }).success, false);
  const home = labBookingBody.safeParse({ ...base, collectionMethod: "home" });
  assert.equal(home.success, false);
  assert.equal(home.error.issues[0].message, "Enter the address and phone number for home collection");
  const share = labBookingBody.safeParse({ ...base, shareWithDoctor: true });
  assert.equal(share.error.issues[0].message, "Choose the doctor's referral to share the report with");

  assert.equal(collectionDayAllowed(karachiDay(0)), true);
  assert.equal(collectionDayAllowed(karachiDay(30)), true);
  assert.equal(collectionDayAllowed(karachiDay(-1)), false);
  assert.equal(collectionDayAllowed(karachiDay(32)), false);
  assert.equal(labTestBody.safeParse({ name: "CBC", priceRs: -1, turnaroundHours: 24 }).success, false);
});

test("patients book only this lab's active tests; prices are copied at booking", async () => {
  let created;
  await withStubs(
    bookingStubs([
      [labOrderModel, "create", async (data) => {
        created = data;
        return { _id: ids.order, createdAt: new Date(), ...data };
      }],
    ]),
    async () => {
      const request = (body) => ({ userId: ids.user, body: labBookingBody.parse(body), headers: {} });
      const base = {
        providerId: ids.lab,
        testIds: [ids.testA, ids.testB],
        collectionMethod: "lab-visit",
        collectionDate: karachiDay(2),
        collectionWindow: "10:00-12:00",
      };

      const wrongLab = createResponse();
      await bookLabOrder(request({ ...base, providerId: ids.otherLab }), wrongLab);
      assert.equal(wrongLab.statusCode, 404);

      const unknownTest = createResponse();
      await bookLabOrder(request({ ...base, testIds: [ids.testA, ids.order] }), unknownTest);
      assert.equal(unknownTest.body.message, "Choose tests from this laboratory");

      const tooLate = createResponse();
      await bookLabOrder(request({ ...base, collectionDate: karachiDay(40) }), tooLate);
      assert.equal(tooLate.body.message, "Choose a collection day within the next 30 days");

      const home = createResponse();
      await bookLabOrder(
        request({ ...base, testIds: [ids.testA], collectionMethod: "home", address: { line1: "House 1", city: "Lahore", phone: "0300" } }),
        home
      );
      assert.equal(home.body.message, "Home collection is not offered for these tests at this laboratory");
      assert.equal(created, undefined);

      const ok = createResponse();
      await bookLabOrder(request(base), ok);
      assert.equal(ok.statusCode, 201);
      assert.equal(created.userId, ids.user);
      assert.equal(created.testsTotalRs, 1200);
      assert.equal(created.totalRs, 1200);
      assert.equal(created.status, "booked");
      assert.equal(created.shareWithDoctor, false);
      assert.equal(created.patient.name, "Sample Patient");
      assert.equal(created.patient.phone, "03001234567");
      assert.deepEqual(created.tests.map((item) => item.name), ["Complete blood count", "Urine routine"]);
    }
  );
});

test("a doctor's referral must be the patient's own; sharing needs the referral", async () => {
  let created;
  const appointment = { _id: ids.appointment, docId: ids.doctor, docData: { name: "Dr. Sample" }, patientProfile: { kind: "self" } };
  await withStubs(
    bookingStubs([
      [appointmentModel, "findOne", (query) => chain(query.userId === ids.user ? appointment : null)],
      [clinicalRecordModel, "findOne", () => chain({ labTests: [{ name: "CBC" }] })],
      [labOrderModel, "create", async (data) => {
        created = data;
        return { _id: ids.order, createdAt: new Date(), ...data };
      }],
    ]),
    async () => {
      const body = labBookingBody.parse({
        providerId: ids.lab,
        testIds: [ids.testA],
        collectionMethod: "lab-visit",
        collectionDate: karachiDay(1),
        collectionWindow: "08:00-10:00",
        referralAppointmentId: ids.appointment,
        shareWithDoctor: true,
      });
      const stranger = createResponse();
      await bookLabOrder({ userId: ids.otherUser, body, headers: {} }, stranger);
      assert.equal(stranger.body.message, "Lab referral not found");
      assert.equal(created, undefined);

      const ok = createResponse();
      await bookLabOrder({ userId: ids.user, body, headers: {} }, ok);
      assert.equal(ok.statusCode, 201);
      assert.equal(created.referral.doctorId, ids.doctor);
      assert.deepEqual(created.referral.requestedTests, ["CBC"]);
      assert.equal(created.shareWithDoctor, true);
    }
  );
});

test("patients cancel only before the sample is collected", async () => {
  let filter;
  await withStubs(
    [[labOrderModel, "findOneAndUpdate", async (query) => {
      filter = query;
      return null;
    }]],
    async () => {
      const response = createResponse();
      await cancelMyLabOrder({ userId: ids.user, body: { orderId: ids.order }, headers: {} }, response);
      assert.equal(response.statusCode, 409);
      // Phase 7B: online-paid bookings are cancelled by the lab (refund).
      assert.deepEqual(filter, {
        _id: ids.order,
        userId: ids.user,
        status: "booked",
        "payment.method": { $ne: "online" },
      });
    }
  );
});

// ---- Lab workflow --------------------------------------------------------------

test("lab status changes are guarded by the current status and the lab", async () => {
  let filter;
  let update;
  await withStubs(
    [[labOrderModel, "findOneAndUpdate", async (query, change) => {
      filter = query;
      update = change;
      return null;
    }]],
    async () => {
      const response = createResponse();
      await updateLabOrderStatus(
        { body: { orderId: ids.order, status: "sample-collected", reason: "" }, lab: { _id: ids.lab }, labStaff: labStaff(), headers: {} },
        response
      );
      assert.equal(response.statusCode, 409);
      assert.equal(filter.providerId, ids.lab);
      assert.deepEqual(filter.status, { $in: ["booked"] });
      assert.equal(update.$set["collection.collectedBy"].name, "Sample Technician");
    }
  );
  assert.equal(labOrderStatusBody.safeParse({ orderId: ids.order, status: "cancelled" }).success, false);
  assert.equal(labOrderStatusBody.safeParse({ orderId: ids.order, status: "report-ready" }).success, false);
});

test("report upload: storage required, real file only, sample first, version guarded", async () => {
  const request = (overrides = {}) => ({
    params: { orderId: ids.order },
    body: { note: "" },
    file: { buffer: pdfBytes, size: pdfBytes.length },
    lab: { _id: ids.lab },
    labStaff: labStaff(),
    headers: {},
    ...overrides,
  });
  await withStorageEnv(false, async () => {
    const response = createResponse();
    await uploadLabReport(request(), response);
    assert.equal(response.statusCode, 503);
  });

  let status = "booked";
  let stored = 0;
  let update;
  let filter;
  await withStorageEnv(true, () =>
    withStubs(
      [
        [labOrderModel, "findOne", () => chain({ status, reports: [] })],
        [documentStorage, "store", async () => {
          stored += 1;
          return { public_id: "lab-reports/x/file", resource_type: "raw", format: "pdf" };
        }],
        [labOrderModel, "findOneAndUpdate", async (query, change) => {
          filter = query;
          update = change;
          return { _id: ids.order, status: "processing", reports: change.$push.reports ? [change.$push.reports] : [], createdAt: new Date() };
        }],
      ],
      async () => {
        const fake = createResponse();
        const html = Buffer.from("<html></html>");
        await uploadLabReport(request({ file: { buffer: html, size: html.length } }), fake);
        assert.equal(fake.statusCode, 400);

        const early = createResponse();
        await uploadLabReport(request(), early);
        assert.equal(early.body.message, "Collect the sample before uploading a report");
        assert.equal(stored, 0);

        status = "sample-collected";
        const ok = createResponse();
        await uploadLabReport(request(), ok);
        assert.equal(ok.statusCode, 201);
        assert.equal(stored, 1);
        assert.deepEqual(filter.reports, { $size: 0 });
        assert.equal(update.$set.status, "processing");
        assert.equal(update.$push.reports.version, 1);
        assert.equal(update.$push.reports.publishedAt, undefined);
        assert.equal(JSON.stringify(ok.body).includes("lab-reports/x/file"), false);
      }
    )
  );
});

test("only pathologists publish, and only a new unpublished version", async () => {
  const guard = requireLabRole("pathologist");
  const blocked = createResponse();
  let passed = false;
  guard({ labStaff: labStaff("technician") }, blocked, () => (passed = true));
  assert.equal(passed, false);
  assert.equal(blocked.statusCode, 403);
  guard({ labStaff: labStaff("pathologist") }, createResponse(), () => (passed = true));
  assert.equal(passed, true);

  let reports = [{ version: 1, publishedAt: new Date() }];
  let update;
  await withStubs(
    [
      [labOrderModel, "findOne", () => chain({ status: "report-ready", reports })],
      [labOrderModel, "findOneAndUpdate", async (query, change) => {
        update = { query, change };
        return { _id: ids.order, status: "report-ready", reports, createdAt: new Date() };
      }],
    ],
    async () => {
      const request = { body: { orderId: ids.order }, lab: { _id: ids.lab }, labStaff: labStaff("pathologist"), headers: {} };
      const nothing = createResponse();
      await publishLabReport(request, nothing);
      assert.equal(nothing.body.message, "There is no new report to publish");

      reports = [{ version: 1, publishedAt: new Date() }, { version: 2 }];
      const ok = createResponse();
      await publishLabReport(request, ok);
      assert.equal(ok.body.success, true);
      assert.ok(update.change.$set["reports.1.publishedAt"] instanceof Date);
      assert.deepEqual(update.query["reports.1.publishedAt"], { $exists: false });
      assert.equal(update.change.$set.status, "report-ready");
    }
  );
});

// ---- Who sees reports -------------------------------------------------------------

test("patients see only published reports; nobody gets storage ids", () => {
  const order = {
    _id: ids.order,
    providerId: ids.lab,
    status: "processing",
    tests: [{ testId: ids.testA, name: "CBC", priceRs: 800 }],
    collection: { method: "lab-visit", date: "2026-12-01", window: "08:00-10:00" },
    reports: [{ version: 1, storage: { publicId: "secret-id" }, contentType: "application/pdf", sizeBytes: 10, uploadedAt: new Date() }],
    createdAt: new Date(),
  };
  assert.equal(orderForPatient(order).report, null);
  assert.equal(orderForDoctor(order).report, null);
  assert.equal(orderForLab(order).reports.length, 1);
  const published = { ...order, status: "report-ready", reports: [{ ...order.reports[0], publishedAt: new Date() }] };
  assert.equal(orderForPatient(published).report.version, 1);
  assert.equal(orderForPatient(published).newReport, true);
  assert.equal(orderForPatient({ ...published, reportSeenAt: new Date(Date.now() + 1000) }).newReport, false);
  for (const view of [orderForPatient(published), orderForLab(published), orderForDoctor(published)]) {
    assert.equal(JSON.stringify(view).includes("secret-id"), false);
  }
});

test("doctors see reports only for their own referral and only when shared", async () => {
  let listFilter;
  let linkFilter;
  await withStorageEnv(true, () =>
    withStubs(
      [
        [appointmentModel, "findOne", (query) => chain(query.docId === ids.doctor ? { _id: ids.appointment } : null)],
        [labOrderModel, "find", (query) => {
          listFilter = query;
          return chain([]);
        }],
        [labOrderModel, "findOne", (query) => {
          linkFilter = query;
          return chain(null);
        }],
      ],
      async () => {
        const otherDoctor = createResponse();
        await listLabOrdersForDoctor({ params: { appointmentId: ids.appointment }, doctorId: "someone-else" }, otherDoctor);
        assert.equal(otherDoctor.statusCode, 404);

        const list = createResponse();
        await listLabOrdersForDoctor({ params: { appointmentId: ids.appointment }, doctorId: ids.doctor }, list);
        assert.equal(list.body.success, true);
        assert.equal(listFilter.shareWithDoctor, true);
        assert.equal(listFilter["referral.doctorId"], ids.doctor);

        const link = createResponse();
        await getLabReportLinkForDoctor({ body: { orderId: ids.order }, doctorId: ids.doctor, headers: {} }, link);
        assert.equal(link.statusCode, 404);
        assert.equal(linkFilter.shareWithDoctor, true);
      }
    )
  );
});

test("patient report links are short-lived and limited to their own orders", async () => {
  let expiry;
  await withStorageEnv(true, () =>
    withStubs(
      [
        [labOrderModel, "findOne", (query) =>
          chain(query.userId === ids.user ? { reports: [{ version: 1, storage: { publicId: "p" }, publishedAt: new Date() }, { version: 2, storage: { publicId: "draft" } }] } : null)],
        [labOrderModel, "updateOne", async () => ({})],
        [documentStorage, "signedUrl", (storage, expiresAt) => {
          expiry = expiresAt;
          return `https://signed.example/${storage.publicId}`;
        }],
      ],
      async () => {
        const other = createResponse();
        await getMyLabReportLink({ userId: ids.otherUser, body: { orderId: ids.order }, headers: {} }, other);
        assert.equal(other.statusCode, 404);

        const mine = createResponse();
        await getMyLabReportLink({ userId: ids.user, body: { orderId: ids.order }, headers: {} }, mine);
        // The unpublished version 2 is never handed to the patient.
        assert.equal(mine.body.url, "https://signed.example/p");
        const minutes = (expiry.getTime() - Date.now()) / 60000;
        assert.ok(minutes > 14 && minutes <= 15);
      }
    )
  );
});

// ---- Accounts ---------------------------------------------------------------------

test("lab staff tokens: other roles are refused; admins attach staff to labs only", async () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret";
  try {
    const response = createResponse();
    let passed = false;
    await authLabStaff(
      { headers: { ltoken: jwt.sign({ id: ids.staff, role: "hub-staff" }, "test-secret") } },
      response,
      () => (passed = true)
    );
    assert.equal(passed, false);
    assert.equal(response.statusCode, 401);
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }

  let created = false;
  await withStubs(
    [
      [serviceProviderModel, "exists", async (query) => query.type === "lab" && query._id === ids.lab],
      [labStaffModel, "create", async () => {
        created = true;
        return {};
      }],
    ],
    async () => {
      const response = createResponse();
      await createLabStaff(
        { body: { providerId: ids.otherLab, name: "X", email: "x@example.com", password: "long-enough-1", labRole: "manager" }, admin: { id: "a1" }, headers: {} },
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(response.body.message, "Choose an active laboratory");
      assert.equal(created, false);
    }
  );
});

// ---- Dashboard and migration -------------------------------------------------------

test("lab dashboard counts orders, money and turnaround without patient details", () => {
  const at = (hours) => new Date(Date.UTC(2026, 10, 20, 4 + hours));
  const summary = summarizeLabOrders([
    {
      status: "report-ready",
      createdAt: at(0),
      totalRs: 1200,
      payment: { status: "paid" },
      collection: { method: "home", collectedAt: at(2) },
      referral: { appointmentId: ids.appointment },
      tests: [{ name: "CBC" }],
      reports: [{ version: 1, publishedAt: at(10) }],
    },
    { status: "processing", createdAt: at(1), totalRs: 400, collection: { method: "lab-visit" }, tests: [{ name: "CBC" }], reports: [{ version: 1 }] },
    { status: "cancelled", createdAt: at(1), totalRs: 400, collection: { method: "lab-visit" }, tests: [{ name: "Urine" }], reports: [] },
  ]);
  assert.equal(summary.totals.orders, 3);
  assert.equal(summary.totals.reportReady, 1);
  assert.equal(summary.totals.cancelled, 1);
  assert.equal(summary.totals.homeCollection, 1);
  assert.equal(summary.totals.fromDoctorReferral, 1);
  assert.equal(summary.totals.paidRs, 1200);
  assert.equal(summary.totals.awaitingVerification, 1);
  assert.equal(summary.medians.bookingToReportHours, 10);
  assert.equal(summary.medians.collectionToReportHours, 8);
  assert.deepEqual(summary.topTests, [{ name: "CBC", count: 2 }]);
});

test("laboratory migration adds and removes only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, options.name, Boolean(options.unique)]),
      dropIndex: async (indexName) => dropped.push([name, indexName]),
    }),
  };
  await up(db);
  await down(db);
  assert.equal(created.length, 7);
  assert.deepEqual(
    created.filter(([, , unique]) => unique).map(([name, index]) => `${name}.${index}`),
    ["labstaffs.email_1", "labtests.providerId_1_nameKey_1"]
  );
  assert.deepEqual(dropped, created.map(([name, index]) => [name, index]));
});
