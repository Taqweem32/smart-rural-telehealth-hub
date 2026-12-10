import { hashPassword } from "../utils/passwords.js";
import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { recordAudit } from "../utils/audit.js";
import { activeStatus, setAccountStatus, syncAccount } from "../utils/accounts.js";
import { revokeAllSessions } from "../utils/sessions.js";

// Phase 6B: admins register pharmacy staff for a pharmacy in the provider
// directory. Pharmacies themselves are created on the providers page.

const adminAudit = (req, action, targetId, details) =>
  recordAudit(req, {
    actorRole: "admin",
    actorId: req.admin?.id,
    action,
    targetType: "pharmacy-staff",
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
  pharmacyRole: staff.pharmacyRole,
  active: staff.active,
});

export const listPharmacyStaff = async (req, res) => {
  try {
    const staff = await pharmacyStaffModel
      .find({ providerId: req.validQuery.providerId })
      .select("providerId name email pharmacyRole active")
      .sort({ active: -1, name: 1 })
      .lean();
    res.json({ success: true, staff: staff.map(publicStaff) });
  } catch (error) {
    serverError(res, error);
  }
};

export const createPharmacyStaff = async (req, res) => {
  try {
    const { providerId, name, email, password, pharmacyRole } = req.body;
    if (!(await serviceProviderModel.exists({ _id: providerId, type: "pharmacy", active: true }))) {
      return res.status(400).json({ success: false, message: "Choose an active pharmacy" });
    }
    const staff = await pharmacyStaffModel.create({
      providerId,
      name,
      email,
      password: await hashPassword(password),
      // Chosen by the admin; replaced by the staff member at first sign-in.
      mustChangePassword: true,
      pharmacyRole,
    });
    await syncAccount({ role: "pharmacy-staff", subjectId: staff._id, email: staff.email, status: "active" });
    adminAudit(req, "pharmacy-staff.create", staff._id, { providerId: String(providerId), pharmacyRole });
    res.status(201).json({ success: true, message: "Pharmacy staff account created", staff: publicStaff(staff) });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A pharmacy staff account with this email already exists",
      });
    }
    serverError(res, error);
  }
};

export const setPharmacyStaffActive = async (req, res) => {
  try {
    const { staffId, active } = req.body;
    const staff = await pharmacyStaffModel.findByIdAndUpdate(staffId, { active }, { new: true });
    if (!staff) {
      return res.status(404).json({ success: false, message: "Pharmacy staff account not found" });
    }
    if (!active) await revokeAllSessions("pharmacy-staff", staffId, "account-disabled");
    await setAccountStatus("pharmacy-staff", staffId, activeStatus(active));
    adminAudit(req, "pharmacy-staff.set-active", staffId, { active });
    res.json({
      success: true,
      message: active ? "Pharmacy staff account enabled" : "Pharmacy staff account disabled",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const setPharmacyStaffRole = async (req, res) => {
  try {
    const { staffId, pharmacyRole } = req.body;
    const staff = await pharmacyStaffModel.findByIdAndUpdate(staffId, { pharmacyRole }, { new: true });
    if (!staff) {
      return res.status(404).json({ success: false, message: "Pharmacy staff account not found" });
    }
    adminAudit(req, "pharmacy-staff.set-role", staffId, { pharmacyRole });
    res.json({ success: true, message: "Pharmacy role updated" });
  } catch (error) {
    serverError(res, error);
  }
};
