import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import hubStaffModel from "../model/hubStaffModel.js";
import hubReviewModel from "../model/hubReviewModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import { applyHubVisitOp } from "../utils/hubVisitOps.js";
import appointmentModel from "../model/appointmentModel.js";
import createAppointment from "../utils/createAppointment.js";
import { appointmentDurationMinutes } from "../utils/appointmentSlots.js";
import { issueSessionToken, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { syncAccount } from "../utils/accounts.js";

const logoutHubStaff = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    recordAudit(req, {
      actorRole: "hub-staff",
      actorId: req.hubStaff?._id,
      action: "auth.logout",
    });
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const loginHubStaff = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Hub staff login is unavailable: JWT_SECRET is not configured",
      });
    }
    const email =
      typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const { password } = req.body;
    const staff = email ? await hubStaffModel.findOne({ email, active: true }) : null;
    if (
      !staff ||
      typeof password !== "string" ||
      !(await bcrypt.compare(password, staff.password))
    ) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "hub-staff",
        targetId: staff?._id,
      });
      return res.status(401).json({ success: false, message: "Invalid Credentials" });
    }
    const token = await issueSessionToken(req, {
      role: "hub-staff",
      subjectId: staff._id,
    });
    recordAudit(req, {
      actorRole: "hub-staff",
      actorId: staff._id,
      action: "auth.login",
      details: { hubId: String(staff.hubId) },
    });
    await syncAccount({
      role: "hub-staff",
      subjectId: staff._id,
      email: staff.email,
      status: "active",
      signedIn: true,
    });
    res.json({
      success: true,
      token,
      mustChangePassword: Boolean(staff.mustChangePassword),
      message: "Hub staff logged in successfully",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const getHubDesk = async (req, res) => {
  try {
    const appointments = await appointmentModel
      .find({ hubId: String(req.hub._id), bookingSource: "hub" })
      .sort({ scheduledAt: 1 })
      .limit(200)
      .select("-paymentReference");
    const reviews = appointments.length
      ? await hubReviewModel
          .find({ appointmentId: { $in: appointments.map(({ _id }) => _id) } })
          .select("appointmentId rating comment")
          .lean()
      : [];
    const visits = appointments.length
      ? await hubVisitModel
          .find({ appointmentId: { $in: appointments.map(({ _id }) => String(_id)) } })
          .select("-appliedOps -__v")
          .lean()
      : [];
    const reviewByAppointment = new Map(
      reviews.map((review) => [String(review.appointmentId), review])
    );
    const visitByAppointment = new Map(
      visits.map((visit) => [String(visit.appointmentId), visit])
    );
    res.json({
      success: true,
      hub: req.hub,
      staff: {
        _id: String(req.hubStaff._id),
        name: req.hubStaff.name,
        email: req.hubStaff.email,
        staffRole: req.hubStaff.staffRole || "coordinator",
      },
      serverTime: new Date().toISOString(),
      appointments: appointments.map((appointment) => ({
        ...appointment.toObject(),
        hubReview: reviewByAppointment.get(String(appointment._id)) || null,
        hubVisit: visitByAppointment.get(String(appointment._id)) || null,
      })),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const bookForPatient = async (req, res) => {
  try {
    const { name, phone, email, docId, slotDate, slotTime, timeZone } = req.body;
    if (!name?.trim() || !phone?.trim() || !docId || !slotDate || !slotTime) {
      return res.status(400).json({
        success: false,
        message: "Enter the patient's name, phone number, doctor, date, and time",
      });
    }
    if (email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid patient email or leave it blank",
      });
    }
    const userId = `hub-patient-${randomUUID()}`;
    const patientData = {
      _id: userId,
      name: name.trim(),
      email: email?.trim().toLowerCase() || "",
      phone: phone.trim(),
      image: "",
      address: { line1: "", line2: "" },
      gender: "Not Selected",
      dob: "Not Selected",
    };
    const result = await createAppointment({
      userId,
      userData: patientData,
      docId,
      slotDate,
      slotTime,
      timeZone,
      bookingSource: "hub",
      hubId: String(req.hub._id),
      patientContactPhone: phone.trim(),
    });
    if (!result.success) return res.status(400).json(result);
    return res.status(201).json({
      success: true,
      message: "Hub appointment booked. The doctor must approve it before the visit.",
      appointment: result.appointment,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const markHubCashReceived = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointment = await appointmentModel.findOneAndUpdate(
      {
        _id: appointmentId,
        hubId: String(req.hub._id),
        bookingSource: "hub",
        approvalStatus: "approved",
        cancelled: false,
        isCompleted: false,
        payment: false,
      },
      {
        payment: true,
        paymentStatus: "paid",
        paymentProvider: "hub-cash",
        paymentReference: `HUB-CASH-${randomUUID()}`,
        paymentPaidAt: new Date(),
      },
      { new: true }
    );
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Unpaid active appointment for this hub was not found",
      });
    }
    recordAudit(req, {
      actorRole: "hub-staff",
      actorId: req.hubStaff?._id,
      action: "payment.cash-recorded",
      targetType: "appointment",
      targetId: appointment._id,
      details: { amount: appointment.amount },
    });
    res.json({
      success: true,
      message: "Cash payment recorded. No online payment was processed.",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const createPatientRoomToken = async (req, res) => {
  try {
    const appointment = await appointmentModel.findOne({
      _id: req.body.appointmentId,
      hubId: String(req.hub._id),
      bookingSource: "hub",
      cancelled: false,
      isCompleted: false,
    });
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Active appointment for this hub was not found",
      });
    }
    if (appointment.approvalStatus !== "approved" || !appointment.payment) {
      return res.status(403).json({
        success: false,
        message: "The doctor must approve the appointment and hub payment must be recorded before joining",
      });
    }
    if (!appointment.scheduledAt) {
      return res.status(403).json({
        success: false,
        message: "This appointment has no scheduled meeting time",
      });
    }
    const start = new Date(appointment.scheduledAt).getTime();
    const now = Date.now();
    if (
      now < start - 10 * 60 * 1000 ||
      now > start + appointmentDurationMinutes * 60 * 1000
    ) {
      return res.status(403).json({
        success: false,
        message: "The patient room opens 10 minutes before the appointment and closes 30 minutes after it starts",
      });
    }
    const accessToken = jwt.sign(
      {
        id: String(appointment.userId),
        meetingScope: "hub-patient",
        appointmentId: String(appointment._id),
        hubId: String(req.hub._id),
      },
      process.env.JWT_SECRET,
      { expiresIn: "45m" }
    );
    recordAudit(req, {
      actorRole: "hub-staff",
      actorId: req.hubStaff?._id,
      action: "hub.patient-room-token",
      targetType: "appointment",
      targetId: appointment._id,
    });
    res.json({ success: true, accessToken });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const submitHubReview = async (req, res) => {
  try {
    const { appointmentId, rating, comment, patientConsent } = req.body;
    const parsedRating = Number(rating);
    if (
      !Number.isInteger(parsedRating) ||
      parsedRating < 1 ||
      parsedRating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Choose a rating from 1 to 5",
      });
    }
    if (patientConsent !== true) {
      return res.status(400).json({
        success: false,
        message: "Confirm that the patient agreed to share this review",
      });
    }
    if (typeof comment === "string" && comment.trim().length > 500) {
      return res.status(400).json({
        success: false,
        message: "Review comments cannot exceed 500 characters",
      });
    }
    const appointment = await appointmentModel.findOne({
      _id: appointmentId,
      hubId: String(req.hub._id),
      bookingSource: "hub",
      cancelled: { $ne: true },
      isCompleted: true,
    });
    if (!appointment) {
      return res.status(403).json({
        success: false,
        message: "Only a completed visit booked through this hub can be reviewed",
      });
    }
    const review = await hubReviewModel.create({
      hubId: req.hub._id,
      appointmentId: appointment._id,
      rating: parsedRating,
      comment: comment?.trim() || "",
    });
    res.status(201).json({
      success: true,
      message: "Verified hub review recorded",
      review,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A review has already been submitted for this appointment",
      });
    }
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Phase 5A: check-in, vitals, history, ready for the doctor and discharge.
// Online and offline-queued changes both arrive here (see utils/hubVisitOps.js).
const submitHubVisitOp = async (req, res) => {
  try {
    const result = await applyHubVisitOp({
      op: req.body,
      hub: req.hub,
      staff: req.hubStaff,
    });
    if (result.ok && !result.body.duplicate) {
      recordAudit(req, {
        actorRole: "hub-staff",
        actorId: req.hubStaff?._id,
        action: `hub-visit.${req.body.type}`,
        targetType: "appointment",
        targetId: req.body.appointmentId,
        details: { opId: req.body.opId },
      });
    }
    res.status(result.status).json(result.body);
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export {
  submitHubVisitOp,
  loginHubStaff,
  logoutHubStaff,
  getHubDesk,
  bookForPatient,
  markHubCashReceived,
  createPatientRoomToken,
  submitHubReview,
};
