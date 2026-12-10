import appointmentModel from "../model/appointmentModel.js";
import doctorModel from "../model/doctorModel.js";
import { appointmentDurationMinutes } from "./appointmentSlots.js";
import jwt from "jsonwebtoken";
import { assertActiveSession, verifyAccessToken } from "./sessions.js";

const accessError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const authenticateMeetingParticipant = (credentials) => {
  const { token, dtoken } = credentials;
  const authToken = token || dtoken;
  if (!authToken) throw accessError("Authentication required", 401);

  const decoded = verifyAccessToken(authToken);
  if (!decoded?.id) throw accessError("Invalid participant token", 401);
  // Tokens without a role predate role claims and are still accepted.
  // A token minted for one role must not be presented as another.
  const expectedRole = dtoken ? "doctor" : "patient";
  if (
    decoded.role !== undefined &&
    !(decoded.role === expectedRole && !decoded.meetingScope)
  ) {
    throw accessError("Invalid participant token", 401);
  }
  if (decoded.meetingScope === "hub-patient") {
    if (!decoded.appointmentId || !decoded.hubId || dtoken) {
      throw accessError("Invalid hub patient meeting token", 401);
    }
    return {
      id: String(decoded.id),
      role: "patient",
      meetingScope: "hub-patient",
      appointmentId: String(decoded.appointmentId),
      hubId: String(decoded.hubId),
    };
  }
  return {
    id: String(decoded.id),
    role: dtoken ? "doctor" : "patient",
  };
};

// Full check used by HTTP routes and sockets: token claims plus the
// server-side session (appointment-scoped hub patient tokens are short-lived
// and have no session).
export const authenticateMeetingSession = async (credentials) => {
  const participant = authenticateMeetingParticipant(credentials);
  if (participant.meetingScope === "hub-patient") return participant;
  const decoded = jwt.decode(credentials.token || credentials.dtoken);
  await assertActiveSession(decoded, participant.role);
  return participant;
};

export const getMeetingAccess = async (
  appointmentId,
  participant,
  { requireJoinWindow = false } = {}
) => {
  if (!participant || !["patient", "doctor"].includes(participant.role)) {
    throw accessError("Unauthorized meeting participant", 403);
  }

  const appointment = await appointmentModel.findById(appointmentId);
  const isHubPatientToken =
    participant.meetingScope === "hub-patient" &&
    String(participant.appointmentId) === String(appointmentId) &&
    appointment?.bookingSource === "hub" &&
    String(appointment?.userId) === String(participant.id) &&
    String(appointment?.hubId) === participant.hubId;
  if (
    !appointment ||
    (participant.role === "patient" &&
      String(appointment.userId) !== participant.id &&
      !isHubPatientToken) ||
    (participant.meetingScope === "hub-patient" && !isHubPatientToken) ||
    (participant.role === "doctor" &&
      String(appointment.docId) !== participant.id)
  ) {
    throw accessError("Appointment not found", 404);
  }

  if (participant.role === "doctor") {
    const doctor = await doctorModel
      .findById(participant.id)
      .select("approvalStatus");
    if (
      !doctor ||
      doctor.approvalStatus === "pending" ||
      doctor.approvalStatus === "rejected"
    ) {
      throw accessError("Doctor account is not approved", 403);
    }
  }

  // In-person visits (Phase 4A) never open an online room.
  if (appointment.consultationType === "clinic") {
    throw accessError("In-clinic visits have no online meeting", 403);
  }
  if (appointment.meetingEndedAt) {
    throw accessError("This meeting has ended and cannot be rejoined", 403);
  }
  if (appointment.cancelled || appointment.isCompleted || appointment.noShow?.party) {
    throw accessError("This appointment is no longer active", 403);
  }
  if (appointment.approvalStatus !== "approved" || !appointment.payment) {
    throw accessError(
      "The doctor must approve the appointment and payment must be complete",
      403
    );
  }

  if (requireJoinWindow) {
    if (!appointment.scheduledAt) {
      throw accessError("This appointment has no scheduled meeting time", 403);
    }
    const now = Date.now();
    const start = new Date(appointment.scheduledAt).getTime();
    const earliestJoin = start - 10 * 60 * 1000;
    const meetingEnd = start + appointmentDurationMinutes * 60 * 1000;
    if (now < earliestJoin || now > meetingEnd) {
      throw accessError(
        "The meeting opens 10 minutes before the appointment and closes 30 minutes after it starts",
        403
      );
    }
  }

  return appointment;
};

export const getMeetingHistoryAccess = async (appointmentId, participant) => {
  if (!participant || !["patient", "doctor"].includes(participant.role)) {
    throw accessError("Unauthorized meeting participant", 403);
  }
  if (participant.meetingScope === "hub-patient") {
    throw accessError(
      "Visit history is not available through temporary hub access",
      403
    );
  }

  const appointment = await appointmentModel.findById(appointmentId);
  if (
    !appointment ||
    (participant.role === "patient" &&
      String(appointment.userId) !== participant.id) ||
    (participant.role === "doctor" &&
      String(appointment.docId) !== participant.id)
  ) {
    throw accessError("Appointment not found", 404);
  }

  if (participant.role === "doctor") {
    const doctor = await doctorModel
      .findById(participant.id)
      .select("approvalStatus");
    if (
      !doctor ||
      doctor.approvalStatus === "pending" ||
      doctor.approvalStatus === "rejected"
    ) {
      throw accessError("Doctor account is not approved", 403);
    }
  }

  return appointment;
};
