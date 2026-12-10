import test from "node:test";
import assert from "node:assert/strict";
import appointmentModel from "../model/appointmentModel.js";
import {
  getDoctorEarnings,
  summarizeEarnings,
} from "../controllers/doctorEarningsController.js";
import { doctorEarningsQuery } from "../validation/schemas.js";
import { doctorDashboard } from "../controllers/doctorController.js";

const range = {
  from: new Date("2026-01-01T00:00:00Z"),
  to: new Date("2026-04-01T00:00:00Z"),
  timeZone: "UTC",
};

test("earnings count only real payments; demo payments and unpaid visits are kept apart", () => {
  const summary = summarizeEarnings(
    [
      // Paid at the hub in January.
      { amount: 1500, paymentStatus: "paid", payment: true, paymentProvider: "hub-cash",
        paymentPaidAt: new Date("2026-01-10T09:00:00Z"), isCompleted: true },
      // Legacy paid appointment: no provider, no paidAt -> uses visit time.
      { amount: 1000, payment: true, scheduledAt: new Date("2026-02-03T09:00:00Z") },
      // Demo payment: no money moved.
      { amount: 2000, paymentStatus: "paid", payment: true, paymentProvider: "easypaisa-demo",
        paymentPaidAt: new Date("2026-02-05T09:00:00Z") },
      // Completed but still unpaid.
      { amount: 800, paymentStatus: "deferred", isCompleted: true,
        scheduledAt: new Date("2026-03-01T09:00:00Z") },
      // Cancelled and outside the range: ignored.
      { amount: 999, cancelled: true, paymentStatus: "paid", paymentPaidAt: new Date("2026-01-11T00:00:00Z") },
      { amount: 999, paymentStatus: "paid", paymentPaidAt: new Date("2025-12-31T23:59:00Z") },
      // Bad amount never adds NaN.
      { amount: "abc", paymentStatus: "paid", paymentPaidAt: new Date("2026-03-02T00:00:00Z") },
    ],
    range
  );
  assert.deepEqual(summary.totals, {
    received: 2500,
    receivedVisits: 3,
    outstanding: 800,
    outstandingVisits: 1,
    demoPaymentsExcluded: 1,
    doctorNoShowsExcluded: 0,
  });
  assert.deepEqual(summary.byMonth, [
    { month: "2026-01", received: 1500, visits: 1 },
    { month: "2026-02", received: 1000, visits: 1 },
    { month: "2026-03", received: 0, visits: 1 },
  ]);
  assert.deepEqual(summary.byPaymentMethod, [
    { method: "hub-cash", received: 1500 },
    { method: "unrecorded", received: 1000 },
  ]);
});

test("months follow the doctor's time zone", () => {
  // 31 Jan 20:00 UTC is already 1 Feb in Karachi (UTC+5).
  const summary = summarizeEarnings(
    [{ amount: 500, paymentStatus: "paid", paymentPaidAt: new Date("2026-01-31T20:00:00Z") }],
    { ...range, timeZone: "Asia/Karachi" }
  );
  assert.deepEqual(summary.byMonth, [{ month: "2026-02", received: 500, visits: 1 }]);
});

test("earnings query: days in the doctor's time zone, inclusive end, bounded range", () => {
  const parsed = doctorEarningsQuery.parse({
    from: "2026-01-01",
    to: "2026-01-31",
    timeZone: "Asia/Karachi",
  });
  assert.equal(parsed.from.toISOString(), "2025-12-31T19:00:00.000Z");
  assert.equal(parsed.to.toISOString(), "2026-01-31T19:00:00.000Z");

  const defaults = doctorEarningsQuery.parse({});
  assert.equal(defaults.timeZone, "Asia/Karachi");
  const days = (defaults.to - defaults.from) / (24 * 60 * 60 * 1000);
  assert.equal(Math.round(days), 365);

  for (const bad of [
    { from: "2026-02-30" },
    { from: "01/01/2026" },
    { from: "2026-03-01", to: "2026-01-01" },
    { from: "2020-01-01", to: "2026-01-01" },
    { timeZone: "Mars/Olympus" },
    { from: { $gt: "" } },
  ]) {
    const result = doctorEarningsQuery.safeParse(bad);
    assert.equal(result.success, false, JSON.stringify(bad));
  }
});

test("dashboard earnings count received fees only", async () => {
  const originalFind = appointmentModel.find;
  appointmentModel.find = async () => [
    { amount: 1500, payment: true, paymentStatus: "paid", paymentProvider: "hub-cash", userId: "u1" },
    { amount: 2000, payment: true, paymentStatus: "paid", paymentProvider: "easypaisa-demo", userId: "u2" },
    // Completed but unpaid: no longer counted as earned.
    { amount: 800, isCompleted: true, paymentStatus: "deferred", userId: "u1" },
  ];
  let body;
  try {
    await doctorDashboard({ body: { docId: "doctor-1" } }, { json: (value) => (body = value) });
  } finally {
    appointmentModel.find = originalFind;
  }
  assert.equal(body.success, true);
  assert.equal(body.dashData.earnings, 1500);
  assert.equal(body.dashData.appointments, 3);
  assert.equal(body.dashData.patients, 2);
});

test("a doctor only ever sees their own appointments", async () => {
  let filter;
  const originalFind = appointmentModel.find;
  appointmentModel.find = (query) => {
    filter = query;
    const chain = { select: () => chain, lean: async () => [] };
    return chain;
  };
  let body;
  try {
    await getDoctorEarnings(
      {
        doctorId: "doctor-1",
        // A docId in the body or query is ignored.
        body: { docId: "doctor-2" },
        query: { docId: "doctor-2" },
        validQuery: range,
      },
      { json: (value) => (body = value), status: () => ({ json: (value) => (body = value) }) }
    );
  } finally {
    appointmentModel.find = originalFind;
  }
  assert.equal(filter.docId, "doctor-1");
  assert.deepEqual(filter.cancelled, { $ne: true });
  assert.equal(body.success, true);
  assert.equal(body.earnings.totals.received, 0);
});
