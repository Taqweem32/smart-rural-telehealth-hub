import {
  assertActiveSession,
  verifyAccessToken,
  authFailureFromError,
  sendAuthFailure,
} from "../utils/sessions.js";

// Patient tokens carry role "patient". Tokens issued before roles were added
// carry only an id (see legacyTokensAccepted). Any token minted for another
// role (doctor, admin, hub staff) or a temporary appointment-scoped hub
// meeting token is rejected, so it cannot be replayed against patient routes.
export const isPatientAccountToken = (decoded) =>
  Boolean(decoded) &&
  typeof decoded === "object" &&
  Boolean(decoded.id) &&
  !decoded.meetingScope &&
  (decoded.role === undefined || decoded.role === "patient");

// User Authentication Middleware
const authUser = async (req, res, next) => {
  try {
    const { token } = req.headers;
    if (!token) {
      return sendAuthFailure(res, "Unauthorized Access denied", "AUTH_REQUIRED");
    }
    const token_decode = verifyAccessToken(token);
    if (!isPatientAccountToken(token_decode)) {
      return sendAuthFailure(res);
    }
    await assertActiveSession(token_decode, "patient");
    req.userId = String(token_decode.id);
    req.sessionId = token_decode.sid;
    if (!req.body) req.body = {};
    req.body.userId = req.userId;
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export default authUser;
