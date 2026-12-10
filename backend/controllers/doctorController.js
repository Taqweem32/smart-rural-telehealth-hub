import doctorModel from "../model/doctorModel.js";
import bcrypt from "bcrypt";
import appointmentModel from "../model/appointmentModel.js";
import { issueSessionToken, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { getRatingSummaries } from "./doctorReviewController.js";
import { normalizeCredentials } from "./doctorCredentialController.js";
import { syncAccount } from "../utils/accounts.js";
import { countsAsReceived, moneyAmount } from "./doctorEarningsController.js";
import { withAppointmentStatus } from "../utils/appointmentStatus.js";
import { isObjectId } from "../utils/inputs.js";
import { notifyPatientAboutAppointment } from "../utils/notifications.js";

const logoutDoctor = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    recordAudit(req, { actorRole: "doctor", actorId: req.doctorId, action: "auth.logout" });
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
import { releaseAppointmentSlot } from "../utils/appointmentSlots.js";
import validator from "validator";
import { v2 as cloudinary } from "cloudinary";

const registerDoctor = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      speciality,
      experience,
      about,
      fee,
      degree,
      address,
      gender,
      languages,
      latitude,
      longitude,
    } = req.body;
    if (
      !name?.trim() ||
      !email?.trim() ||
      !password ||
      !speciality?.trim() ||
      !experience?.trim() ||
      !about?.trim() ||
      fee === undefined ||
      !degree?.trim() ||
      !address ||
      !req.file
    ) {
      return res.json({ success: false, message: "Please Fill All Fields" });
    }
    if (!validator.isEmail(email.trim())) {
      return res.json({ success: false, message: "Please Enter a valid Email" });
    }
    if (password.length < 8) {
      return res.json({
        success: false,
        message: "Password should be at least 8 characters long",
      });
    }
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.json({ success: false, message: "Password is too long" });
    }
    if (!Number.isFinite(Number(fee)) || Number(fee) <= 0) {
      return res.json({ success: false, message: "Enter a valid doctor fee" });
    }
    if (await doctorModel.exists({ email: email.trim().toLowerCase() })) {
      return res.json({
        success: false,
        message: "An account with this email already exists",
      });
    }
    const hasLatitude = latitude !== undefined && latitude !== "";
    const hasLongitude = longitude !== undefined && longitude !== "";
    if (hasLatitude !== hasLongitude) {
      return res.json({
        success: false,
        message: "Enter both doctor location coordinates",
      });
    }
    const parsedLatitude = hasLatitude ? Number(latitude) : undefined;
    const parsedLongitude = hasLongitude ? Number(longitude) : undefined;
    if (
      (hasLatitude &&
        (!Number.isFinite(parsedLatitude) ||
          parsedLatitude < -90 ||
          parsedLatitude > 90)) ||
      (hasLongitude &&
        (!Number.isFinite(parsedLongitude) ||
          parsedLongitude < -180 ||
          parsedLongitude > 180))
    ) {
      return res.json({
        success: false,
        message: "Enter valid latitude and longitude coordinates",
      });
    }
    if (
      gender &&
      !["Male", "Female", "Other", "Not specified"].includes(gender)
    ) {
      return res.json({ success: false, message: "Invalid doctor gender" });
    }

    let parsedAddress;
    try {
      parsedAddress = typeof address === "string" ? JSON.parse(address) : address;
    } catch {
      return res.json({ success: false, message: "Enter a valid doctor address" });
    }
    if (
      !parsedAddress ||
      typeof parsedAddress !== "object" ||
      Array.isArray(parsedAddress) ||
      !parsedAddress.line1
    ) {
      return res.json({ success: false, message: "Enter a valid doctor address" });
    }

    // Optional at sign-up: a PMDC number sends the credentials for review
    // together with the application.
    const hasPmdcNumber =
      typeof req.body.pmdcNumber === "string" && req.body.pmdcNumber.trim();
    const credentials = hasPmdcNumber
      ? normalizeCredentials({
          pmdcNumber: req.body.pmdcNumber,
          qualifications: [{ degree: degree.trim() }],
        })
      : null;
    if (credentials?.error) {
      return res.json({ success: false, message: credentials.error });
    }

    const imageUpload = await cloudinary.uploader.upload(req.file.path, {
      resource_type: "image",
    });
    const hashedPassword = await bcrypt.hash(password, 10);
    const newDoctor = new doctorModel({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: hashedPassword,
      image: imageUpload.secure_url,
      approvalStatus: "pending",
      available: false,
      speciality: speciality.trim(),
      gender: gender || "Not specified",
      languages: (Array.isArray(languages) ? languages : (languages || "").split(","))
        .map((language) => language.trim())
        .filter(Boolean),
      degree: degree.trim(),
      experience: experience.trim(),
      about: about.trim(),
      fee: Number(fee),
      address: parsedAddress,
      location: hasLatitude
        ? { latitude: parsedLatitude, longitude: parsedLongitude }
        : undefined,
      ...(credentials
        ? {
            ...credentials,
            credentialStatus: "submitted",
            credentialsSubmittedAt: new Date(),
          }
        : {}),
      date: Date.now(),
    });
    await newDoctor.save();
    await syncAccount({
      role: "doctor",
      subjectId: newDoctor._id,
      email: newDoctor.email,
      status: "pending",
    });
    return res.json({
      success: true,
      message: "Registration submitted. Your profile will be visible after admin approval.",
    });
  } catch (error) {
    console.error(error);
    return res.json({ success: false, message: error.message });
  }
};

const changeAvailabilities = async (req, res) => {
  try {
    const { docId } = req.body;
    const docData = await doctorModel.findById(docId);
    await doctorModel.findByIdAndUpdate(docId, {
      available: !docData.available,
    });
    res.json({ success: true, message: "Availability Changed Successfully" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const doctorList = async (req, res) => {
  try {
    const doctors = await doctorModel
      .find({
        $or: [
          { approvalStatus: "approved" },
          { approvalStatus: { $exists: false } },
        ],
      })
      .select([
        "-password",
        "-email",
        "-slotReservations",
        "-reservedMeetingMinutes",
        "-credentialsReviewNote",
      ]);
    const ratings = await getRatingSummaries(doctors.map((doctor) => doctor._id));
    res.json({
      success: true,
      doctors: doctors.map((doctor) => ({
        ...(typeof doctor.toObject === "function" ? doctor.toObject() : doctor),
        rating: ratings.get(String(doctor._id)) || { average: 0, count: 0 },
      })),
      message: "Doctors List Fetched Successfully",
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API for doctor login
const loginDoctor = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";
    const doctor = normalizedEmail
      ? await doctorModel.findOne({ email: normalizedEmail })
      : null;
    const isMatch =
      doctor && typeof password === "string"
        ? await bcrypt.compare(password, doctor.password)
        : false;
    if (!isMatch) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "doctor",
        targetId: doctor?._id,
      });
      return res.json({ success: false, message: "Invalid Credentials" });
    }
    if (doctor.approvalStatus === "pending") {
      return res.json({
        success: false,
        message: "Your doctor account is awaiting admin approval",
      });
    }
    if (doctor.approvalStatus === "rejected") {
      return res.json({
        success: false,
        message: "Your doctor application was not approved. Contact the administrator.",
      });
    }
    const token = await issueSessionToken(req, {
      role: "doctor",
      subjectId: doctor._id,
    });
    recordAudit(req, { actorRole: "doctor", actorId: doctor._id, action: "auth.login" });
    await syncAccount({
      role: "doctor",
      subjectId: doctor._id,
      email: doctor.email,
      status: "active",
      signedIn: true,
    });
    res.json({ success: true, token, mustChangePassword: Boolean(doctor.mustChangePassword) });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get doctor Appointments for doctor panel
const appointmentsDoctor = async (req, res) => {
  try {
    const { docId } = req.body;
    const appointments = await appointmentModel.find({ docId });

    if (!appointments) {
      return res.json({ success: false, message: "No appointments found" });
    }
    res.json({ success: true, appointments: withAppointmentStatus(appointments) });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to mark appointment complete for doctor panel
const appointmentComplete = async (req, res) => {
  try {
    const { docId, appointmentId } = req.body;
    // One guarded update: approved, paid, started, not cancelled and not a
    // recorded no-show (previously a read followed by an unguarded write).
    const completed = isObjectId(appointmentId)
      ? await appointmentModel.findOneAndUpdate(
          {
            _id: appointmentId,
            docId: String(docId),
            approvalStatus: "approved",
            payment: true,
            cancelled: false,
            scheduledAt: { $lte: new Date() },
            "noShow.party": { $exists: false },
          },
          { isCompleted: true },
          { new: true }
        )
      : null;
    if (completed) {
      return res.json({
        success: true,
        message: "Appointment Completed",
      });
    } else {
      res.json({ success: false, message: "Mark Failed" });
    }
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const appointmentApprove = async (req, res) => {
  try {
    const { docId, appointmentId } = req.body;
    const appointment = await appointmentModel.findOneAndUpdate(
      {
        _id: appointmentId,
        docId,
        cancelled: false,
        isCompleted: false,
        approvalStatus: "pending",
        scheduledAt: { $gt: new Date() },
      },
      { approvalStatus: "approved", approvedAt: new Date() },
      { new: true }
    );
    if (!appointment) {
      return res.json({
        success: false,
        message: "A future pending appointment was not found",
      });
    }
    notifyPatientAboutAppointment(appointment, "appointment-approved");
    res.json({
      success: true,
      message: "Appointment approved. The patient can now complete payment.",
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to cancel appointment for doctor panel
const appointmentCancel = async (req, res) => {
  try {
    const { docId, appointmentId } = req.body;
    const appointmentData = await appointmentModel.findById(appointmentId);
    if (
      appointmentData &&
      !appointmentData.cancelled &&
      !appointmentData.payment &&
      String(appointmentData.docId) === String(docId)
    ) {
      const cancelled = await appointmentModel.findOneAndUpdate(
        { _id: appointmentData._id, docId: String(docId), cancelled: false, payment: false },
        {
          cancelled: true,
          cancelledAt: new Date(),
          cancelledBy: "doctor",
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
      notifyPatientAboutAppointment(cancelled, "appointment-cancelled", { by: "doctor" });
      return res.json({
        success: true,
        message: "Appointment Cancelled",
      });
    }
    res.json({
      success: false,
      message: "Cancellation failed. Paid appointments require separate refund handling.",
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get dashboard data for doctor panel
const doctorDashboard = async (req, res) => {
  try {
    const { docId } = req.body;
    const appointments = await appointmentModel.find({ docId });
    // Fees actually received, matching the earnings page. (Before Phase 3B
    // completed-but-unpaid visits were counted here too.)
    let earnings = 0;
    for (const item of appointments) {
      if (countsAsReceived(item)) earnings += moneyAmount(item.amount);
    }

    let patients = [];

    appointments.map((item) => {
      if (!patients.includes(item.userId)) {
        patients.push(item.userId);
      }
    });

    const dashData = {
      earnings,
      appointments: appointments.length,
      patients: patients.length,
      latestAppointments: appointments.reverse().slice(0, 5),
    };

    res.json({ success: true, dashData });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get doctor profile for doctor panel
const doctorProfile = async (req, res) => {
  try {
    const { docId } = req.body;
    const profileData = await doctorModel
      .findById(docId)
      .select("-password -slotReservations -reservedMeetingMinutes");
    res.json({ success: true, profileData });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to update doctor profile for doctor panel
const updateDoctorProfile = async (req, res) => {
  try {
    const {
      docId,
      fee,
      address,
      available,
      gender,
      languages,
      location,
    } = req.body;
    const latitude = location?.latitude;
    const longitude = location?.longitude;
    const hasLatitude =
      latitude !== undefined && latitude !== null && latitude !== "";
    const hasLongitude =
      longitude !== undefined && longitude !== null && longitude !== "";
    if (hasLatitude !== hasLongitude) {
      return res.json({
        success: false,
        message: "Enter both doctor location coordinates",
      });
    }

    const parsedLatitude = hasLatitude ? Number(latitude) : undefined;
    const parsedLongitude = hasLongitude ? Number(longitude) : undefined;
    if (
      (hasLatitude &&
        (!Number.isFinite(parsedLatitude) ||
          parsedLatitude < -90 ||
          parsedLatitude > 90)) ||
      (hasLongitude &&
        (!Number.isFinite(parsedLongitude) ||
          parsedLongitude < -180 ||
          parsedLongitude > 180))
    ) {
      return res.json({
        success: false,
        message: "Enter valid latitude and longitude coordinates",
      });
    }
    if (
      gender &&
      !["Male", "Female", "Other", "Not specified"].includes(gender)
    ) {
      return res.json({ success: false, message: "Invalid doctor gender" });
    }
    if (
      languages !== undefined &&
      (!Array.isArray(languages) ||
        languages.some(
          (language) => typeof language !== "string" || !language.trim()
        ))
    ) {
      return res.json({ success: false, message: "Invalid doctor languages" });
    }

    await doctorModel.findByIdAndUpdate(docId, {
      fee,
      address,
      available,
      gender,
      languages,
      location: hasLatitude
        ? { latitude: parsedLatitude, longitude: parsedLongitude }
        : undefined,
    });
    res.json({ success: true, message: "Profile Updated Successfully" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};
export {
  logoutDoctor,
  registerDoctor,
  changeAvailabilities,
  doctorList,
  loginDoctor,
  appointmentsDoctor,
  appointmentApprove,
  appointmentComplete,
  appointmentCancel,
  doctorDashboard,
  doctorProfile,
  updateDoctorProfile,
};
