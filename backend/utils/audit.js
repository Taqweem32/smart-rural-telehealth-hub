import mongoose from "mongoose";
import auditLogModel from "../model/auditLogModel.js";

// Detail values are kept small and must never contain passwords, tokens or
// clinical content — only identifiers and short descriptors.
const sanitizeDetails = (details = {}) =>
  Object.fromEntries(
    Object.entries(details)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [
        key,
        typeof value === "string" ? value.slice(0, 200) : value,
      ])
  );

// Writes an audit entry without delaying or failing the user's request.
// Returns the pending write so tests (and callers that must be sure) can await it.
export const recordAudit = (
  req,
  { actorRole, actorId = "", action, outcome = "success", targetType = "", targetId = "", details }
) => {
  if (mongoose.connection.readyState !== 1 && !recordAudit.allowWithoutConnection) {
    return Promise.resolve(null);
  }
  return auditLogModel
    .create({
      actorRole,
      actorId: String(actorId || ""),
      action,
      outcome,
      targetType,
      targetId: String(targetId || ""),
      ip: String(req?.ip || "").slice(0, 64),
      userAgent: String(req?.headers?.["user-agent"] || "").slice(0, 300),
      details: sanitizeDetails(details),
    })
    .catch((error) => {
      console.error("Audit log write failed:", error.message);
      return null;
    });
};

// Test hook: lets tests record audits against stubbed models without a database.
recordAudit.allowWithoutConnection = false;
