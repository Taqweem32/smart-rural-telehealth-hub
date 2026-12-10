import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import sessionModel from "../model/sessionModel.js";

const hours = (value) => value * 60 * 60 * 1000;

// Default lifetimes; each can be overridden with an environment variable
// holding a number of hours (e.g. SESSION_HOURS_PATIENT=72).
const defaultLifetimeHours = {
  patient: 24 * 7,
  doctor: 12,
  admin: 8,
  "hub-staff": 12,
  "lab-staff": 12,
  "pharmacy-staff": 12,
};

export const sessionLifetimeMs = (role) => {
  const configured = Number(
    process.env[`SESSION_HOURS_${role.toUpperCase().replace("-", "_")}`]
  );
  return hours(
    Number.isFinite(configured) && configured > 0
      ? configured
      : defaultLifetimeHours[role]
  );
};

// Tokens issued before server-side sessions existed have no `sid` and no
// expiry. They are accepted outside production so existing development
// logins keep working; in production they are rejected (users sign in once
// more) unless ACCEPT_LEGACY_TOKENS=true is set during a transition.
export const legacyTokensAccepted = () => {
  const setting = process.env.ACCEPT_LEGACY_TOKENS;
  if (setting === "true") return true;
  if (setting === "false") return false;
  return process.env.NODE_ENV !== "production";
};

const requestDetails = (req) => ({
  ip: String(req?.ip || "").slice(0, 64),
  userAgent: String(req?.headers?.["user-agent"] || "").slice(0, 300),
});

export const issueSessionToken = async (
  req,
  { role, subjectId, claims = {} }
) => {
  const lifetime = sessionLifetimeMs(role);
  const sessionId = randomUUID();
  await sessionModel.create({
    sessionId,
    role,
    subjectId: String(subjectId),
    expiresAt: new Date(Date.now() + lifetime),
    ...requestDetails(req),
  });
  return jwt.sign(
    { ...claims, id: String(subjectId), role, sid: sessionId },
    process.env.JWT_SECRET,
    { expiresIn: Math.floor(lifetime / 1000) }
  );
};

// Every token is HS256 with JWT_SECRET; pinning the algorithm means a token
// signed any other way is refused, whatever its header says.
export const tokenAlgorithms = ["HS256"];
export const verifyAccessToken = (token) =>
  jwt.verify(token, process.env.JWT_SECRET, { algorithms: tokenAlgorithms });

export class SessionError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
    this.statusCode = 401;
  }
}

// Verifies the server-side half of a decoded token. Throws SessionError.
export const assertActiveSession = async (decoded, expectedRole) => {
  if (!decoded?.sid) {
    if (legacyTokensAccepted()) return null;
    throw new SessionError(
      "Your session has expired. Please sign in again.",
      "SESSION_EXPIRED"
    );
  }
  const session = await sessionModel
    .findOne({ sessionId: String(decoded.sid) })
    .lean();
  if (
    !session ||
    session.revokedAt ||
    new Date(session.expiresAt).getTime() <= Date.now() ||
    session.role !== expectedRole ||
    session.subjectId !== String(decoded.id)
  ) {
    throw new SessionError(
      "Your session has expired. Please sign in again.",
      "SESSION_EXPIRED"
    );
  }
  return session;
};

export const revokeSession = async (sessionId, reason = "logout") => {
  if (!sessionId) return;
  await sessionModel.updateOne(
    { sessionId: String(sessionId), revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
};

export const revokeAllSessions = async (role, subjectId, reason) => {
  await sessionModel.updateMany(
    { role, subjectId: String(subjectId), revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
};

// After a password change: end every session of the account except this one.
export const revokeOtherSessions = async (role, subjectId, keepSessionId, reason) => {
  await sessionModel.updateMany(
    {
      role,
      subjectId: String(subjectId),
      revokedAt: { $exists: false },
      ...(keepSessionId ? { sessionId: { $ne: String(keepSessionId) } } : {}),
    },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
};

// Shape of every authentication failure response: HTTP 401 plus a code the
// web apps use to clear a dead token and return to sign-in.
export const sendAuthFailure = (
  res,
  message = "Unauthorized Access denied",
  code = "AUTH_INVALID"
) => res.status(401).json({ success: false, code, message });

export const authFailureFromError = (res, error) => {
  if (error instanceof SessionError) {
    return sendAuthFailure(res, error.message, error.code);
  }
  if (error?.name === "TokenExpiredError") {
    return sendAuthFailure(
      res,
      "Your session has expired. Please sign in again.",
      "SESSION_EXPIRED"
    );
  }
  if (error?.name === "JsonWebTokenError" || error?.name === "NotBeforeError") {
    return sendAuthFailure(res);
  }
  return null;
};
