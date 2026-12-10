import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import userModel from "../model/userModel.js";
import doctorModel from "../model/doctorModel.js";
import labOrderModel from "../model/labOrderModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import paymentModel from "../model/paymentModel.js";
import { summarizePlatform } from "../utils/platformAnalytics.js";
import { getPlatformAnalytics, maxAnalyticsRows } from "../controllers/platformAnalyticsController.js";
import { adminAnalyticsQuery } from "../validation/schemas.js";
import { permissions, permissionsForAdminRole } from "../config/permissions.js";

const from = new Date("2026-11-01T00:00:00+05:00");
const to = new Date("2026-11-04T00:00:00+05:00");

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

// find().select().limit().lean() chain that records the filter and fields.
const chain = (rows, calls, name) => (filter) => {
  const call = { filter };
  calls[name] = call;
  const query = {
    select(fields) {
      call.select = fields;
      return query;
    },
    limit(value) {
      call.limit = value;
      return query;
    },
    lean: async () => rows,
  };
  return query;
};

const appointment = (overrides = {}) => ({
  docId: "doc-1",
  docData: { name: "Dr. A", speciality: "General physician" },
  bookingSource: "online",
  consultationType: "video",
  scheduledAt: new Date("2026-11-02T10:00:00+05:00"),
  cancelled: false,
  approvalStatus: "approved",
  isCompleted: false,
  amount: 1000,
  ...overrides,
});

test("summarizePlatform counts visits, rates and per-day rows including empty days", () => {
  const result = summarizePlatform({
    from,
    to,
    appointments: [
      appointment({ isCompleted: true, payment: true, paymentStatus: "paid", paymentProvider: "hub-cash", bookingSource: "hub", consultationType: "clinic" }),
      appointment({ isCompleted: true, payment: true, paymentStatus: "paid", paymentProvider: "jazzcash" }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "demo", consultationType: "audio" }),
      appointment({ cancelled: true, approvalStatus: "pending", docId: "doc-2", docData: { name: "Dr. B", speciality: "Dermatologist" } }),
      appointment({ approvalStatus: "pending", isInstant: true, followUpOf: "x", rescheduleCount: 1 }),
      appointment({ noShow: { party: "patient" }, scheduledAt: new Date("2026-11-03T09:00:00+05:00") }),
      appointment({ noShow: { party: "doctor" }, payment: true, paymentStatus: "paid", paymentProvider: "jazzcash" }),
    ],
    newPatients: [{ createdAt: new Date("2026-11-01T12:00:00+05:00") }, { createdAt: new Date("2026-11-03T12:00:00+05:00") }],
  });

  assert.equal(result.visits.total, 7);
  assert.equal(result.visits.cancelled, 1);
  assert.equal(result.visits.pending, 1);
  assert.equal(result.visits.approved, 5);
  assert.equal(result.visits.completed, 2);
  assert.equal(result.visits.patientNoShows, 1);
  assert.equal(result.visits.doctorNoShows, 1);
  assert.equal(result.visits.hub, 1);
  assert.equal(result.visits.online, 6);
  assert.equal(result.visits.clinic, 1);
  assert.equal(result.visits.audio, 1);
  assert.equal(result.visits.video, 5);
  assert.equal(result.visits.instant, 1);
  assert.equal(result.visits.followUps, 1);
  assert.equal(result.visits.rescheduled, 1);
  assert.deepEqual(result.rates, { completedPercent: 29, cancelledPercent: 14, noShowPercent: 29 });
  assert.equal(result.patients.newRegistrations, 2);

  assert.deepEqual(
    result.byDay.map((row) => [row.day, row.visits, row.completed, row.newPatients]),
    [
      ["2026-11-01", 0, 0, 1],
      ["2026-11-02", 6, 2, 0],
      ["2026-11-03", 1, 0, 1],
    ]
  );
  assert.equal(result.topDoctors[0].docId, "doc-1");
  assert.equal(result.topDoctors[0].visits, 6);
  assert.deepEqual(result.bySpeciality.map((row) => row.speciality), ["General physician", "Dermatologist"]);
});

test("summarizePlatform never counts test payments or doctor no-shows as money", () => {
  const result = summarizePlatform({
    from,
    to,
    appointments: [
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "hub-cash" }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "jazzcash", amount: 1500 }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "demo", amount: 9999 }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "easypaisa-demo", amount: 9999 }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "jazzcash", noShow: { party: "doctor" } }),
      appointment({ payment: true, paymentStatus: "paid", paymentProvider: "jazzcash", cancelled: true }),
    ],
    labOrders: [
      { status: "report-ready", totalRs: 800, payment: { status: "paid", method: "cash" } },
      { status: "booked", totalRs: 500, payment: { status: "paid", method: "online" } },
      { status: "booked", totalRs: 700, payment: { status: "paid", method: "online", isTest: true } },
      { status: "cancelled", totalRs: 300, payment: { status: "unpaid" } },
    ],
    pharmacyOrders: [
      { status: "completed", totalRs: 250, payment: { status: "paid", method: "cash" } },
      { status: "confirmed", totalRs: 400, payment: { status: "paid", method: "online", isTest: true } },
      { status: "rejected", totalRs: 100 },
    ],
    payments: [
      { status: "paid", isTest: false, amountRs: 1500 },
      { status: "paid", isTest: true, amountRs: 400 },
      { status: "failed", amountRs: 400 },
      { status: "pending", amountRs: 100 },
    ],
    labStatuses: ["booked", "sample-collected", "processing", "report-ready", "cancelled"],
    pharmacyStatuses: ["pending-verification", "confirmed", "completed", "cancelled", "rejected"],
    refundsDue: 3,
  });

  assert.deepEqual(result.money.visitFees, {
    receivedRs: 2500,
    receivedVisits: 2,
    atHubRs: 1000,
    onlineRs: 1500,
    testPayments: 2,
  });
  assert.equal(result.money.labPaidRs, 800);
  assert.equal(result.money.labPaidOnlineRs, 500);
  assert.equal(result.money.pharmacyPaidRs, 250);
  assert.equal(result.money.pharmacyPaidOnlineRs, 0);
  assert.equal(result.money.totalRs, 2500 + 800 + 500 + 250);
  assert.equal(result.money.testPayments, 4);
  assert.equal(result.money.refundsDue, 3);
  assert.deepEqual(result.onlinePayments, {
    attempts: 4,
    paid: 2,
    failed: 1,
    pending: 1,
    cancelled: 0,
    receivedRs: 1500,
    testPayments: 1,
  });
  assert.equal(result.lab.byStatus.booked, 2);
  assert.equal(result.lab.open, 2);
  assert.equal(result.pharmacy.byStatus.rejected, 1);
  assert.equal(result.pharmacy.open, 1);
});

test("summarizePlatform returns no patient identities", () => {
  const result = summarizePlatform({
    from,
    to,
    appointments: [
      appointment({ userId: "patient-1", userData: { name: "Patient Name", phone: "0300" }, patientProfile: { name: "Child" } }),
    ],
  });
  const text = JSON.stringify(result);
  for (const secret of ["patient-1", "Patient Name", "0300", "Child"]) {
    assert.equal(text.includes(secret), false, secret);
  }
});

test("adminAnalyticsQuery defaults to 30 days and refuses ranges over a year", () => {
  const defaults = adminAnalyticsQuery.parse({});
  assert.equal(defaults.timeZone, "Asia/Karachi");
  assert.equal(Math.round((defaults.to - defaults.from) / 86400000), 30);

  const year = adminAnalyticsQuery.parse({ from: "2025-12-01", to: "2026-11-30" });
  assert.equal(year.from.toISOString(), "2025-11-30T19:00:00.000Z");
  assert.equal(year.to.toISOString(), "2026-11-30T19:00:00.000Z");

  assert.equal(adminAnalyticsQuery.safeParse({ from: "2024-01-01", to: "2026-01-01" }).success, false);
  assert.equal(adminAnalyticsQuery.safeParse({ from: "2026-11-10", to: "2026-11-01" }).success, false);
  assert.equal(adminAnalyticsQuery.safeParse({ from: "2026-02-30" }).success, false);
  assert.equal(adminAnalyticsQuery.safeParse({ timeZone: "Not/AZone" }).success, false);
});

test("analytics:read is granted to every admin role, including viewers", () => {
  for (const role of ["super_admin", "admin", "viewer"]) {
    assert.ok(permissionsForAdminRole(role).includes(permissions.analyticsRead), role);
  }
});

test("getPlatformAnalytics loads only summary fields within the range and flags truncation", async () => {
  const calls = {};
  const counts = [];
  const countStub = (name) => async (filter) => {
    counts.push([name, filter]);
    return name === "payment" ? 2 : name === "user" ? 40 : filter.approvalStatus ? 1 : 6;
  };
  const fullAppointments = Array.from({ length: maxAnalyticsRows }, () => appointment());
  await withStubs(
    [
      [appointmentModel, "find", chain(fullAppointments, calls, "appointments")],
      [userModel, "find", chain([{ createdAt: new Date("2026-11-02T08:00:00+05:00") }], calls, "users")],
      [labOrderModel, "find", chain([], calls, "lab")],
      [pharmacyOrderModel, "find", chain([], calls, "pharmacy")],
      [paymentModel, "find", chain([], calls, "payments")],
      [paymentModel, "countDocuments", countStub("payment")],
      [userModel, "countDocuments", countStub("user")],
      [doctorModel, "countDocuments", countStub("doctor")],
    ],
    async () => {
      const res = createResponse();
      await getPlatformAnalytics({ validQuery: { from, to, timeZone: "Asia/Karachi" } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      const { analytics } = res.body;
      assert.equal(analytics.truncated, true);
      assert.deepEqual(analytics.platform, { patients: 40, doctors: 6, doctorsAwaitingReview: 1 });
      assert.equal(analytics.money.refundsDue, 2);
      assert.equal(analytics.patients.newRegistrations, 1);
    }
  );

  assert.deepEqual(calls.appointments.filter.$or[0], { scheduledAt: { $gte: from, $lt: to } });
  assert.deepEqual(calls.appointments.filter.$or[1], {
    scheduledAt: { $exists: false },
    date: { $gte: from.getTime(), $lt: to.getTime() },
  });
  for (const name of ["users", "lab", "pharmacy", "payments"]) {
    assert.deepEqual(calls[name].filter, { createdAt: { $gte: from, $lt: to } }, name);
  }
  for (const call of Object.values(calls)) {
    assert.equal(call.limit, maxAnalyticsRows);
    assert.doesNotMatch(call.select, /userId|userData|patientProfile|patientContactPhone|items|tests|reports/);
  }
  assert.deepEqual(counts.find(([name]) => name === "payment")[1], { "refund.status": "due" });
});

test("getPlatformAnalytics answers 500 with a safe message when loading fails", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    await withStubs(
      [
        [appointmentModel, "find", () => {
          throw new Error("database down");
        }],
      ],
      async () => {
        const res = createResponse();
        await getPlatformAnalytics({ validQuery: { from, to, timeZone: "Asia/Karachi" } }, res);
        assert.equal(res.statusCode, 500);
        assert.deepEqual(res.body, { success: false, message: "An unexpected server error occurred" });
      }
    );
  } finally {
    console.error = originalError;
  }
});
