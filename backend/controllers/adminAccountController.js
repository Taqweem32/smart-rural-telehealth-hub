import bcrypt from "bcrypt";
import { createHash, timingSafeEqual } from "node:crypto";
import validator from "validator";
import adminModel from "../model/adminModel.js";
import auditLogModel from "../model/auditLogModel.js";
import { adminRoles } from "../config/permissions.js";
import { signAdminToken } from "../middleware/authAdmin.js";
import { revokeAllSessions, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { hashPassword, passwordProblem } from "../utils/passwords.js";
import { activeStatus, findAccountsByEmail, setAccountStatus, syncAccount } from "../utils/accounts.js";

const safeEqual = (first, second) => {
  const a = createHash("sha256").update(String(first)).digest();
  const b = createHash("sha256").update(String(second)).digest();
  return timingSafeEqual(a, b);
};

const publicAdmin = (admin) => ({
  _id: String(admin._id),
  name: admin.name,
  email: admin.email,
  role: admin.role,
  active: admin.active,
  lastLoginAt: admin.lastLoginAt || null,
  createdAt: admin.createdAt || null,
});

// The environment credentials (ADMIN_EMAIL / ADMIN_PASSWORD) are used only
// until the first administrator account exists: signing in with them then
// creates that account as super_admin. Afterwards they are ignored.
const bootstrapAdminFromEnvironment = async (email, password) => {
  const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD || "";
  if (
    !envEmail ||
    !envPassword ||
    email !== envEmail ||
    !safeEqual(password, envPassword) ||
    (await adminModel.exists({}))
  ) {
    return null;
  }
  try {
    return await adminModel.create({
      name: "Platform administrator",
      email: envEmail,
      password: await hashPassword(envPassword),
      // The environment password must be replaced at first sign-in.
      mustChangePassword: true,
      role: "super_admin",
      createdBy: "bootstrap:environment",
    });
  } catch (error) {
    // A concurrent first sign-in created it already.
    if (error.code === 11000) return adminModel.findOne({ email: envEmail });
    throw error;
  }
};

// API for the admin login
const loginAdmin = async (req, res) => {
  try {
    const email =
      typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const { password } = req.body;
    if (!email || typeof password !== "string" || !password) {
      return res.json({ success: false, message: "Invalid Credentials" });
    }

    let admin = await adminModel.findOne({ email });
    let bootstrapped = false;
    if (!admin) {
      admin = await bootstrapAdminFromEnvironment(email, password);
      bootstrapped = Boolean(admin);
    }
    const valid =
      admin &&
      admin.active &&
      (bootstrapped || (await bcrypt.compare(password, admin.password)));
    if (!valid) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "admin",
        targetId: admin?._id,
      });
      return res.json({ success: false, message: "Invalid Credentials" });
    }

    await adminModel.updateOne({ _id: admin._id }, { lastLoginAt: new Date() });
    await syncAccount({
      role: "admin",
      subjectId: admin._id,
      email: admin.email,
      status: "active",
      signedIn: true,
    });
    const token = await signAdminToken(req, admin);
    if (bootstrapped) {
      recordAudit(req, {
        actorRole: "system",
        action: "admin.bootstrap",
        targetType: "admin",
        targetId: admin._id,
      });
    }
    recordAudit(req, { actorRole: "admin", actorId: admin._id, action: "auth.login" });
    res.json({
      success: true,
      message: "Admin Logged in Successfully",
      token,
      mustChangePassword: Boolean(admin.mustChangePassword),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const logoutAdmin = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    recordAudit(req, { actorRole: "admin", actorId: req.admin.id, action: "auth.logout" });
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const getAdminMe = (req, res) => res.json({ success: true, admin: req.admin });

const listAdmins = async (req, res) => {
  try {
    const admins = await adminModel.find({}).select("-password").sort({ createdAt: 1 }).lean();
    res.json({ success: true, admins: admins.map(publicAdmin), roles: adminRoles });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const createAdmin = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (typeof name !== "string" || !name.trim() || !normalizedEmail || typeof password !== "string") {
      return res.status(400).json({ success: false, message: "Please Fill All Fields" });
    }
    if (!validator.isEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Please Enter a valid Email" });
    }
    const problem = passwordProblem(password, "admin");
    if (problem) {
      return res.status(400).json({ success: false, message: problem });
    }
    if (!adminRoles.includes(role)) {
      return res.status(400).json({ success: false, message: "Choose a valid administrator role" });
    }
    const admin = await adminModel.create({
      name: name.trim().slice(0, 120),
      email: normalizedEmail,
      password: await hashPassword(password),
      role,
      mustChangePassword: true,
      createdBy: req.admin.id,
    });
    await syncAccount({
      role: "admin",
      subjectId: admin._id,
      email: admin.email,
      status: "active",
    });
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "admin.create",
      targetType: "admin",
      targetId: admin._id,
      details: { role },
    });
    res.status(201).json({
      success: true,
      message: "Administrator account created",
      admin: publicAdmin(admin),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const updateAdmin = async (req, res) => {
  try {
    const { adminId, role, active } = req.body;
    if (typeof adminId !== "string" || !adminId) {
      return res.status(400).json({ success: false, message: "Choose an administrator" });
    }
    const update = {};
    if (role !== undefined) {
      if (!adminRoles.includes(role)) {
        return res.status(400).json({ success: false, message: "Choose a valid administrator role" });
      }
      update.role = role;
    }
    if (active !== undefined) {
      if (typeof active !== "boolean") {
        return res.status(400).json({ success: false, message: "Choose a valid account status" });
      }
      update.active = active;
    }
    if (!Object.keys(update).length) {
      return res.status(400).json({ success: false, message: "Nothing to update" });
    }
    if (adminId === req.admin.id) {
      return res.status(400).json({
        success: false,
        message: "You cannot change your own role or status",
      });
    }
    const target = await adminModel.findById(adminId).select("role active").lean();
    if (!target) {
      return res.status(404).json({ success: false, message: "Administrator not found" });
    }
    const removesSuperAdmin =
      target.role === "super_admin" &&
      target.active &&
      ((update.role && update.role !== "super_admin") || update.active === false);
    if (
      removesSuperAdmin &&
      (await adminModel.countDocuments({ role: "super_admin", active: true })) <= 1
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one active super administrator is required",
      });
    }
    const admin = await adminModel
      .findByIdAndUpdate(adminId, update, { new: true, runValidators: true })
      .select("-password")
      .lean();
    // Any change in privileges ends that administrator's existing sessions.
    await revokeAllSessions("admin", adminId, "privileges-changed");
    if (update.active !== undefined) {
      await setAccountStatus("admin", adminId, activeStatus(update.active));
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "admin.update",
      targetType: "admin",
      targetId: adminId,
      details: update,
    });
    res.json({ success: true, message: "Administrator updated", admin: publicAdmin(admin) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// Which sign-in identities use an email, across all roles (accounts registry).
// Query is validated by the route (validate({ query: accountLookupQuery })).
const lookupAccounts = async (req, res) => {
  try {
    const accounts = await findAccountsByEmail(req.validQuery.email);
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin.id,
      action: "accounts.lookup",
      details: { results: accounts.length },
    });
    res.json({
      success: true,
      accounts: accounts.map((account) => ({
        role: account.role,
        subjectId: account.subjectId,
        email: account.email,
        status: account.status,
        lastLoginAt: account.lastLoginAt || null,
        createdAt: account.createdAt || null,
      })),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const auditFilterFields =["action", "actorRole", "actorId", "targetType", "targetId", "outcome"];

const listAuditLogs = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const filter = {};
    for (const field of auditFilterFields) {
      if (typeof req.query[field] === "string" && req.query[field].trim()) {
        filter[field] = req.query[field].trim();
      }
    }
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
      return res.status(400).json({ success: false, message: "Enter valid dates" });
    }
    if (from || to) {
      filter.at = {};
      if (from) filter.at.$gte = from;
      if (to) filter.at.$lte = to;
    }
    const [entries, total] = await Promise.all([
      auditLogModel
        .find(filter)
        .sort({ at: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      auditLogModel.countDocuments(filter),
    ]);
    res.json({ success: true, entries, page, limit, total });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export {
  loginAdmin,
  logoutAdmin,
  getAdminMe,
  listAdmins,
  createAdmin,
  updateAdmin,
  listAuditLogs,
  lookupAccounts,
};
