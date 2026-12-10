import validator from "validator";
import { v2 as cloudinary } from "cloudinary";
import doctorModel from "../model/doctorModel.js";
import { recordAudit } from "../utils/audit.js";
import { revokeAllSessions } from "../utils/sessions.js";
import {
  activeStatus,
  doctorAccountStatus,
  setAccountStatus,
  syncAccount,
} from "../utils/accounts.js";
import { loginAdmin } from "./adminAccountController.js";
import appointmentModel from "../model/appointmentModel.js";
import userModel from "../model/userModel.js";
import { releaseAppointmentSlot } from "../utils/appointmentSlots.js";
import hubModel from "../model/hubModel.js";
import hubStaffModel from "../model/hubStaffModel.js";
import { notifyPatientAboutAppointment } from "../utils/notifications.js";
import { hashPassword, passwordProblem } from "../utils/passwords.js";

const hubStaffRoles = ["coordinator", "nurse", "health-worker"];

const auditAdmin = (req, action, targetType, targetId, details) =>
  recordAudit(req, {
    actorRole: "admin",
    actorId: req.admin?.id,
    action,
    targetType,
    targetId,
    details,
  });

const parseStringList = (value) =>
  (Array.isArray(value) ? value : String(value || "").split(","))
    .map((item) => item.trim())
    .filter(Boolean);

const allHubs = async (_req, res) => {
  try {
    const [hubs, staff] = await Promise.all([
      hubModel.find({}).sort({ createdAt: -1 }).lean(),
      hubStaffModel
        .find({})
        .select("-password")
        .populate("hubId", "name")
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    res.json({ success: true, hubs, staff });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const saveHub = async (req, res) => {
  try {
    const {
      hubId,
      name,
      phone,
      email,
      address,
      latitude,
      longitude,
      openingHours,
      services,
      languages,
      accessibility,
      active,
    } = req.body;
    const parsedLatitude = Number(latitude);
    const parsedLongitude = Number(longitude);
    let parsedAddress;
    try {
      parsedAddress = typeof address === "string" ? JSON.parse(address) : address;
    } catch {
      return res.status(400).json({ success: false, message: "Enter a valid hub address" });
    }
    if (
      !name?.trim() ||
      !phone?.trim() ||
      !openingHours?.trim() ||
      !parsedAddress?.line1?.trim() ||
      !parsedAddress?.city?.trim() ||
      !Number.isFinite(parsedLatitude) ||
      parsedLatitude < -90 ||
      parsedLatitude > 90 ||
      !Number.isFinite(parsedLongitude) ||
      parsedLongitude < -180 ||
      parsedLongitude > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete the hub profile and enter valid location coordinates",
      });
    }
    if (email?.trim() && !validator.isEmail(email.trim())) {
      return res.status(400).json({ success: false, message: "Please Enter a valid Email" });
    }
    const update = {
      name: name.trim(),
      phone: phone.trim(),
      email: email?.trim().toLowerCase() || undefined,
      address: {
        line1: parsedAddress.line1.trim(),
        line2: parsedAddress.line2?.trim() || "",
        city: parsedAddress.city.trim(),
        region: parsedAddress.region?.trim() || "",
        postalCode: parsedAddress.postalCode?.trim() || "",
      },
      location: { latitude: parsedLatitude, longitude: parsedLongitude },
      openingHours: openingHours.trim(),
      services: parseStringList(services),
      languages: parseStringList(languages),
      accessibility: accessibility?.trim() || "",
    };
    if (active !== undefined) update.active = active === true || active === "true";
    const hub = hubId
      ? await hubModel.findByIdAndUpdate(hubId, update, {
          new: true,
          runValidators: true,
        })
      : await hubModel.create(update);
    if (!hub) {
      return res.status(404).json({ success: false, message: "Hub not found" });
    }
    auditAdmin(req, hubId ? "hub.update" : "hub.create", "hub", hub._id);
    res.json({
      success: true,
      message: hubId ? "Hub profile updated" : "Hub created successfully",
      hub,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const setHubActive = async (req, res) => {
  try {
    const { hubId, active } = req.body;
    if (typeof active !== "boolean") {
      return res.status(400).json({ success: false, message: "Choose a valid hub status" });
    }
    const hub = await hubModel.findByIdAndUpdate(
      hubId,
      { active },
      { new: true }
    );
    if (!hub) {
      return res.status(404).json({ success: false, message: "Hub not found" });
    }
    auditAdmin(req, "hub.set-active", "hub", hubId, { active });
    res.json({
      success: true,
      message: active ? "Hub is now active" : "Hub is now inactive",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const createHubStaff = async (req, res) => {
  try {
    const { hubId, name, email, password } = req.body;
    const staffRole = req.body.staffRole ?? "coordinator";
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!hubId || !name?.trim() || !normalizedEmail || !password) {
      return res.status(400).json({ success: false, message: "Please Fill All Fields" });
    }
    if (!hubStaffRoles.includes(staffRole)) {
      return res.status(400).json({ success: false, message: "Choose a valid staff role" });
    }
    if (!validator.isEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Please Enter a valid Email" });
    }
    const problem = passwordProblem(password, "hub-staff");
    if (problem) {
      return res.status(400).json({ success: false, message: problem });
    }
    if (!(await hubModel.exists({ _id: hubId, active: true }))) {
      return res.status(400).json({ success: false, message: "Choose an active hub" });
    }
    const passwordHash = await hashPassword(password);
    const staff = await hubStaffModel.create({
      hubId,
      name: name.trim(),
      email: normalizedEmail,
      password: passwordHash,
      staffRole,
      // The admin chose this password; the staff member replaces it at first sign-in.
      mustChangePassword: true,
    });
    await syncAccount({
      role: "hub-staff",
      subjectId: staff._id,
      email: staff.email,
      status: "active",
    });
    auditAdmin(req, "hub-staff.create", "hub-staff", staff._id, {
      hubId: String(hubId),
      staffRole,
    });
    res.status(201).json({
      success: true,
      message: "Hub staff account created",
      staff: {
        _id: staff._id,
        hubId: staff.hubId,
        name: staff.name,
        email: staff.email,
        active: staff.active,
        staffRole: staff.staffRole,
      },
    });
  } catch (error) {
    console.error(error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A hub staff account with this email already exists",
      });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

const setHubStaffActive = async (req, res) => {
  try {
    const { staffId, active } = req.body;
    if (typeof active !== "boolean") {
      return res.status(400).json({ success: false, message: "Choose a valid account status" });
    }
    const staff = await hubStaffModel.findByIdAndUpdate(
      staffId,
      { active },
      { new: true }
    );
    if (!staff) {
      return res.status(404).json({ success: false, message: "Hub staff account not found" });
    }
    if (!active) await revokeAllSessions("hub-staff", staffId, "account-disabled");
    await setAccountStatus("hub-staff", staffId, activeStatus(active));
    auditAdmin(req, "hub-staff.set-active", "hub-staff", staffId, { active });
    res.json({ success: true, message: active ? "Hub staff account enabled" : "Hub staff account disabled" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Phase 5A: coordinators vs nurses / health workers (vitals and history).
const setHubStaffRole = async (req, res) => {
  try {
    const { staffId, staffRole } = req.body;
    const staff = await hubStaffModel.findByIdAndUpdate(
      staffId,
      { staffRole },
      { new: true }
    );
    if (!staff) {
      return res.status(404).json({ success: false, message: "Hub staff account not found" });
    }
    auditAdmin(req, "hub-staff.set-role", "hub-staff", staffId, { staffRole });
    res.json({ success: true, message: "Hub staff role updated" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// API for adding doctors
const addDoctor = async (req, res) => {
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

    const imageFile = req.file;

    // Check for all data to add doctor
    if (
      !name ||
      !email ||
      !password ||
      !speciality ||
      !about ||
      !fee ||
      !degree ||
      !address ||
      !experience
    ) {
      return res.json({ success: false, message: "Please Fill All Fields" });
    }
    if (!imageFile) {
      return res.json({ success: false, message: "Please Fill All Fields" });
    }
    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!validator.isEmail(normalizedEmail)) {
      return res.json({
        success: false,
        message: "Please Enter a valid Email",
      });
    }
    let parsedAddress;
    try {
      parsedAddress = typeof address === "string" ? JSON.parse(address) : address;
    } catch {
      parsedAddress = null;
    }
    if (
      !parsedAddress ||
      typeof parsedAddress !== "object" ||
      Array.isArray(parsedAddress) ||
      !parsedAddress.line1
    ) {
      return res.json({ success: false, message: "Enter a valid doctor address" });
    }
    if (!Number.isFinite(Number(fee)) || Number(fee) <= 0) {
      return res.json({ success: false, message: "Enter a valid doctor fee" });
    }
    if (await doctorModel.exists({ email: normalizedEmail })) {
      return res.json({
        success: false,
        message: "An account with this email already exists",
      });
    }
    const problem = passwordProblem(password, "doctor");
    if (problem) {
      return res.json({ success: false, message: problem });
    }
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

    // Hashing doctor password
    const hashedPassword = await hashPassword(password);

    // Upload Image to cloudinary server
    const imageUpload = await cloudinary.uploader.upload(imageFile.path, {
      resource_type: "image",
    });

    const imageUrl = imageUpload.secure_url;

    const doctorData = {
      name,
      email: normalizedEmail,
      image: imageUrl,
      password: hashedPassword,
      // Added by an admin: the doctor replaces this password at first sign-in.
      mustChangePassword: true,
      speciality,
      gender: gender || "Not specified",
      languages: parseStringList(languages),
      degree,
      experience,
      about,
      fee: Number(fee),
      address: parsedAddress,
      location: hasLatitude
        ? { latitude: parsedLatitude, longitude: parsedLongitude }
        : undefined,
      date: Date.now(),
    };

    const newDoctor = new doctorModel(doctorData);
    await newDoctor.save();
    await syncAccount({
      role: "doctor",
      subjectId: newDoctor._id,
      email: newDoctor.email,
      status: doctorAccountStatus(newDoctor.approvalStatus),
    });
    auditAdmin(req, "doctor.create", "doctor", newDoctor._id);

    res.json({ success: true, message: "Doctor Added Successfully" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get all doctors list for admin panel
const allDoctors = async (req, res) => {
  try {
    const doctors = await doctorModel
      .find({})
      .select("-password -slotReservations -reservedMeetingMinutes");
    res.json({
      success: true,
      message: "Doctors Data Fetch Successfully",
      doctors,
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const reviewDoctor = async (req, res) => {
  try {
    const { docId, status } = req.body;
    if (!["approved", "rejected"].includes(status)) {
      return res.json({ success: false, message: "Invalid doctor review status" });
    }
    const existingDoctor = await doctorModel
      .findById(docId)
      .select("approvalStatus");
    if (!existingDoctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    if (
      status === "rejected" &&
      existingDoctor.approvalStatus === "approved" &&
      (await appointmentModel.countDocuments({
        docId: String(docId),
        cancelled: { $ne: true },
        isCompleted: { $ne: true },
      })) > 0
    ) {
      return res.json({
        success: false,
        message: "Doctor cannot be rejected while active appointments exist",
      });
    }
    const doctor = await doctorModel.findByIdAndUpdate(
      docId,
      {
        approvalStatus: status,
        reviewedAt: new Date(),
        ...(status === "approved" ? { available: true } : { available: false }),
      },
      { new: true, runValidators: true }
    ).select("-password -slotReservations -reservedMeetingMinutes");
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    if (status === "rejected") {
      await revokeAllSessions("doctor", docId, "doctor-rejected");
    }
    await setAccountStatus("doctor", docId, doctorAccountStatus(status));
    auditAdmin(req, "doctor.review", "doctor", docId, { status });
    res.json({
      success: true,
      message: status === "approved" ? "Doctor application approved" : "Doctor application rejected",
      doctor,
    });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const updateDoctor = async (req, res) => {
  try {
    const { docId, name, email, speciality, experience, about, fee, degree,
      address, gender, languages, latitude, longitude } = req.body;
    if (!docId || !name?.trim() || !email?.trim() || !speciality?.trim() ||
      !experience?.trim() || !about?.trim() || !degree?.trim() ||
      fee === undefined || !address) {
      return res.json({ success: false, message: "Please Fill All Fields" });
    }
    if (!validator.isEmail(email.trim())) {
      return res.json({ success: false, message: "Please Enter a valid Email" });
    }
    if (!Number.isFinite(Number(fee)) || Number(fee) <= 0) {
      return res.json({ success: false, message: "Enter a valid doctor fee" });
    }
    if (
      gender &&
      !["Male", "Female", "Other", "Not specified"].includes(gender)
    ) {
      return res.json({ success: false, message: "Invalid doctor gender" });
    }
    const hasLatitude = latitude !== undefined && latitude !== "";
    const hasLongitude = longitude !== undefined && longitude !== "";
    if (hasLatitude !== hasLongitude) {
      return res.json({ success: false, message: "Enter both doctor location coordinates" });
    }
    const parsedLatitude = hasLatitude ? Number(latitude) : undefined;
    const parsedLongitude = hasLongitude ? Number(longitude) : undefined;
    if (
      (hasLatitude && (!Number.isFinite(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90)) ||
      (hasLongitude && (!Number.isFinite(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180))
    ) {
      return res.json({ success: false, message: "Enter valid latitude and longitude coordinates" });
    }
    let parsedAddress;
    try {
      parsedAddress = typeof address === "string" ? JSON.parse(address) : address;
    } catch {
      return res.json({ success: false, message: "Enter a valid doctor address" });
    }
    if (!parsedAddress || typeof parsedAddress !== "object" || !parsedAddress.line1) {
      return res.json({ success: false, message: "Enter a valid doctor address" });
    }
    const emailInUse = await doctorModel.findOne({
      email: email.trim().toLowerCase(),
      _id: { $ne: docId },
    });
    if (emailInUse) {
      return res.json({ success: false, message: "An account with this email already exists" });
    }
    const update = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      speciality: speciality.trim(),
      experience: experience.trim(),
      about: about.trim(),
      fee: Number(fee),
      degree: degree.trim(),
      address: parsedAddress,
      gender: gender || "Not specified",
      languages: (Array.isArray(languages) ? languages : (languages || "").split(","))
        .map((language) => language.trim())
        .filter(Boolean),
      location: hasLatitude
        ? { latitude: parsedLatitude, longitude: parsedLongitude }
        : undefined,
    };
    if (req.file) {
      const imageUpload = await cloudinary.uploader.upload(req.file.path, {
        resource_type: "image",
      });
      update.image = imageUpload.secure_url;
    }
    const doctor = await doctorModel.findByIdAndUpdate(docId, update, {
      new: true,
      runValidators: true,
    }).select("-password -slotReservations -reservedMeetingMinutes");
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    await syncAccount({
      role: "doctor",
      subjectId: docId,
      email: doctor.email,
      status: doctorAccountStatus(doctor.approvalStatus),
    });
    auditAdmin(req, "doctor.update", "doctor", docId);
    res.json({ success: true, message: "Doctor profile updated", doctor });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

const deleteDoctor = async (req, res) => {
  try {
    const { docId } = req.body;
    const doctor = await doctorModel.findById(docId);
    if (!doctor) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }
    const activeAppointments = await appointmentModel.countDocuments({
      docId: String(doctor._id),
      cancelled: { $ne: true },
      isCompleted: { $ne: true },
    });
    if (activeAppointments > 0) {
      return res.json({
        success: false,
        message: "Doctor cannot be deleted while active appointments exist",
      });
    }
    await doctorModel.findByIdAndDelete(docId);
    await revokeAllSessions("doctor", docId, "doctor-deleted");
    // The registry keeps the entry (status "removed") as a record.
    await setAccountStatus("doctor", docId, "removed");
    auditAdmin(req, "doctor.delete", "doctor", docId);
    res.json({ success: true, message: "Doctor deleted successfully" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get all Appointments list
const appointmentsAdmin = async (req, res) => {
  try {
    const appointments = await appointmentModel.find({});
    res.json({ success: true, appointments });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to cencel appointment
const appointmentCancel = async (req, res) => {
  try {
    const { appointmentId } = req.body;
    const appointmentData = await appointmentModel.findById(appointmentId);
    if (!appointmentData || appointmentData.cancelled) {
      return res.json({
        success: false,
        message: "Appointment not found or already cancelled",
      });
    }
    if (appointmentData.payment) {
      return res.json({
        success: false,
        message: "Paid appointments require separate refund handling before cancellation.",
      });
    }

    await appointmentModel.findByIdAndUpdate(appointmentId, {
      cancelled: true,
      cancelledAt: new Date(),
      cancelledBy: "admin",
      approvalStatus:
        appointmentData.approvalStatus === "pending"
          ? "rejected"
          : appointmentData.approvalStatus,
    });

    await releaseAppointmentSlot(doctorModel, appointmentData);
    auditAdmin(req, "appointment.cancel", "appointment", appointmentId);
    notifyPatientAboutAppointment(appointmentData, "appointment-cancelled", { by: "admin" });

    res.json({ success: true, message: "Appointment Cancelled" });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

// API to get dashboard data for admin panel
const adminDashboard = async (req, res) => {
  try {
    // Counts are computed in the database instead of loading whole collections.
    const [doctors, patients, appointments, latestAppointments] =
      await Promise.all([
        doctorModel.countDocuments({}),
        userModel.countDocuments({}),
        appointmentModel.countDocuments({}),
        appointmentModel.find({}).sort({ _id: -1 }).limit(5),
      ]);

    const dashData = {
      doctors,
      patients,
      appointments,
      latestAppointments,
    };
    res.json({ success: true, dashData });
  } catch (error) {
    console.error(error);
    res.json({ success: false, message: error.message });
  }
};

export {
  addDoctor,
  loginAdmin,
  allDoctors,
  appointmentsAdmin,
  appointmentCancel,
  adminDashboard,
  reviewDoctor,
  updateDoctor,
  deleteDoctor,
  allHubs,
  saveHub,
  setHubActive,
  createHubStaff,
  setHubStaffActive,
  setHubStaffRole,
};
