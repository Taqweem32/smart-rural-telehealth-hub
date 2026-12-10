import appointmentModel from "../model/appointmentModel.js";
import {
  appointmentDurationMinutes,
  parseSlotTime,
  slotsOverlap,
} from "./appointmentSlots.js";

const durationMs = appointmentDurationMinutes * 60 * 1000;

// Returns true when the doctor already has a live appointment overlapping
// `scheduledAt`. Conflicts are judged on absolute time, not on the local
// calendar date: two patients in different time zones choosing the same
// wall-clock time on the same date are booking different moments. Legacy
// appointments saved without `scheduledAt` fall back to wall-clock times.
export const hasConflictingAppointment = async ({
  docId,
  scheduledAt,
  slotDate,
  startMinute,
  excludeAppointmentId,
}) => {
  const scheduledStart = scheduledAt.getTime();
  const existingAppointments = await appointmentModel.find({
    docId,
    cancelled: { $ne: true },
    ...(excludeAppointmentId ? { _id: { $ne: excludeAppointmentId } } : {}),
    $or: [
      {
        scheduledAt: {
          $gt: new Date(scheduledStart - durationMs),
          $lt: new Date(scheduledStart + durationMs),
        },
      },
      { scheduledAt: { $exists: false }, slotDate },
    ],
  });
  return existingAppointments.some((appointment) => {
    if (appointment.scheduledAt) {
      return (
        Math.abs(new Date(appointment.scheduledAt).getTime() - scheduledStart) <
        durationMs
      );
    }
    const bookedStart = parseSlotTime(appointment.slotTime);
    return bookedStart !== null && slotsOverlap(startMinute, bookedStart);
  });
};
