import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { passwordChangeBlocked } from "../utils/passwords.js";
import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  sendAuthFailure,
} from "../utils/sessions.js";

// Phase 6B: pharmacy staff send their token in the `phtoken` header. The
// account and its pharmacy (an active "pharmacy" provider) must both be active.
const authPharmacyStaff = async (req, res, next) => {
  const { phtoken } = req.headers;
  if (!phtoken) {
    return sendAuthFailure(res, "Pharmacy staff authentication required", "AUTH_REQUIRED");
  }
  let decoded;
  try {
    decoded = verifyAccessToken(phtoken);
  } catch (error) {
    return authFailureFromError(res, error) || sendAuthFailure(res);
  }
  if (decoded.role !== "pharmacy-staff" || !decoded.id) {
    return sendAuthFailure(res, "Invalid pharmacy staff token");
  }
  try {
    await assertActiveSession(decoded, "pharmacy-staff");
    const staff = await pharmacyStaffModel
      .findOne({ _id: decoded.id, active: true })
      .select("providerId name email pharmacyRole mustChangePassword")
      .lean();
    if (!staff) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Pharmacy staff account is inactive",
      });
    }
    const pharmacy = await serviceProviderModel
      .findOne({ _id: staff.providerId, type: "pharmacy", active: true })
      .lean();
    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "This pharmacy is inactive",
      });
    }
    req.pharmacyStaff = staff;
    req.pharmacy = pharmacy;
    req.sessionId = decoded.sid;
    if (passwordChangeBlocked(req, res, staff)) return;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

// Only these pharmacy roles may continue.
export const requirePharmacyRole =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.pharmacyStaff?.pharmacyRole)
      ? next()
      : res.status(403).json({
          success: false,
          code: "FORBIDDEN",
          message: "Your pharmacy role cannot do this",
        });

export default authPharmacyStaff;
