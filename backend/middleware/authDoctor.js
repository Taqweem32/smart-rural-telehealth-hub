import doctorModel from "../model/doctorModel.js";
import { passwordChangeBlocked } from "../utils/passwords.js";
import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  sendAuthFailure,
} from "../utils/sessions.js";

// Doctor Authentication Middleware
const authDoctor = async (req, res, next) => {
  try {
    const { dtoken } = req.headers;
    if (!dtoken) {
      return sendAuthFailure(res, "Unauthorized Access denied", "AUTH_REQUIRED");
    }
    const token_decode = verifyAccessToken(dtoken);
    // Legacy doctor tokens have no role; reject tokens minted for other roles.
    if (
      !token_decode ||
      typeof token_decode !== "object" ||
      !token_decode.id ||
      token_decode.meetingScope ||
      (token_decode.role !== undefined && token_decode.role !== "doctor")
    ) {
      return sendAuthFailure(res);
    }
    await assertActiveSession(token_decode, "doctor");
    const doctor = await doctorModel.findById(token_decode.id).select("approvalStatus mustChangePassword");
    if (!doctor || doctor.approvalStatus === "pending" || doctor.approvalStatus === "rejected") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Doctor account is not approved",
      });
    }
    req.doctorId = String(token_decode.id);
    req.sessionId = token_decode.sid;
    if (!req.body) req.body = {};
    req.body.docId = token_decode.id;
    if (passwordChangeBlocked(req, res, doctor)) return;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export default authDoctor;
