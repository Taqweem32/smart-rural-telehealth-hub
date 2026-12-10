import hubStaffModel from "../model/hubStaffModel.js";
import hubModel from "../model/hubModel.js";
import { passwordChangeBlocked } from "../utils/passwords.js";
import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  sendAuthFailure,
} from "../utils/sessions.js";

const authHubStaff = async (req, res, next) => {
  const { htoken } = req.headers;
  if (!htoken) {
    return sendAuthFailure(res, "Hub staff authentication required", "AUTH_REQUIRED");
  }
  let decoded;
  try {
    decoded = verifyAccessToken(htoken);
  } catch (error) {
    return authFailureFromError(res, error) || sendAuthFailure(res);
  }
  if (decoded.role !== "hub-staff" || !decoded.id) {
    return sendAuthFailure(res, "Invalid hub staff token");
  }
  try {
    await assertActiveSession(decoded, "hub-staff");
    const staff = await hubStaffModel
      .findOne({ _id: decoded.id, active: true })
      .select("hubId name email staffRole mustChangePassword");
    if (!staff) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Hub staff account is inactive",
      });
    }
    const hub = await hubModel.findOne({
      _id: staff.hubId,
      active: true,
    });
    if (!hub) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "This hub is inactive",
      });
    }
    req.hubStaff = staff;
    req.hub = hub;
    req.sessionId = decoded.sid;
    if (!req.body) req.body = {};
    req.body.hubStaffId = String(staff._id);
    req.body.hubId = String(staff.hubId);
    if (passwordChangeBlocked(req, res, staff)) return;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export default authHubStaff;
