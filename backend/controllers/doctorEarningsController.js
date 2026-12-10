import appointmentModel from "../model/appointmentModel.js";

// Doctor earnings (Phase 3B). Read-only summary of consultation fees for the
// signed-in doctor. These are gross fees as recorded on appointments: the
// platform has no commission, payout or refund ledger yet (Phase 7), and the
// figures are not an accounting statement.
//
// - received:    paid appointments, by the date the payment was recorded
// - outstanding: completed visits that are still unpaid
// - demo payments (PAYMENT_MODE=demo, no money moved) are counted separately
//   and never added to received.

// "demo" is the Phase 7B test provider (utils/payments/providers.js).
const demoProviders = new Set(["easypaisa-demo", "demo"]);
const dayMs = 24 * 60 * 60 * 1000;

const monthKey = (date, timeZone) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}`;
};

const isPaid = (appointment) =>
  appointment.paymentStatus === "paid" || appointment.payment === true;

export const moneyAmount = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

// A fee the doctor has actually been paid (no demo payments, no cancellations).
export const countsAsReceived = (appointment) =>
  !appointment.cancelled &&
  isPaid(appointment) &&
  !demoProviders.has(appointment.paymentProvider) &&
  appointment.noShow?.party !== "doctor";

// Pure summary so it can be tested without a database.
export const summarizeEarnings = (appointments, { from, to, timeZone }) => {
  const months = new Map();
  const providers = new Map();
  const totals = {
    received: 0,
    receivedVisits: 0,
    outstanding: 0,
    outstandingVisits: 0,
    demoPaymentsExcluded: 0,
    doctorNoShowsExcluded: 0,
  };
  const inRange = (date) => date instanceof Date && date >= from && date < to;
  const bucket = (key) => {
    if (!months.has(key)) months.set(key, { month: key, received: 0, visits: 0 });
    return months.get(key);
  };

  for (const appointment of appointments) {
    if (appointment.cancelled) continue;
    const amount = moneyAmount(appointment.amount);
    const visitDate = appointment.scheduledAt ? new Date(appointment.scheduledAt) : null;

    if (isPaid(appointment)) {
      // Older paid appointments have no paymentPaidAt; use the visit time.
      const paidAt = appointment.paymentPaidAt
        ? new Date(appointment.paymentPaidAt)
        : visitDate;
      if (!inRange(paidAt)) continue;
      if (demoProviders.has(appointment.paymentProvider)) {
        totals.demoPaymentsExcluded += 1;
        continue;
      }
      // Phase 4B: the doctor never joined; the fee is owed back to the patient.
      if (appointment.noShow?.party === "doctor") {
        totals.doctorNoShowsExcluded += 1;
        continue;
      }
      totals.received += amount;
      totals.receivedVisits += 1;
      const month = bucket(monthKey(paidAt, timeZone));
      month.received += amount;
      month.visits += 1;
      const provider = appointment.paymentProvider || "unrecorded";
      providers.set(provider, (providers.get(provider) || 0) + amount);
    } else if (appointment.isCompleted && inRange(visitDate)) {
      totals.outstanding += amount;
      totals.outstandingVisits += 1;
    }
  }

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    timeZone,
    totals,
    byMonth: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    byPaymentMethod: [...providers]
      .map(([method, received]) => ({ method, received }))
      .sort((a, b) => b.received - a.received),
  };
};

// GET /api/doctor/earnings?from=YYYY-MM-DD&to=YYYY-MM-DD&timeZone=Asia/Karachi
// Query validated by validation/schemas.js (doctorEarningsQuery).
export const getDoctorEarnings = async (req, res) => {
  try {
    const { from, to, timeZone } = req.validQuery;
    const appointments = await appointmentModel
      .find({
        docId: req.doctorId,
        cancelled: { $ne: true },
        $or: [
          { paymentPaidAt: { $gte: from, $lt: to } },
          { scheduledAt: { $gte: from, $lt: to } },
        ],
      })
      .select("amount cancelled payment paymentStatus paymentProvider paymentPaidAt scheduledAt isCompleted noShow")
      .lean();
    res.json({
      success: true,
      earnings: summarizeEarnings(appointments, { from, to, timeZone }),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export const earningsRange = { maxDays: 731, defaultDays: 365, dayMs };
