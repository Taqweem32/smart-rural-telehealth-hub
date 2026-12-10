// Phase 7C: platform analytics for administrators. Pure function over
// already-loaded data so it can be tested without a database.
//
// Only counts and money totals: no patient names, ids, contact details or
// anything clinical (no diagnoses, medicines, test results or reasons).
// Money rules match the rest of the platform:
// - visit fees count only when paid with a real provider (never the test
//   provider) and not cancelled or a doctor no-show (countsAsReceived);
// - lab and pharmacy money is split into cash recorded by staff and real
//   online payments; test payments are counted, never added to money.
import { countsAsReceived, moneyAmount } from "../controllers/doctorEarningsController.js";

const formatters = new Map();
const dayKey = (date, timeZone) => {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    );
  }
  return formatters.get(timeZone).format(new Date(date));
};

const testProviders = new Set(["easypaisa-demo", "demo"]);
const isPaidVisit = (appointment) => appointment.paymentStatus === "paid" || appointment.payment === true;

// Every calendar day from `from` up to (not including) `to`, so the chart
// shows empty days too. Capped by the query's maximum range.
const dayList = (from, to, timeZone) => {
  const days = [];
  const seen = new Set();
  for (let time = new Date(from).getTime(); time < new Date(to).getTime(); time += 3600000) {
    const key = dayKey(time, timeZone);
    if (!seen.has(key)) {
      seen.add(key);
      days.push(key);
    }
  }
  return days;
};

const orderMoney = (orders, statusKeys, terminal) => {
  const totals = { orders: orders.length, paidRs: 0, paidOnlineRs: 0, testPayments: 0, byStatus: {} };
  for (const key of statusKeys) totals.byStatus[key] = 0;
  for (const order of orders) {
    if (order.status in totals.byStatus) totals.byStatus[order.status] += 1;
    if (order.payment?.status !== "paid") continue;
    if (order.payment.isTest) totals.testPayments += 1;
    else if (order.payment.method === "online") totals.paidOnlineRs += moneyAmount(order.totalRs);
    else totals.paidRs += moneyAmount(order.totalRs);
  }
  totals.open = orders.filter((order) => !terminal.includes(order.status)).length;
  return totals;
};

export const summarizePlatform = ({
  from,
  to,
  timeZone = "Asia/Karachi",
  appointments = [],
  newPatients = [],
  labOrders = [],
  pharmacyOrders = [],
  payments = [],
  labStatuses = [],
  pharmacyStatuses = [],
  refundsDue = 0,
}) => {
  const visits = {
    total: appointments.length,
    pending: 0,
    approved: 0,
    rejected: 0,
    cancelled: 0,
    completed: 0,
    patientNoShows: 0,
    doctorNoShows: 0,
    online: 0,
    hub: 0,
    video: 0,
    audio: 0,
    clinic: 0,
    instant: 0,
    followUps: 0,
    rescheduled: 0,
  };
  const fees = { receivedRs: 0, receivedVisits: 0, atHubRs: 0, onlineRs: 0, testPayments: 0 };
  const byDay = new Map(dayList(from, to, timeZone).map((day) => [day, { day, visits: 0, completed: 0, newPatients: 0 }]));
  const byDoctor = new Map();
  const bySpeciality = new Map();

  for (const appointment of appointments) {
    if (appointment.cancelled) visits.cancelled += 1;
    else if (appointment.approvalStatus === "rejected") visits.rejected += 1;
    else if (appointment.approvalStatus === "approved") visits.approved += 1;
    else visits.pending += 1;
    if (appointment.isCompleted) visits.completed += 1;
    if (appointment.noShow?.party === "patient") visits.patientNoShows += 1;
    if (appointment.noShow?.party === "doctor") visits.doctorNoShows += 1;
    visits[appointment.bookingSource === "hub" ? "hub" : "online"] += 1;
    const type = ["audio", "clinic"].includes(appointment.consultationType) ? appointment.consultationType : "video";
    visits[type] += 1;
    if (appointment.isInstant) visits.instant += 1;
    if (appointment.followUpOf) visits.followUps += 1;
    if ((appointment.rescheduleCount || 0) > 0) visits.rescheduled += 1;

    if (isPaidVisit(appointment) && testProviders.has(appointment.paymentProvider)) {
      fees.testPayments += 1;
    } else if (countsAsReceived(appointment)) {
      const amount = moneyAmount(appointment.amount);
      fees.receivedRs += amount;
      fees.receivedVisits += 1;
      if (appointment.paymentProvider === "hub-cash") fees.atHubRs += amount;
      else fees.onlineRs += amount;
    }

    const when = appointment.scheduledAt || appointment.date;
    if (when) {
      const row = byDay.get(dayKey(when, timeZone));
      if (row) {
        row.visits += 1;
        if (appointment.isCompleted) row.completed += 1;
      }
    }

    const docId = String(appointment.docId || "");
    const doctorRow = byDoctor.get(docId) || {
      docId,
      name: appointment.docData?.name || "",
      speciality: appointment.docData?.speciality || "",
      visits: 0,
      completed: 0,
      cancelled: 0,
    };
    doctorRow.visits += 1;
    if (appointment.isCompleted) doctorRow.completed += 1;
    if (appointment.cancelled) doctorRow.cancelled += 1;
    byDoctor.set(docId, doctorRow);

    const speciality = appointment.docData?.speciality || "Other";
    const specialityRow = bySpeciality.get(speciality) || { speciality, visits: 0, completed: 0 };
    specialityRow.visits += 1;
    if (appointment.isCompleted) specialityRow.completed += 1;
    bySpeciality.set(speciality, specialityRow);
  }

  for (const patient of newPatients) {
    if (!patient.createdAt) continue;
    const row = byDay.get(dayKey(patient.createdAt, timeZone));
    if (row) row.newPatients += 1;
  }

  const onlinePayments = { attempts: payments.length, paid: 0, failed: 0, pending: 0, cancelled: 0, receivedRs: 0, testPayments: 0 };
  for (const payment of payments) {
    if (payment.status in onlinePayments) onlinePayments[payment.status] += 1;
    if (payment.status !== "paid") continue;
    if (payment.isTest) onlinePayments.testPayments += 1;
    else onlinePayments.receivedRs += moneyAmount(payment.amountRs);
  }

  const lab = orderMoney(labOrders, labStatuses, ["report-ready", "cancelled"]);
  const pharmacy = orderMoney(pharmacyOrders, pharmacyStatuses, ["completed", "cancelled", "rejected"]);
  const noShows = visits.patientNoShows + visits.doctorNoShows;

  return {
    visits,
    rates: {
      // Shares of booked visits, in whole percent; null when nothing to divide.
      completedPercent: visits.total ? Math.round((visits.completed / visits.total) * 100) : null,
      cancelledPercent: visits.total ? Math.round((visits.cancelled / visits.total) * 100) : null,
      noShowPercent: visits.total ? Math.round((noShows / visits.total) * 100) : null,
    },
    patients: { newRegistrations: newPatients.length },
    money: {
      visitFees: fees,
      labPaidRs: lab.paidRs,
      labPaidOnlineRs: lab.paidOnlineRs,
      pharmacyPaidRs: pharmacy.paidRs,
      pharmacyPaidOnlineRs: pharmacy.paidOnlineRs,
      totalRs: fees.receivedRs + lab.paidRs + lab.paidOnlineRs + pharmacy.paidRs + pharmacy.paidOnlineRs,
      testPayments: fees.testPayments + lab.testPayments + pharmacy.testPayments,
      refundsDue,
    },
    onlinePayments,
    lab,
    pharmacy,
    byDay: [...byDay.values()],
    topDoctors: [...byDoctor.values()]
      .sort((first, second) => second.visits - first.visits || first.name.localeCompare(second.name))
      .slice(0, 10),
    bySpeciality: [...bySpeciality.values()].sort(
      (first, second) => second.visits - first.visits || first.speciality.localeCompare(second.speciality)
    ),
  };
};
