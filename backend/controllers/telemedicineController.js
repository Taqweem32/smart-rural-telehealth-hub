import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import userModel from "../model/userModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import { checkInWindowMs } from "../utils/hubVisitOps.js";
import createAppointment from "../utils/createAppointment.js";
import { recordAudit } from "../utils/audit.js";
import { resolvePatientProfile } from "../utils/patientProfile.js";
import { appointmentDurationMinutes } from "../utils/appointmentSlots.js";
import { noShowAllowedFrom } from "../utils/appointmentStatus.js";
import {
  doctorTimeZone,
  offeredConsultationTypes,
  onlineConsultationTypes,
  wallClock,
} from "../utils/doctorSchedule.js";
import { getRoomName } from "../socket/meetingSocket.js";

// Phase 4B: instant consultations, the doctor-side no-show and the doctor's
// view of patients waiting in a meeting room.

const minuteMs = 60 * 1000;

export const instantIsOn = (doctor, now = Date.now()) =>
  Boolean(doctor?.instantUntil) &&
  new Date(doctor.instantUntil).getTime() > now &&
  doctor.available !== false &&
  doctor.approvalStatus !== "pending" &&
  doctor.approvalStatus !== "rejected" &&
  offeredConsultationTypes(doctor).some((type) => onlineConsultationTypes.has(type));

// An instant visit starts at the next whole minute plus one, so the start is
// always in the future and the meeting room is already open (it opens 10
// minutes before the start).
export const instantStart = (now = Date.now()) =>
  new Date(Math.ceil(now / minuteMs) * minuteMs + minuteMs);

const instantState = (doctor, now = Date.now()) => ({
  active: instantIsOn(doctor, now),
  until: instantIsOn(doctor, now) ? new Date(doctor.instantUntil).toISOString() : null,
});

// GET /api/doctor/instant — the signed-in doctor's instant-visit setting.
export const getInstantAvailability = async (req, res) => {
  try {
    const doctor = await doctorModel
      .findById(req.doctorId)
      .select("instantUntil available approvalStatus consultationTypes")
      .lean();
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    res.json({ success: true, instant: instantState(doctor) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/doctor/instant { minutes } — 0 turns instant visits off.
export const setInstantAvailability = async (req, res) => {
  try {
    const { minutes } = req.body;
    const doctor = await doctorModel
      .findById(req.doctorId)
      .select("available approvalStatus consultationTypes")
      .lean();
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    if (minutes > 0) {
      if (
        doctor.available === false ||
        doctor.approvalStatus === "pending" ||
        doctor.approvalStatus === "rejected"
      ) {
        return res.status(409).json({
          success: false,
          message: "Doctor is not available for Appointment",
        });
      }
      if (!offeredConsultationTypes(doctor).some((type) => onlineConsultationTypes.has(type))) {
        return res.status(409).json({
          success: false,
          message: "Offer video or audio visits to take instant consultations",
        });
      }
    }
    const until = minutes > 0 ? new Date(Date.now() + minutes * minuteMs) : null;
    const updated = await doctorModel
      .findByIdAndUpdate(
        req.doctorId,
        until ? { $set: { instantUntil: until } } : { $unset: { instantUntil: "" } },
        { new: true }
      )
      .select("instantUntil available approvalStatus consultationTypes")
      .lean();
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "doctor.instant-availability",
      targetType: "doctor",
      targetId: req.doctorId,
      details: { minutes },
    });
    res.json({
      success: true,
      message: until ? "Instant visits are on" : "Instant visits are off",
      instant: instantState(updated),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/user/instant-consultation { docId, consultationType, dependentId }
// Books a 30-minute video or audio visit starting now with a doctor who has
// instant visits on. It uses the normal booking rules (working hours, days
// off, overlapping appointments) and is approved at once; the patient pays,
// then joins.
export const requestInstantConsultation = async (req, res) => {
  try {
    const userId = req.userId;
    const { docId, consultationType, dependentId } = req.body;
    const doctor = await doctorModel
      .findById(docId)
      .select("instantUntil available approvalStatus consultationTypes timeZone")
      .lean();
    if (!doctor || !instantIsOn(doctor)) {
      return res.status(409).json({
        success: false,
        message: "This doctor is not taking instant visits right now",
      });
    }
    const now = Date.now();
    const open = await appointmentModel.findOne({
      userId: String(userId),
      isInstant: true,
      cancelled: false,
      isCompleted: false,
      "noShow.party": { $exists: false },
      $or: [{ meetingEndedAt: { $exists: false } }, { meetingEndedAt: null }],
      scheduledAt: { $gt: new Date(now - appointmentDurationMinutes * minuteMs) },
    });
    if (open) {
      return res.status(409).json({
        success: false,
        message: "You already have an instant visit in progress",
      });
    }
    const profile = await resolvePatientProfile(userId, dependentId);
    if (profile.message) {
      return res.status(404).json({ success: false, message: profile.message });
    }
    const timeZone = doctorTimeZone(doctor);
    const local = wallClock(instantStart(now), timeZone);
    const hours = String(Math.floor(local.minute / 60)).padStart(2, "0");
    const minutes = String(local.minute % 60).padStart(2, "0");
    const result = await createAppointment({
      userId,
      loadUserData: () => userModel.findById(userId).select("-password"),
      docId,
      slotDate: `${local.day}_${local.month}_${local.year}`,
      slotTime: `${hours}:${minutes}`,
      timeZone,
      patientProfile: profile.patientProfile,
      consultationType,
      instant: true,
    });
    if (!result.success) {
      // Same reason as a normal booking (outside hours, overlap, ...), or
      // instant visits were switched off at that moment.
      return res.status(409).json(
        result.message === "That time was just booked. Choose another time."
          ? { success: false, message: "This doctor is not taking instant visits right now" }
          : result
      );
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: userId,
      action: "appointment.instant-booked",
      targetType: "appointment",
      targetId: result.appointment._id,
    });
    res.status(201).json({
      success: true,
      message: "Instant visit booked. Pay to join the doctor.",
      appointmentId: String(result.appointment._id),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// POST /api/user/report-doctor-no-show { appointmentId } — the patient says
// the doctor never joined a paid online visit. Accepted only when the
// meeting's join records show no doctor join and the visit window is over.
export const reportDoctorNoShow = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointment = await appointmentModel.findOne({
      _id: appointmentId,
      userId: String(req.userId),
    });
    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }
    const allowedFrom = noShowAllowedFrom(appointment);
    const now = new Date();
    if (
      appointment.consultationType === "clinic" ||
      appointment.cancelled ||
      appointment.isCompleted ||
      appointment.noShow?.party ||
      appointment.approvalStatus !== "approved" ||
      !appointment.payment ||
      appointment.attendance?.doctorJoinedAt ||
      !allowedFrom ||
      allowedFrom > now
    ) {
      return res.status(409).json({
        success: false,
        message:
          "You can report this only for a paid online visit whose time has passed without the doctor joining",
      });
    }
    const updated = await appointmentModel.findOneAndUpdate(
      {
        _id: appointment._id,
        userId: String(req.userId),
        consultationType: { $ne: "clinic" },
        cancelled: false,
        isCompleted: false,
        approvalStatus: "approved",
        payment: true,
        scheduledAt: appointment.scheduledAt,
        "noShow.party": { $exists: false },
        "attendance.doctorJoinedAt": { $exists: false },
      },
      { $set: { noShow: { party: "doctor", recordedAt: now, recordedBy: "patient" } } },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({
        success: false,
        message: "This appointment changed. Refresh and try again.",
      });
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "appointment.doctor-no-show",
      targetType: "appointment",
      targetId: appointment._id,
    });
    res.json({
      success: true,
      message:
        "Recorded that the doctor did not join. Refunds are not handled online yet; contact the clinic.",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// GET /api/doctor/waiting-room — the doctor's open online visits where the
// patient is in the meeting room now. Read from the live socket rooms.
export const getDoctorWaitingRoom = async (req, res) => {
  try {
    const now = Date.now();
    const appointments = await appointmentModel
      .find({
        docId: String(req.doctorId),
        approvalStatus: "approved",
        payment: true,
        cancelled: false,
        isCompleted: false,
        consultationType: { $ne: "clinic" },
        scheduledAt: {
          $gte: new Date(now - appointmentDurationMinutes * minuteMs),
          $lte: new Date(now + 10 * minuteMs),
        },
      })
      .select("_id meetingEndedAt noShow")
      .lean();
    // Phase 5A: hub patients the nurse has marked ready for the doctor. A
    // nurse may do this well before the meeting opens, so this looks at the
    // whole check-in window (utils/hubVisitOps.js), not the meeting window.
    const hubAppointments = await appointmentModel
      .find({
        docId: String(req.doctorId),
        bookingSource: "hub",
        approvalStatus: "approved",
        cancelled: false,
        isCompleted: false,
        meetingEndedAt: { $exists: false },
        scheduledAt: {
          $gte: new Date(now - checkInWindowMs),
          $lte: new Date(now + checkInWindowMs),
        },
      })
      .select("_id")
      .lean();
    const hubIds = hubAppointments.map((appointment) => String(appointment._id));
    const hubReady = hubIds.length
      ? (
          await hubVisitModel
            .find({
              appointmentId: { $in: hubIds },
              "readyForDoctor.at": { $exists: true },
              "discharge.at": { $exists: false },
            })
            .select("appointmentId readyForDoctor.at")
            .lean()
        ).map((visit) => ({
          appointmentId: String(visit.appointmentId),
          since: new Date(visit.readyForDoctor.at).toISOString(),
        }))
      : [];
    const io = req.app.get("io");
    const waiting = [];
    for (const appointment of appointments) {
      if (appointment.meetingEndedAt || appointment.noShow?.party || !io) continue;
      const sockets = await io.in(getRoomName(String(appointment._id))).fetchSockets();
      const patient = sockets.find((socket) => socket.data.participant?.role === "patient");
      const doctorHere = sockets.some((socket) => socket.data.participant?.role === "doctor");
      if (patient && !doctorHere) {
        waiting.push({
          appointmentId: String(appointment._id),
          since: patient.data.joinedAt ? new Date(patient.data.joinedAt).toISOString() : null,
        });
      }
    }
    res.json({ success: true, waiting, hubReady });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
