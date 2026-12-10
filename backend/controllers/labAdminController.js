import { hashPassword } from "../utils/passwords.js";
import labStaffModel from "../model/labStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { recordAudit } from "../utils/audit.js";
import { activeStatus, setAccountStatus, syncAccount } from "../utils/accounts.js";
import { revokeAllSessions } from "../utils/sessions.js";

// Phase 6A: admins register laboratory staff for a lab in the provider
// directory. Laboratories themselves are created on the providers page.

const adminAudit = (req, action, targetId, details) =>
  recordAudit(req, {
    actorRole: "admin",
    actorId: req.admin?.id,
    action,
    targetType: "lab-staff",
    targetId,
    details,
  });

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const publicStaff = (staff) => ({
  _id: String(staff._id),
  providerId: String(staff.providerId),
  name: staff.name,
  email: staff.email,
  labRole: staff.labRole,
  active: staff.active,
});

export const listLabStaff = async (req, res) => {
  try {
    const staff = await labStaffModel
      .find({ providerId: req.validQuery.providerId })
      .select("providerId name email labRole active")
      .sort({ active: -1, name: 1 })
      .lean();
    res.json({ success: true, staff: staff.map(publicStaff) });
  } catch (error) {
    serverError(res, error);
  }
};

export const createLabStaff = async (req, res) => {
  try {
    const { providerId, name, email, password, labRole } = req.body;
    if (!(await serviceProviderModel.exists({ _id: providerId, type: "lab", active: true }))) {
      return res.status(400).json({ success: false, message: "Choose an active laboratory" });
    }
    const staff = await labStaffModel.create({
      providerId,
      name,
      email,
      password: await hashPassword(password),
      // Chosen by the admin; replaced by the staff member at first sign-in.
      mustChangePassword: true,
      labRole,
    });
    await syncAccount({ role: "lab-staff", subjectId: staff._id, email: staff.email, status: "active" });
    adminAudit(req, "lab-staff.create", staff._id, { providerId: String(providerId), labRole });
    res.status(201).json({ success: true, message: "Laboratory staff account created", staff: publicStaff(staff) });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A laboratory staff account with this email already exists",
      });
    }
    serverError(res, error);
  }
};

export const setLabStaffActive = async (req, res) => {
  try {
    const { staffId, active } = req.body;
    const staff = await labStaffModel.findByIdAndUpdate(staffId, { active }, { new: true });
    if (!staff) {
      return res.status(404).json({ success: false, message: "Laboratory staff account not found" });
    }
    if (!active) await revokeAllSessions("lab-staff", staffId, "account-disabled");
    await setAccountStatus("lab-staff", staffId, activeStatus(active));
    adminAudit(req, "lab-staff.set-active", staffId, { active });
    res.json({
      success: true,
      message: active ? "Laboratory staff account enabled" : "Laboratory staff account disabled",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const setLabStaffRole = async (req, res) => {
  try {
    const { staffId, labRole } = req.body;
    const staff = await labStaffModel.findByIdAndUpdate(staffId, { labRole }, { new: true });
    if (!staff) {
      return res.status(404).json({ success: false, message: "Laboratory staff account not found" });
    }
    adminAudit(req, "lab-staff.set-role", staffId, { labRole });
    res.json({ success: true, message: "Laboratory role updated" });
  } catch (error) {
    serverError(res, error);
  }
};
