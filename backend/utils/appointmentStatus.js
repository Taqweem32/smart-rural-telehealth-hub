import { appointmentDurationMinutes } from "./appointmentSlots.js";

// One status name per appointment, derived from its fields (Phase 4A). The
// stored fields stay the source of truth; this is what the apps display.
//
//   cancelled            cancelled by the patient, doctor, hub or admin
//   completed            the doctor marked the visit complete
//   no_show              the doctor recorded that the patient did not attend
//   pending_approval     waiting for the doctor (start still in the future)
//   expired              the doctor never approved it before the start
//   awaiting_payment     approved, unpaid, start in the future
//   payment_deferred     approved, patient chose to pay later / at the clinic
//   confirmed            approved and paid, visit not over yet
//   awaiting_completion  the visit time or meeting is over; the doctor still
//                        has to complete it or record a no-show
export const appointmentStatuses = [
  "cancelled",
  "completed",
  "no_show",
  "pending_approval",
  "expired",
  "awaiting_payment",
  "payment_deferred",
  "confirmed",
  "awaiting_completion",
];

const durationMs = appointmentDurationMinutes * 60 * 1000;

export const getAppointmentStatus = (appointment, now = Date.now()) => {
  if (appointment.cancelled) return "cancelled";
  if (appointment.isCompleted) return "completed";
  if (appointment.noShow?.party) return "no_show";
  const start = appointment.scheduledAt
    ? new Date(appointment.scheduledAt).getTime()
    : null;
  const started = start !== null && start <= now;
  if (appointment.approvalStatus !== "approved") {
    return started ? "expired" : "pending_approval";
  }
  if (appointment.meetingEndedAt || (start !== null && now > start + durationMs)) {
    return "awaiting_completion";
  }
  if (!appointment.payment) {
    if (appointment.paymentStatus === "deferred") return "payment_deferred";
    return started ? "awaiting_completion" : "awaiting_payment";
  }
  return "confirmed";
};

// Patients may cancel unpaid appointments online. Approved ones only until
// PATIENT_CANCEL_CUTOFF_HOURS (default 2) before the start; a request the
// doctor has not approved yet can always be withdrawn. Paid appointments need
// refund handling, which is not built yet (Phase 7).
export const defaultCancelCutoffHours = 2;

export const patientCancelCutoffHours = () => {
  const raw = process.env.PATIENT_CANCEL_CUTOFF_HOURS;
  if (raw === undefined || raw === "") return defaultCancelCutoffHours;
  const hours = Number(raw);
  return Number.isFinite(hours) && hours >= 0 && hours <= 168
    ? hours
    : defaultCancelCutoffHours;
};

// Latest start time that can no longer be cancelled online, as a Date.
export const cancelCutoffMoment = (now = Date.now()) =>
  new Date(now + patientCancelCutoffHours() * 60 * 60 * 1000);

// Returns { message } when the patient may not cancel, otherwise null.
export const patientCancelProblem = (appointment, now = Date.now()) => {
  if (appointment.cancelled) {
    return { message: "Appointment not found or already cancelled" };
  }
  if (appointment.isCompleted || appointment.noShow?.party) {
    return { message: "Completed appointments cannot be cancelled" };
  }
  if (appointment.payment) {
    return {
      message:
        "Paid appointments cannot be cancelled here. Contact the clinic to discuss a refund.",
    };
  }
  if (
    appointment.approvalStatus === "approved" &&
    appointment.scheduledAt &&
    new Date(appointment.scheduledAt) <= cancelCutoffMoment(now)
  ) {
    return {
      message:
        "This appointment starts too soon to cancel online. Contact the doctor or clinic.",
    };
  }
  return null;
};

// Doctors may record a no-show once the visit time has passed: 15 minutes
// after the start for clinic visits, after the online meeting window closes
// for video and audio visits.
export const clinicNoShowGraceMinutes = 15;

export const noShowAllowedFrom = (appointment) => {
  if (!appointment.scheduledAt) return null;
  const graceMinutes =
    appointment.consultationType === "clinic"
      ? clinicNoShowGraceMinutes
      : appointmentDurationMinutes;
  return new Date(new Date(appointment.scheduledAt).getTime() + graceMinutes * 60 * 1000);
};

const plain = (document) =>
  typeof document?.toObject === "function" ? document.toObject() : document;

// Adds `status` (and the default consultation type for older appointments)
// to appointment documents sent to the apps.
export const withAppointmentStatus = (appointments, now = Date.now()) =>
  appointments.map((appointment) => {
    const item = plain(appointment);
    return {
      ...item,
      consultationType: item.consultationType || "video",
      status: getAppointmentStatus(item, now),
    };
  });
