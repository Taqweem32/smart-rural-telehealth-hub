import bcrypt from "bcrypt";
import { recordAudit } from "./audit.js";
import { revokeOtherSessions } from "./sessions.js";

// Phase 8A: one password policy and one "change my password" flow for every
// role. bcrypt only uses the first 72 bytes of a password, so longer ones
// are refused instead of being silently cut.
export const maxPasswordBytes = 72;
export const minimumPasswordLength = { default: 8, admin: 12 };
export const bcryptRounds = 12;

const minimumFor = (role) => minimumPasswordLength[role] || minimumPasswordLength.default;

// Returns the user-facing problem with a new password, or "" when it is fine.
export const passwordProblem = (password, role = "patient") => {
  if (typeof password !== "string" || !password) return "Please Fill All Fields";
  if (password.length < minimumFor(role)) {
    return role === "admin"
      ? "Administrator passwords must be at least 12 characters long"
      : "Password should be at least 8 characters long";
  }
  if (Buffer.byteLength(password, "utf8") > maxPasswordBytes) return "Password is too long";
  if (!password.trim()) return "Password should be at least 8 characters long";
  return "";
};

export const hashPassword = (password) => bcrypt.hash(password, bcryptRounds);

// Accounts that must change their password (created or reset by an admin)
// may only reach these paths until they do.
const allowedWhileChangeRequired = ["/change-password", "/logout", "/me"];

export const passwordChangeBlocked = (req, res, account) => {
  if (!account?.mustChangePassword) return false;
  const path = String(req.originalUrl || req.url || "").split("?")[0];
  if (allowedWhileChangeRequired.some((suffix) => path.endsWith(suffix))) return false;
  res.status(403).json({
    success: false,
    code: "PASSWORD_CHANGE_REQUIRED",
    message: "Change your password to continue",
  });
  return true;
};

// Changes the signed-in account's own password. The update is guarded by the
// old hash, so two changes at once cannot both win. Every other session of
// the account is ended; the current one stays signed in.
export const changeOwnPassword = async ({
  req,
  model,
  role,
  subjectId,
  currentPassword,
  newPassword,
}) => {
  const fail = (status, message, extra = {}) => ({ status, body: { success: false, message, ...extra } });
  const account = await model.findById(subjectId).select("password");
  if (!account) return fail(404, "Account not found");
  if (!(await bcrypt.compare(String(currentPassword), account.password))) {
    recordAudit(req, {
      actorRole: role,
      actorId: subjectId,
      action: "auth.password-change",
      outcome: "failure",
      targetType: role,
      targetId: subjectId,
    });
    return fail(400, "Your current password is incorrect");
  }
  const problem = passwordProblem(newPassword, role);
  if (problem) return fail(400, problem);
  if (await bcrypt.compare(newPassword, account.password)) {
    return fail(400, "Choose a new password that is different from the current one");
  }
  const updated = await model.findOneAndUpdate(
    { _id: subjectId, password: account.password },
    {
      $set: { password: await hashPassword(newPassword), passwordChangedAt: new Date() },
      $unset: { mustChangePassword: 1 },
    },
    { new: true }
  );
  if (!updated) return fail(409, "Your password was changed elsewhere. Please sign in again.");
  await revokeOtherSessions(role, subjectId, req.sessionId, "password-changed");
  recordAudit(req, {
    actorRole: role,
    actorId: subjectId,
    action: "auth.password-change",
    targetType: role,
    targetId: subjectId,
  });
  return { status: 200, body: { success: true, message: "Password changed. Other devices were signed out." } };
};

// Express handler factory: `subject(req)` returns the signed-in account id.
export const changePasswordHandler = ({ model, role, subject }) => async (req, res) => {
  try {
    const { status, body } = await changeOwnPassword({
      req,
      model,
      role,
      subjectId: subject(req),
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });
    res.status(status).json(body);
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
