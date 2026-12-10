import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import {
  appointmentDurationMinutes,
  formatSlotTime,
  getAppointmentDateTime,
  getReservedEpochMinutes,
  getReservedMinutes,
  parseSlotTime,
  releaseAppointmentSlot,
} from "./appointmentSlots.js";
import { hasConflictingAppointment } from "./appointmentConflicts.js";
import { consultationTypeProblem, scheduleProblem } from "./doctorSchedule.js";
import { isObjectId } from "./inputs.js";
import { notifyDoctorAboutAppointment } from "./notifications.js";

// A follow-up must point at an earlier completed visit of the same patient
// with the same doctor.
const followUpProblem = async ({ followUpOf, userId, docId }) => {
  const original = isObjectId(followUpOf)
    ? await appointmentModel
        .findOne({ _id: followUpOf, userId: String(userId), docId: String(docId) })
        .select("isCompleted cancelled")
    : null;
  if (!original || !original.isCompleted || original.cancelled) {
    return { message: "A follow-up must be for a completed visit with the same doctor" };
  }
  return null;
};

const createAppointment = async ({
  userId,
  userData,
  loadUserData,
  docId,
  slotDate,
  slotTime,
  timeZone,
  bookingSource = "online",
  hubId,
  patientContactPhone,
  patientProfile,
  consultationType: requestedType,
  followUpOf,
  instant = false,
}) => {
  // Hub visits are always video calls from the hub.
  const consultationType =
    bookingSource === "hub" ? "video" : requestedType || "video";
  const appointmentTimeZone = timeZone || "UTC";
  const scheduledAt = getAppointmentDateTime(
    slotDate,
    slotTime,
    appointmentTimeZone
  );
  const startMinute = parseSlotTime(slotTime);
  if (
    !docId ||
    !scheduledAt ||
    startMinute === null ||
    startMinute + appointmentDurationMinutes > 24 * 60
  ) {
    return {
      success: false,
      message: "Choose a valid appointment date and time",
    };
  }
  if (scheduledAt <= new Date()) {
    return { success: false, message: "Choose a future appointment time" };
  }

  const normalizedSlotTime = formatSlotTime(startMinute);
  const reservedMinutes = getReservedMinutes(startMinute);
  const reservedEpochMinutes = getReservedEpochMinutes(scheduledAt);
  const docData = await doctorModel.findById(docId).select("-password");
  if (!docData) return { success: false, message: "Doctor not found" };
  if (
    docData.approvalStatus === "pending" ||
    docData.approvalStatus === "rejected" ||
    !docData.available
  ) {
    return {
      success: false,
      message: "Doctor is not available for Appointment",
    };
  }
  const notOffered = consultationTypeProblem(docData, consultationType);
  if (notOffered) return { success: false, message: notOffered.message };
  const outsideHours = scheduleProblem(docData, scheduledAt);
  if (outsideHours) return { success: false, message: outsideHours.message };
  const hasFollowUp =
    followUpOf !== undefined && followUpOf !== null && followUpOf !== "";
  if (hasFollowUp && bookingSource !== "hub") {
    const problem = await followUpProblem({ followUpOf, userId, docId });
    if (problem) return { success: false, message: problem.message };
  }

  if (
    await hasConflictingAppointment({ docId, scheduledAt, slotDate, startMinute })
  ) {
    return {
      success: false,
      message: "That time overlaps an existing appointment. Choose another time.",
    };
  }

  const patientData = loadUserData ? await loadUserData() : userData;
  if (!patientData) return { success: false, message: "Patient not found" };
  const doctorSnapshot = docData.toObject();
  delete doctorSnapshot.slots_booked;
  delete doctorSnapshot.slotReservations;
  delete doctorSnapshot.reservedMeetingMinutes;
  delete doctorSnapshot.weeklySchedule;
  delete doctorSnapshot.daysOff;
  delete doctorSnapshot.instantUntil;
  const appointmentData = {
    userId,
    docId,
    slotDate,
    slotTime: normalizedSlotTime,
    timeZone: appointmentTimeZone,
    scheduledAt,
    userData: patientData,
    docData: doctorSnapshot,
    amount: docData.fee,
    date: Date.now(),
    bookingSource,
    consultationType,
    ...(hasFollowUp && bookingSource !== "hub" ? { followUpOf: String(followUpOf) } : {}),
    // Instant visits (Phase 4B): the doctor opted in to start-now visits, so
    // the booking is approved at once; payment is still required to join.
    ...(instant
      ? { isInstant: true, approvalStatus: "approved", approvedAt: new Date() }
      : {}),
    ...(hubId ? { hubId: String(hubId) } : {}),
    ...(patientContactPhone ? { patientContactPhone } : {}),
    ...(patientProfile ? { patientProfile } : {}),
  };
  const reservationPath = `slotReservations.${slotDate}`;
  const bookedSlotsPath = `slots_booked.${slotDate}`;
  const reservation = await doctorModel.updateOne(
    {
      _id: docId,
      available: true,
      reservedMeetingMinutes: { $not: { $in: reservedEpochMinutes } },
      // An instant booking also needs instant visits to be still on.
      ...(instant ? { instantUntil: { $gt: new Date() } } : {}),
    },
    {
      $addToSet: {
        reservedMeetingMinutes: { $each: reservedEpochMinutes },
        [reservationPath]: { $each: reservedMinutes },
        [bookedSlotsPath]: normalizedSlotTime,
      },
    }
  );
  if (reservation.matchedCount !== 1) {
    return {
      success: false,
      message: "That time was just booked. Choose another time.",
    };
  }

  // Housekeeping: drop reservation minutes more than a day in the past so the
  // doctor document does not grow forever. Failure here never affects booking.
  const pastCutoffMinute = Math.floor(Date.now() / 60000) - 24 * 60;
  Promise.resolve()
    .then(() =>
      doctorModel.updateOne(
        { _id: docId },
        { $pull: { reservedMeetingMinutes: { $lt: pastCutoffMinute } } }
      )
    )
    .catch((error) =>
      console.error("Reservation clean-up failed:", error.message)
    );

  try {
    const appointment = await appointmentModel.create(appointmentData);
    notifyDoctorAboutAppointment(appointment, "appointment-requested");
    return {
      success: true,
      message: "Appointment booked",
      appointment,
    };
  } catch (error) {
    await releaseAppointmentSlot(doctorModel, {
      docId,
      slotDate,
      slotTime: normalizedSlotTime,
      scheduledAt,
    });
    throw error;
  }
};

export default createAppointment;
