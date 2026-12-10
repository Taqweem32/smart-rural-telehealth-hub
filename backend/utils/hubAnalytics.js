// Phase 5B: hub utilization summary for a date range. Pure function over
// already-loaded data so it can be tested without a database.
//
// Counts are operational (how the hub was used); nothing here describes
// patients' health. Times are medians in whole minutes, and only computed
// from visits that have both ends recorded.

const minuteMs = 60 * 1000;

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(
    sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  );
};

const minutesBetween = (from, to) => {
  if (!from || !to) return null;
  const value = (new Date(to).getTime() - new Date(from).getTime()) / minuteMs;
  return Number.isFinite(value) && value >= 0 ? value : null;
};

const dayKey = (date, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(date)
  );

export const summarizeHubUtilization = ({ appointments, visits, resources = [], timeZone = "Asia/Karachi" }) => {
  const visitByAppointment = new Map(visits.map((visit) => [String(visit.appointmentId), visit]));
  const totals = {
    booked: appointments.length,
    cancelled: 0,
    completed: 0,
    patientNoShows: 0,
    doctorNoShows: 0,
    paidAtHub: 0,
    checkedIn: 0,
    withVitals: 0,
    readyForDoctor: 0,
    dischargedSeen: 0,
    dischargedLeftEarly: 0,
    rescheduled: 0,
  };
  const readyToDoctor = [];
  const checkInToDischarge = [];
  const byDay = new Map();
  const byDoctor = new Map();

  for (const appointment of appointments) {
    const visit = visitByAppointment.get(String(appointment._id));
    if (appointment.cancelled) totals.cancelled += 1;
    if (appointment.isCompleted) totals.completed += 1;
    if (appointment.noShow?.party === "patient") totals.patientNoShows += 1;
    if (appointment.noShow?.party === "doctor") totals.doctorNoShows += 1;
    if (appointment.payment && appointment.paymentProvider === "hub-cash") totals.paidAtHub += 1;
    if ((appointment.rescheduleCount || 0) > 0) totals.rescheduled += 1;

    const day = appointment.scheduledAt ? dayKey(appointment.scheduledAt, timeZone) : "unknown";
    const dayRow = byDay.get(day) || { day, booked: 0, checkedIn: 0, completed: 0 };
    dayRow.booked += 1;
    if (appointment.isCompleted) dayRow.completed += 1;

    const doctorKey = String(appointment.docId);
    const doctorRow = byDoctor.get(doctorKey) || {
      docId: doctorKey,
      name: appointment.docData?.name || "",
      booked: 0,
      completed: 0,
    };
    doctorRow.booked += 1;
    if (appointment.isCompleted) doctorRow.completed += 1;
    byDoctor.set(doctorKey, doctorRow);

    if (visit?.checkIn?.at) {
      totals.checkedIn += 1;
      dayRow.checkedIn += 1;
      if (visit.vitals?.length) totals.withVitals += 1;
      if (visit.readyForDoctor?.at) totals.readyForDoctor += 1;
      if (visit.discharge?.outcome === "seen-by-doctor") totals.dischargedSeen += 1;
      if (visit.discharge?.outcome === "left-before-consultation") totals.dischargedLeftEarly += 1;
      const wait = minutesBetween(visit.readyForDoctor?.at, appointment.attendance?.doctorJoinedAt);
      if (wait !== null) readyToDoctor.push(wait);
      const stay = minutesBetween(visit.checkIn.at, visit.discharge?.at);
      if (stay !== null) checkInToDischarge.push(stay);
    }
    byDay.set(day, dayRow);
  }

  const resourceStatus = { working: 0, "needs-repair": 0, "out-of-service": 0 };
  for (const resource of resources) {
    if (resource.active === false) continue;
    resourceStatus[resource.status] = (resourceStatus[resource.status] || 0) + 1;
  }

  return {
    totals,
    medians: {
      readyToDoctorJoinMinutes: median(readyToDoctor),
      checkInToDischargeMinutes: median(checkInToDischarge),
      samples: { readyToDoctorJoin: readyToDoctor.length, checkInToDischarge: checkInToDischarge.length },
    },
    byDay: [...byDay.values()].sort((first, second) => first.day.localeCompare(second.day)),
    byDoctor: [...byDoctor.values()].sort((first, second) => second.booked - first.booked),
    resourceStatus,
  };
};
