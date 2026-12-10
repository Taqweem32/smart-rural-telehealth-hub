import adminModel from "../model/adminModel.js";
import { permissionsForAdminRole } from "../config/permissions.js";
import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  issueSessionToken,
  sendAuthFailure,
} from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { passwordChangeBlocked } from "../utils/passwords.js";

export const signAdminToken = (req, admin) =>
  issueSessionToken(req, {
    role: "admin",
    subjectId: admin._id,
    claims: { adminRole: admin.role },
  });

// Admin Authentication Middleware: valid session + active admin account.
// Sets req.admin = { id, role, permissions, name, email }.
const authAdmin = async (req, res, next) => {
  try {
    const { atoken } = req.headers;
    if (!atoken) {
      return sendAuthFailure(res, "Unauthorized Access denied", "AUTH_REQUIRED");
    }
    const decoded = verifyAccessToken(atoken);
    // Admin tokens must be session tokens; older credential-based admin
    // tokens are no longer accepted (admins simply sign in again).
    if (
      !decoded ||
      typeof decoded !== "object" ||
      decoded.role !== "admin" ||
      !decoded.id ||
      !decoded.sid
    ) {
      return sendAuthFailure(
        res,
        "Your session has expired. Please sign in again.",
        "SESSION_EXPIRED"
      );
    }
    await assertActiveSession(decoded, "admin");
    const admin = await adminModel
      .findOne({ _id: decoded.id, active: true })
      .select("name email role mustChangePassword")
      .lean();
    if (!admin) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Administrator account is inactive",
      });
    }
    req.admin = {
      id: String(admin._id),
      name: admin.name,
      email: admin.email,
      role: admin.role,
      permissions: permissionsForAdminRole(admin.role),
    };
    req.sessionId = decoded.sid;
    if (passwordChangeBlocked(req, res, admin)) return;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// Use after authAdmin: router.post(path, authAdmin, requirePermission("doctors:write"), handler)
export const requirePermission = (permission) => (req, res, next) => {
  if (req.admin?.permissions?.includes(permission)) return next();
  recordAudit(req, {
    actorRole: "admin",
    actorId: req.admin?.id,
    action: "authz.denied",
    outcome: "denied",
    details: { permission, path: req.originalUrl },
  });
  return res.status(403).json({
    success: false,
    code: "FORBIDDEN",
    message: "You do not have permission to perform this action",
  });
};

export default authAdmin;
