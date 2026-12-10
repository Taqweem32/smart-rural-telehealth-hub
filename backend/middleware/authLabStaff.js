import labStaffModel from "../model/labStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { passwordChangeBlocked } from "../utils/passwords.js";
import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  sendAuthFailure,
} from "../utils/sessions.js";

// Phase 6A: laboratory staff send their token in the `ltoken` header. The
// account and its laboratory (an active "lab" provider) must both be active.
const authLabStaff = async (req, res, next) => {
  const { ltoken } = req.headers;
  if (!ltoken) {
    return sendAuthFailure(res, "Laboratory staff authentication required", "AUTH_REQUIRED");
  }
  let decoded;
  try {
    decoded = verifyAccessToken(ltoken);
  } catch (error) {
    return authFailureFromError(res, error) || sendAuthFailure(res);
  }
  if (decoded.role !== "lab-staff" || !decoded.id) {
    return sendAuthFailure(res, "Invalid laboratory staff token");
  }
  try {
    await assertActiveSession(decoded, "lab-staff");
    const staff = await labStaffModel
      .findOne({ _id: decoded.id, active: true })
      .select("providerId name email labRole mustChangePassword")
      .lean();
    if (!staff) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Laboratory staff account is inactive",
      });
    }
    const lab = await serviceProviderModel
      .findOne({ _id: staff.providerId, type: "lab", active: true })
      .lean();
    if (!lab) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "This laboratory is inactive",
      });
    }
    req.labStaff = staff;
    req.lab = lab;
    req.sessionId = decoded.sid;
    if (passwordChangeBlocked(req, res, staff)) return;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// Only these lab roles may continue.
export const requireLabRole =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.labStaff?.labRole)
      ? next()
      : res.status(403).json({
          success: false,
          code: "FORBIDDEN",
          message: "Your laboratory role cannot do this",
        });

export default authLabStaff;
