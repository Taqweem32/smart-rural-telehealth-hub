import { randomUUID } from "node:crypto";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import { recordAudit } from "../utils/audit.js";
import { isObjectId } from "../utils/inputs.js";
import {
  doctorTimeZone,
  hasWeeklySchedule,
  listAvailableSlots,
  offeredConsultationTypes,
  wallClock,
} from "../utils/doctorSchedule.js";
import { noShowAllowedFrom } from "../utils/appointmentStatus.js";
import { instantIsOn } from "./telemedicineController.js";

// Phase 4A: working hours, bookable slots, no-shows and clinic payments.

const upcomingDaysOff = (doctor, now = Date.now()) => {
  const today = wallClock(now, doctorTimeZone(doctor)).isoDate;
  return (doctor.daysOff || []).filter((day) => day >= today).sort();
};

// GET /api/doctor/availability/:docId?from&days — public, like the doctor
// list. Gives free 30-minute starts from the doctor's working hours. Doctors
// without hours return scheduleSet: false; patients then choose any time.
export const getDoctorAvailability = async (req, res) => {
  try {
    const { docId } = req.params;
    const doctor = isObjectId(docId)
      ? await doctorModel
          .findById(docId)
          .select(
            "approvalStatus available timeZone weeklySchedule daysOff consultationTypes reservedMeetingMinutes instantUntil"
          )
          .lean()
      : null;
    if (
      !doctor ||
      doctor.approvalStatus === "pending" ||
      doctor.approvalStatus === "rejected"
    ) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    const { from, days } = req.validQuery || {};
    const scheduleSet = hasWeeklySchedule(doctor);
    res.json({
      success: true,
      available: doctor.available !== false,
      scheduleSet,
      timeZone: doctorTimeZone(doctor),
      consultationTypes: offeredConsultationTypes(doctor),
      daysOff: upcomingDaysOff(doctor),
      // Phase 4B: the doctor takes start-now video/audio visits.
      instant: {
        available: instantIsOn(doctor),
        until: instantIsOn(doctor) ? new Date(doctor.instantUntil).toISOString() : null,
      },
      slots:
        scheduleSet && doctor.available !== false
          ? listAvailableSlots(doctor, { from, days })
          : [],
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// GET /api/doctor/schedule — the signed-in doctor's own settings.
export const getDoctorSchedule = async (req, res) => {
  try {
    const doctor = await doctorModel
      .findById(req.doctorId)
      .select("timeZone weeklySchedule daysOff consultationTypes")
      .lean();
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    res.json({
      success: true,
      schedule: {
        timeZone: doctorTimeZone(doctor),
        weeklySchedule: doctor.weeklySchedule || [],
        daysOff: upcomingDaysOff(doctor),
        consultationTypes: offeredConsultationTypes(doctor),
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/doctor/schedule — body already validated by doctorScheduleBody.
// Changing hours never moves or cancels appointments already booked.
export const updateDoctorSchedule = async (req, res) => {
  try {
    const { timeZone, weeklySchedule, daysOff, consultationTypes } = req.body;
    const updated = await doctorModel.findByIdAndUpdate(
      req.doctorId,
      { $set: { timeZone, weeklySchedule, daysOff, consultationTypes } },
      { new: true, runValidators: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "doctor.schedule-updated",
      targetType: "doctor",
      targetId: req.doctorId,
      details: {
        periods: weeklySchedule.length,
        daysOff: daysOff.length,
        consultationTypes,
      },
    });
    res.json({ success: true, message: "Working hours saved" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/doctor/mark-no-show — the patient did not attend. Allowed once
// the visit time has passed without a consultation (see noShowAllowedFrom).
export const markPatientNoShow = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointment = isObjectId(appointmentId)
      ? await appointmentModel.findOne({ _id: appointmentId, docId: req.doctorId })
      : null;
    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }
    const allowedFrom = noShowAllowedFrom(appointment);
    const now = new Date();
    if (
      appointment.cancelled ||
      appointment.isCompleted ||
      appointment.meetingEndedAt ||
      appointment.noShow?.party ||
      appointment.approvalStatus !== "approved" ||
      !allowedFrom ||
      allowedFrom > now
    ) {
      return res.status(409).json({
        success: false,
        message:
          "A no-show can be recorded only after the visit time has passed without a consultation",
      });
    }
    // Phase 4B: the meeting's join record shows the patient was there.
    if (appointment.attendance?.patientJoinedAt) {
      return res.status(409).json({
        success: false,
        message: "The patient joined the meeting room, so a no-show cannot be recorded",
      });
    }
    const updated = await appointmentModel.findOneAndUpdate(
      {
        _id: appointment._id,
        docId: req.doctorId,
        cancelled: false,
        isCompleted: false,
        approvalStatus: "approved",
        scheduledAt: appointment.scheduledAt,
        "noShow.party": { $exists: false },
        "attendance.patientJoinedAt": { $exists: false },
        $or: [{ meetingEndedAt: { $exists: false } }, { meetingEndedAt: null }],
      },
      {
        $set: {
          noShow: { party: "patient", recordedAt: now, recordedBy: "doctor" },
        },
      },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({
        success: false,
        message: "This appointment changed. Refresh and try again.",
      });
    }
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "appointment.no-show",
      targetType: "appointment",
      targetId: appointment._id,
    });
    res.json({ success: true, message: "Recorded that the patient did not attend" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/doctor/clinic-payment — cash taken at the doctor's clinic for an
// in-person visit. No online payment is processed.
export const recordClinicPayment = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointment = isObjectId(appointmentId)
      ? await appointmentModel.findOneAndUpdate(
          {
            _id: appointmentId,
            docId: req.doctorId,
            consultationType: "clinic",
            approvalStatus: "approved",
            cancelled: false,
            isCompleted: false,
            payment: false,
            "noShow.party": { $exists: false },
          },
          {
            payment: true,
            paymentStatus: "paid",
            paymentProvider: "clinic-cash",
            paymentReference: `CLINIC-CASH-${randomUUID()}`,
            paymentPaidAt: new Date(),
          },
          { new: true }
        )
      : null;
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Unpaid approved clinic visit was not found",
      });
    }
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "payment.cash-recorded",
      targetType: "appointment",
      targetId: appointment._id,
      details: { amount: appointment.amount, channel: "clinic" },
    });
    res.json({
      success: true,
      message: "Clinic payment recorded. No online payment was processed.",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
