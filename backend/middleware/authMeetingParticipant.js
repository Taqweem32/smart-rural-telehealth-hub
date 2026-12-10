import { authenticateMeetingSession } from "../utils/meetingAccess.js";
import { authFailureFromError } from "../utils/sessions.js";

const authMeetingParticipant = async (req, res, next) => {
  try {
    req.meetingParticipant = await authenticateMeetingSession(req.headers);
    next();
  } catch (error) {
    if (authFailureFromError(res, error)) return;
    res
      .status(error.statusCode || 401)
      .json({ success: false, message: error.message });
  }
};

export default authMeetingParticipant;
