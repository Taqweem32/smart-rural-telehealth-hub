import appointmentModel from "../model/appointmentModel.js";
import hubVisitModel from "../model/hubVisitModel.js";

// Phase 5A: applies one hub visit operation. The hub desk sends the same
// operation whether it is online or replaying its offline queue, so this is
// the only write path for hub visits.
//
// Rules that keep sync safe:
// - Each operation id is applied at most once (`appliedOps` guard in the same
//   atomic update). A replay returns the current visit with `duplicate: true`.
// - Every update is a single findOneAndUpdate with state guards; nothing is
//   read and then written without a guard.
// - History edits carry the version they were based on; a stale edit is
//   refused as a conflict instead of overwriting newer data.
// - Nothing can change after discharge.

export const clinicalStaffRoles = ["nurse", "health-worker"];
export const maxOpsPerVisit = 200;
const hourMs = 60 * 60 * 1000;
// Check-in must happen on the visit day: within 12 hours of the start.
export const checkInWindowMs = 12 * hourMs;
// Offline queues may hold an operation for a while, but not forever, and a
// device clock may not claim the future.
const maxOpAgeMs = 7 * 24 * hourMs;
const maxClockSkewMs = 5 * 60 * 1000;

const successMessages = {
  "check-in": "Patient checked in",
  vitals: "Vitals saved",
  history: "Patient-reported history saved",
  "ready-for-doctor": "The doctor can see that the patient is ready",
  discharge: "Patient discharged from the hub",
};

export const publicVisit = (visit) => {
  if (!visit) return null;
  const plain = typeof visit.toObject === "function" ? visit.toObject() : { ...visit };
  delete plain.appliedOps;
  delete plain.__v;
  return plain;
};

const failure = (status, message, extra = {}) => ({
  ok: false,
  status,
  body: { success: false, message, ...extra },
});

const staffStamp = (staff) => ({ staffId: staff._id, name: staff.name });

const buildChange = (op, staff, now) => {
  const by = staffStamp(staff);
  const occurredAt = new Date(op.occurredAt);
  switch (op.type) {
    case "check-in":
      return {
        filter: { "checkIn.at": { $exists: false } },
        update: {
          $set: {
            checkIn: { at: occurredAt, by },
            identity: { method: op.data.identityMethod, at: occurredAt, by },
          },
        },
      };
    case "vitals": {
      const reading = { opId: op.opId, measuredAt: occurredAt, receivedAt: now, recordedBy: by };
      for (const [key, value] of Object.entries(op.data)) {
        if (value !== undefined) reading[key] = value;
      }
      return {
        filter: { "checkIn.at": { $exists: true } },
        update: { $push: { vitals: reading } },
      };
    }
    case "history":
      return {
        filter: { "checkIn.at": { $exists: true }, historyVersion: op.baseVersion },
        update: {
          $inc: { historyVersion: 1 },
          $set: {
            "history.allergies": op.data.allergies,
            "history.currentMedicines": op.data.currentMedicines,
            "history.knownConditions": op.data.knownConditions,
            "history.reasonForVisit": op.data.reasonForVisit,
            "history.updatedAt": occurredAt,
            "history.updatedBy": by,
          },
        },
      };
    case "ready-for-doctor":
      return {
        filter: { "checkIn.at": { $exists: true }, "readyForDoctor.at": { $exists: false } },
        update: { $set: { readyForDoctor: { at: occurredAt, by } } },
      };
    case "discharge":
      return {
        filter: { "checkIn.at": { $exists: true } },
        update: {
          $set: {
            discharge: { at: occurredAt, by, outcome: op.data.outcome, note: op.data.note },
          },
        },
      };
    default:
      return null;
  }
};

// Explains why a guarded update matched nothing, from the visit as it is now.
const explainRefusal = (op, visit) => {
  const current = publicVisit(visit);
  if (visit?.appliedOps?.includes(op.opId)) return null;
  if (visit?.discharge?.at) {
    return failure(409, "This hub visit has already been discharged", { conflict: true, visit: current });
  }
  if ((visit?.appliedOps?.length || 0) >= maxOpsPerVisit) {
    return failure(409, "This hub visit has reached its change limit", { conflict: true, visit: current });
  }
  if (op.type === "check-in") {
    return failure(409, "The patient is already checked in", { conflict: true, visit: current });
  }
  if (!visit?.checkIn?.at) {
    return failure(409, "Check the patient in first", { conflict: true, visit: current });
  }
  if (op.type === "history") {
    return failure(
      409,
      "Someone else changed this record. Review the latest version and try again.",
      { conflict: true, visit: current }
    );
  }
  if (op.type === "ready-for-doctor") {
    return failure(409, "The doctor was already told the patient is ready", {
      conflict: true,
      visit: current,
    });
  }
  return failure(409, "This hub visit changed. Refresh and try again.", { conflict: true, visit: current });
};

export const applyHubVisitOp = async ({ op, hub, staff, now = new Date() }) => {
  const occurredAt = new Date(op.occurredAt).getTime();
  if (occurredAt > now.getTime() + maxClockSkewMs || occurredAt < now.getTime() - maxOpAgeMs) {
    return failure(400, "This change is too old or its time is wrong. Check the device clock.");
  }
  if (["vitals", "history"].includes(op.type) && !clinicalStaffRoles.includes(staff.staffRole)) {
    return failure(403, "Only a nurse or health worker can record vitals and history");
  }

  const appointment = await appointmentModel
    .findOne({ _id: op.appointmentId, hubId: String(hub._id), bookingSource: "hub" })
    .select("cancelled isCompleted approvalStatus payment scheduledAt attendance")
    .lean();
  if (!appointment) {
    return failure(404, "Active appointment for this hub was not found");
  }

  const existing = await hubVisitModel.findOne({ appointmentId: op.appointmentId }).lean();
  if (existing?.appliedOps?.includes(op.opId)) {
    return {
      ok: true,
      status: 200,
      body: { success: true, message: successMessages[op.type], duplicate: true, visit: publicVisit(existing) },
    };
  }

  if (appointment.cancelled) {
    return failure(409, "This appointment was cancelled, so the hub visit cannot change");
  }
  if (op.type === "check-in") {
    if (appointment.approvalStatus !== "approved") {
      return failure(409, "The doctor must approve the appointment before check-in");
    }
    const start = appointment.scheduledAt ? new Date(appointment.scheduledAt).getTime() : NaN;
    if (!Number.isFinite(start) || Math.abs(occurredAt - start) > checkInWindowMs) {
      return failure(409, "Patients can be checked in only on the day of their appointment");
    }
  }
  if (
    op.type === "discharge" &&
    op.data.outcome === "seen-by-doctor" &&
    !appointment.isCompleted &&
    !appointment.attendance?.doctorJoinedAt
  ) {
    return failure(409, "The doctor has not joined this visit yet");
  }

  if (!existing) {
    try {
      await hubVisitModel.create({ appointmentId: op.appointmentId, hubId: hub._id });
    } catch (error) {
      // Another device created it first; the guarded update below still applies.
      if (error?.code !== 11000) throw error;
    }
  }

  const change = buildChange(op, staff, now);
  const visit = await hubVisitModel.findOneAndUpdate(
    {
      appointmentId: op.appointmentId,
      appliedOps: { $ne: op.opId },
      [`appliedOps.${maxOpsPerVisit - 1}`]: { $exists: false },
      "discharge.at": { $exists: false },
      ...change.filter,
    },
    {
      ...change.update,
      $push: { ...(change.update.$push || {}), appliedOps: op.opId },
      $inc: { ...(change.update.$inc || {}), version: 1 },
    },
    { new: true }
  );
  if (visit) {
    return {
      ok: true,
      status: 200,
      body: { success: true, message: successMessages[op.type], visit: publicVisit(visit) },
    };
  }

  const latest = await hubVisitModel.findOne({ appointmentId: op.appointmentId }).lean();
  const refusal = explainRefusal(op, latest);
  if (refusal) return refusal;
  // The same operation landed between our reads (two tabs replaying at once).
  return {
    ok: true,
    status: 200,
    body: { success: true, message: successMessages[op.type], duplicate: true, visit: publicVisit(latest) },
  };
};
