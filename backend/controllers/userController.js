import validator from "validator";
import bcrypt from "bcrypt";
import userModel from "../model/userModel.js";
import { v2 as cloudinary } from "cloudinary";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import {
  releaseAppointmentSlot,
} from "../utils/appointmentSlots.js";
import createAppointment from "../utils/createAppointment.js";
import rescheduleAppointment from "../utils/rescheduleAppointment.js";
import doctorReviewModel from "../model/doctorReviewModel.js";
import { issueSessionToken, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { isObjectId } from "../utils/inputs.js";
import { syncAccount } from "../utils/accounts.js";
import { resolvePatientProfile } from "../utils/patientProfile.js";
import { notifyDoctorAboutAppointment } from "../utils/notifications.js";
import {
  cancelCutoffMoment,
  patientCancelCutoffHours,
  patientCancelProblem,
  withAppointmentStatus,
} from "../utils/appointmentStatus.js";

// API to sign out: revokes the current session on the server.
const logoutUser = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    recordAudit(req, { actorRole: "patient", actorId: req.userId, action: "auth.logout" });
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// API to register user
const registerUser = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Account registration is unavailable: JWT_SECRET is not configured",
      });
    }
    const { name, email, password } = req.body;
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";

    // Validaing that any fields are not empty
    if (!normalizedName || typeof password !== "string" || !normalizedEmail) {
      return res.json({ success: false, message: "Missing Details" });
    }

    // Vlaidating Email Format
    if (!validator.isEmail(normalizedEmail)) {
      return res.json({
        success: false,
        message: "Please enter a valid email",
      });
    }

    // Validating Password
    if (password.length < 8) {
      return res.json({
        success: false,
        message: "Password should be at least 8 characters long",
      });
    }
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.json({ success: false, message: "Password is too long" });
    }

    // Check if user already exists
    const userExists = await userModel.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.json({ success: false, message: "User already exists" });
    }

    // Hashing User Password
    const salt = await bcrypt.genSalt(10);
    const hashPassword = await bcrypt.hash(password, salt);

    const userData = {
      name: normalizedName,
      email: normalizedEmail,
      password: hashPassword,
    };

    const newUser = new userModel(userData);
    const user = await newUser.save();
    await syncAccount({
      role: "patient",
      subjectId: user._id,
      email: user.email,
      status: "active",
      signedIn: true,
    });

    const token = await issueSessionToken(req, {
      role: "patient",
      subjectId: user._id,
    });
    recordAudit(req, {
      actorRole: "patient",
      actorId: user._id,
      action: "auth.register",
    });

    res.json({
      success: true,
      message: "User registered successfully",
      token,
    });
  } catch (error) {
    console.error(error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }
    res.json({ success: false, message: error.message });
  }
};

// API for user login
const loginUser = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Login is unavailable: JWT_SECRET is not configured",
      });
    }
    const { email, password } = req.body;
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";
    const user = normalizedEmail
      ? await userModel.findOne({ email: normalizedEmail })
      : null;
    // One message for unknown email and wrong password, so sign-in cannot be
    // used to discover which emails have accounts.
    const isMatch =
      user && typeof password === "string"
        ? await bcrypt.compare(password, user.password)
        : false;
    if (!isMatch) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "patient",
        targetId: user?._id,
      });
      return res.json({ success: false, message: "Invalid Credentials" });
    }
    const token = await issueSessionToken(req, {
      role: "patient",
      subjectId: user._id,
    });
    recordAudit(req, { actorRole: "patient", actorId: user._id, action: "auth.login" });
    await syncAccount({
      role: "patient",
      subjectId: user._id,
      email: user.email,
      status: "active",
      signedIn: true,
    });
    res.json({ success: true, message: "User Login successfully", token });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get User Profile Data
const getProfile = async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await userModel.findById(userId).select("-password");
    const userData = user && typeof user.toObject === "function" ? user.toObject() : user;
    if (userData && Array.isArray(userData.dependents)) {
      userData.dependents = userData.dependents.filter((item) => !item.archived);
    }

    res.json({ success: true, userData });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to update User Profile
const updateProfile = async (req, res) => {
  try {
    // The multipart parser runs after authUser and replaces req.body, so the
    // authenticated id is read from req.userId and never from the form body.
    const userId = req.userId;
    const { name, phone, address, dob, gender } = req.body;
    const imageFile = req.file;

    if (!name || !phone || !dob || !gender) {
      return res.json({ success: false, message: "Some Data are Missing" });
    }
    let parsedAddress;
    try {
      parsedAddress =
        typeof address === "string" ? JSON.parse(address) : address;
    } catch {
      parsedAddress = null;
    }
    if (
      !parsedAddress ||
      typeof parsedAddress !== "object" ||
      Array.isArray(parsedAddress)
    ) {
      return res.json({ success: false, message: "Enter a valid address" });
    }
    await userModel.findByIdAndUpdate(userId, {
      name,
      phone,
      address: {
        line1: String(parsedAddress.line1 ?? "").slice(0, 200),
        line2: String(parsedAddress.line2 ?? "").slice(0, 200),
      },
      dob,
      gender,
    });

    if (imageFile) {
      // Upload image to cloudinary
      const imageUpload = await cloudinary.uploader.upload(imageFile.path, {
        resource_type: "image",
      });
      const imageURL = imageUpload.secure_url;
      await userModel.findByIdAndUpdate(userId, { image: imageURL });
    }
    res.json({ success: true, message: "Profile Updated Successfully" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to book Appointment
const bookAppointment = async (req, res) => {
  try {
    const {
      userId,
      docId,
      slotDate,
      slotTime,
      timeZone,
      dependentId,
      consultationType,
      followUpOf,
    } = req.body;
    // Optional: book for a family member saved on this account.
    const profile = await resolvePatientProfile(userId, dependentId);
    if (profile.message) {
      return res.json({ success: false, message: profile.message });
    }
    const { patientProfile } = profile;
    const result = await createAppointment({
      userId,
      loadUserData: () => userModel.findById(userId).select("-password"),
      docId,
      slotDate,
      slotTime,
      timeZone,
      patientProfile,
      consultationType,
      followUpOf,
    });
    return res.json(result);
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get User Appointments for My Appointments Page
const listAppointment = async (req, res) => {
  try {
    const { userId } = req.body;
    const appointments = await appointmentModel.find({ userId });
    const completedIds = appointments
      .filter((item) => item.isCompleted)
      .map((item) => String(item._id));
    const reviewed = completedIds.length
      ? await doctorReviewModel
          .find({ appointmentId: { $in: completedIds }, patientId: String(userId) })
          .select("appointmentId")
      : [];
    res.json({
      success: true,
      appointments: withAppointmentStatus(appointments),
      reviewedAppointmentIds: reviewed.map((item) => item.appointmentId),
      policy: { cancelCutoffHours: patientCancelCutoffHours() },
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to move an upcoming appointment to a new time
const rescheduleUserAppointment = async (req, res) => {
  try {
    const { appointmentId, slotDate, slotTime, timeZone } = req.body;
    const result = await rescheduleAppointment({
      appointmentId,
      userId: req.userId,
      slotDate,
      slotTime,
      timeZone,
    });
    if (result.success) {
      recordAudit(req, {
        actorRole: "patient",
        actorId: req.userId,
        action: "appointment.reschedule",
        targetType: "appointment",
        targetId: appointmentId,
      });
      if (result.appointment) {
        notifyDoctorAboutAppointment(result.appointment, "appointment-rescheduled-by-patient");
      }
    }
    return res.json({
      success: result.success,
      message: result.message,
      ...(result.appointment ? { appointment: result.appointment } : {}),
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: "An unexpected server error occurred" });
  }
};

// API to cancel Appointment
const cancelAppointment = async (req, res) => {
  try {
    const { userId, appointmentId } = req.body;
    const appointmentData = isObjectId(appointmentId)
      ? await appointmentModel.findById(appointmentId)
      : null;

    // Verify that the appointment is booked by this user
    if (!appointmentData || String(appointmentData.userId) !== String(userId)) {
      return res.json({ success: false, message: "Unauthorized Action" });
    }

    const problem = patientCancelProblem(appointmentData);
    if (problem) {
      return res.json({
        success: false,
        message: problem.message,
        cancelCutoffHours: patientCancelCutoffHours(),
      });
    }
    // Guarded on the state that was checked, so a doctor approval or a
    // payment arriving at the same moment is not overwritten.
    const cancelled = await appointmentModel.findOneAndUpdate(
      {
        _id: appointmentData._id,
        userId: String(userId),
        cancelled: false,
        isCompleted: false,
        payment: false,
        approvalStatus: appointmentData.approvalStatus,
        "noShow.party": { $exists: false },
        ...(appointmentData.approvalStatus === "approved"
          ? { scheduledAt: { $gt: cancelCutoffMoment() } }
          : {}),
      },
      {
        cancelled: true,
        cancelledAt: new Date(),
        cancelledBy: "patient",
        approvalStatus:
          appointmentData.approvalStatus === "pending"
            ? "rejected"
            : appointmentData.approvalStatus,
      },
      { new: true }
    );
    if (!cancelled) {
      return res.json({
        success: false,
        message: "This appointment changed. Refresh and try again.",
      });
    }

    await releaseAppointmentSlot(doctorModel, appointmentData);
    notifyDoctorAboutAppointment(cancelled, "appointment-cancelled-by-patient");

    res.json({ success: true, message: "Appointment Cancelled" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const getPayableAppointment = async (appointmentId, userId) => {
  const appointment = await appointmentModel.findById(appointmentId);
  if (
    !appointment ||
    appointment.cancelled ||
    String(appointment.userId) !== String(userId) ||
    appointment.approvalStatus !== "approved" ||
    appointment.isCompleted ||
    appointment.payment ||
    (appointment.scheduledAt &&
      new Date(appointment.scheduledAt).getTime() <= Date.now())
  ) {
    return null;
  }
  return appointment;
};

const deferAppointmentPayment = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointment = await getPayableAppointment(
      appointmentId,
      req.body.userId
    );
    if (!appointment) {
      return res.json({
        success: false,
        message: "This appointment cannot be marked for later payment",
      });
    }
    const updated = await appointmentModel.findOneAndUpdate(
      {
        _id: appointment._id,
        userId: req.body.userId,
        approvalStatus: "approved",
        payment: false,
        cancelled: false,
        isCompleted: false,
      },
      { paymentStatus: "deferred" },
      { new: true }
    );
    if (!updated) {
      return res.json({
        success: false,
        message: "Payment status changed. Refresh the appointment and try again.",
      });
    }

    res.json({
      success: true,
      message:
        updated.consultationType === "clinic"
          ? "Payment saved for later. You can pay at the clinic."
          : "Payment saved for later. Pay before joining the video visit.",
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

export {
  registerUser,
  loginUser,
  logoutUser,
  getProfile,
  updateProfile,
  bookAppointment,
  listAppointment,
  cancelAppointment,
  rescheduleUserAppointment,
  deferAppointmentPayment,
};
