import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import {
  appointmentDurationMinutes,
  formatSlotTime,
  getAppointmentDateTime,
  getReservedEpochMinutes,
  getReservedMinutes,
  parseSlotTime,
} from "./appointmentSlots.js";
import { hasConflictingAppointment } from "./appointmentConflicts.js";
import { isObjectId } from "./inputs.js";
import { scheduleProblem } from "./doctorSchedule.js";

export const maxReschedules = 3;

const failure = (message) => ({ success: false, message });

const reservationPaths = (slotDate) => ({
  local: `slotReservations.${slotDate}`,
  booked: `slots_booked.${slotDate}`,
});

// Moves a patient's upcoming online appointment to a new time.
//
// Order of operations keeps the doctor's calendar consistent:
//   1. reserve the new minutes atomically (only minutes this appointment does
//      not already hold are checked, so a small shift is allowed);
//   2. move the appointment with a guard on its current time;
//   3. release the old minutes the new time does not reuse.
// If step 2 loses a race, the new reservation is released again.
//
// A new time needs the doctor's approval again. Payment status is kept.
//
// `by` is "patient" (own online appointments, matched by userId) or "hub"
// (Phase 5B: hub staff, appointments booked through their hub, matched by
// hubId, only before the patient is checked in — `beforeMove` lets the caller
// add that check).
const rescheduleAppointment = async ({
  appointmentId,
  userId,
  hubId,
  by = "patient",
  slotDate,
  slotTime,
  timeZone,
  beforeMove,
}) => {
  if (!isObjectId(appointmentId)) return failure("Appointment not found");
  const appointment = await appointmentModel.findById(appointmentId);
  const owned =
    by === "hub"
      ? appointment?.bookingSource === "hub" && String(appointment.hubId) === String(hubId)
      : appointment && String(appointment.userId) === String(userId);
  if (!appointment || !owned) {
    return failure("Appointment not found");
  }
  if (by !== "hub" && appointment.bookingSource === "hub") {
    return failure("Hub appointments are rescheduled by the care hub");
  }
  if (beforeMove) {
    const problem = await beforeMove(appointment);
    if (problem) return failure(problem);
  }
  if (
    appointment.cancelled ||
    appointment.isCompleted ||
    appointment.noShow?.party ||
    appointment.meetingEndedAt ||
    !appointment.scheduledAt ||
    new Date(appointment.scheduledAt).getTime() <= Date.now()
  ) {
    return failure("Only upcoming appointments can be rescheduled");
  }
  if ((appointment.rescheduleCount || 0) >= maxReschedules) {
    return failure("This appointment has already been rescheduled 3 times");
  }

  const appointmentTimeZone =
    typeof timeZone === "string" && timeZone ? timeZone : appointment.timeZone || "UTC";
  const scheduledAt = getAppointmentDateTime(slotDate, slotTime, appointmentTimeZone);
  const startMinute = parseSlotTime(slotTime);
  if (
    !scheduledAt ||
    startMinute === null ||
    startMinute + appointmentDurationMinutes > 24 * 60
  ) {
    return failure("Choose a valid appointment date and time");
  }
  if (scheduledAt <= new Date()) {
    return failure("Choose a future appointment time");
  }
  const oldScheduledAt = new Date(appointment.scheduledAt);
  if (scheduledAt.getTime() === oldScheduledAt.getTime()) {
    return failure("Choose a different time");
  }

  const docId = appointment.docId;
  const doctor = await doctorModel.findById(docId).select("-password");
  if (
    !doctor ||
    doctor.approvalStatus === "pending" ||
    doctor.approvalStatus === "rejected" ||
    !doctor.available
  ) {
    return failure("Doctor is not available for Appointment");
  }
  const outsideHours = scheduleProblem(doctor, scheduledAt);
  if (outsideHours) return failure(outsideHours.message);
  if (
    await hasConflictingAppointment({
      docId,
      scheduledAt,
      slotDate,
      startMinute,
      excludeAppointmentId: appointment._id,
    })
  ) {
    return failure("That time overlaps an existing appointment. Choose another time.");
  }

  const normalizedSlotTime = formatSlotTime(startMinute);
  const oldEpoch = getReservedEpochMinutes(oldScheduledAt);
  const newEpoch = getReservedEpochMinutes(scheduledAt);
  const newOnlyEpoch = newEpoch.filter((minute) => !oldEpoch.includes(minute));
  const oldStart = parseSlotTime(appointment.slotTime);
  const oldLocal = oldStart === null ? [] : getReservedMinutes(oldStart);
  const newLocal = getReservedMinutes(startMinute);
  const sameDate = appointment.slotDate === slotDate;
  const newPaths = reservationPaths(slotDate);
  const oldPaths = reservationPaths(appointment.slotDate);

  // 1. Reserve the new time.
  const reservation = await doctorModel.updateOne(
    {
      _id: docId,
      available: true,
      reservedMeetingMinutes: { $not: { $in: newOnlyEpoch } },
    },
    {
      $addToSet: {
        reservedMeetingMinutes: { $each: newEpoch },
        [newPaths.local]: { $each: newLocal },
        [newPaths.booked]: normalizedSlotTime,
      },
    }
  );
  if (reservation.matchedCount !== 1) {
    return failure("That time was just booked. Choose another time.");
  }

  // 2. Move the appointment, guarded on its current time and state.
  const updated = await appointmentModel.findOneAndUpdate(
    {
      _id: appointment._id,
      userId: appointment.userId,
      cancelled: false,
      isCompleted: false,
      scheduledAt: oldScheduledAt,
      $or: [
        { rescheduleCount: { $lt: maxReschedules } },
        { rescheduleCount: { $exists: false } },
      ],
    },
    {
      $set: {
        slotDate,
        slotTime: normalizedSlotTime,
        timeZone: appointmentTimeZone,
        scheduledAt,
        approvalStatus: "pending",
      },
      $unset: { approvedAt: "" },
      $inc: { rescheduleCount: 1 },
      $push: {
        rescheduleHistory: {
          fromScheduledAt: oldScheduledAt,
          toScheduledAt: scheduledAt,
          by: by === "hub" ? "hub" : "patient",
          at: new Date(),
        },
      },
    },
    { new: true }
  );

  const pull = (epochMinutes, localPath, localMinutes, bookedPath, bookedTime) => {
    const update = { $pull: { reservedMeetingMinutes: { $in: epochMinutes } } };
    if (localMinutes.length) update.$pull[localPath] = { $in: localMinutes };
    if (bookedTime) update.$pull[bookedPath] = bookedTime;
    return doctorModel.updateOne({ _id: docId }, update);
  };

  if (!updated) {
    // Undo step 1 without touching minutes the old booking still holds.
    await pull(
      newOnlyEpoch,
      newPaths.local,
      sameDate ? newLocal.filter((minute) => !oldLocal.includes(minute)) : newLocal,
      newPaths.booked,
      sameDate && normalizedSlotTime === appointment.slotTime ? null : normalizedSlotTime
    );
    return failure("This appointment changed. Refresh and try again.");
  }

  // 3. Release what the old time held and the new time does not reuse.
  await pull(
    oldEpoch.filter((minute) => !newEpoch.includes(minute)),
    oldPaths.local,
    sameDate ? oldLocal.filter((minute) => !newLocal.includes(minute)) : oldLocal,
    oldPaths.booked,
    sameDate && normalizedSlotTime === appointment.slotTime ? null : appointment.slotTime
  );

  return {
    success: true,
    message: "Appointment rescheduled. The doctor needs to approve the new time.",
    appointment: updated,
  };
};

export default rescheduleAppointment;
