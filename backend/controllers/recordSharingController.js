import { createHash } from "node:crypto";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import recordShareModel from "../model/recordShareModel.js";
import { recordAudit } from "../utils/audit.js";
import { notifyDoctorAboutAppointment } from "../utils/notifications.js";
import {
  appointmentAllowsSharing,
  maxSharedRecords,
  shareDayChoices,
  shareExpiry,
  shareForPatient,
  shareStatus,
  shareableRecordForPatient,
  sharedRecordForDoctor,
  subjectKey,
} from "../utils/recordSharing.js";

// Phase 8C: a patient shares chosen earlier visit records (written by other
// doctors) with the doctor of one of their appointments, for a limited time.
// Without this consent a doctor sees only records they wrote themselves
// (getPatientSummaryForDoctor). Every grant, stop and view is audited with
// ids and counts only.

const isObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value));

const fail = (res, status, message) => res.status(status).json({ success: false, message });

const serverError = (res, error) => {
  console.error(error);
  return fail(res, 500, "An unexpected server error occurred");
};

const audit = (req, actorRole, actorId, action, outcome, appointmentId, details) =>
  recordAudit(req, {
    actorRole,
    actorId,
    action,
    outcome,
    targetType: "appointment",
    targetId: appointmentId,
    details,
  });

const appointmentFields = "userId docId docData patientProfile userData cancelled approvalStatus scheduledAt timeZone slotDate";

const ownAppointment = (userId, appointmentId) =>
  appointmentModel.findOne({ _id: appointmentId, userId: String(userId) }).select(appointmentFields).lean();

// The patient's records that may be shared through this appointment: written
// by another doctor, for the same person, from their own visits.
const shareableRecords = async (userId, appointment, onlyIds) => {
  const query = {
    patientId: String(userId),
    doctorId: { $ne: String(appointment.docId) },
    appointmentId: { $ne: appointment._id },
    ...(onlyIds ? { _id: { $in: onlyIds } } : {}),
  };
  const records = await clinicalRecordModel
    .find(query)
    .select("appointmentId diagnosis medications labTests createdAt")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  if (!records.length) return [];
  const visits = await appointmentModel
    .find({ _id: { $in: records.map((record) => record.appointmentId) }, userId: String(userId) })
    .select("docData.name docData.speciality slotDate scheduledAt patientProfile")
    .lean();
  const person = subjectKey(appointment);
  const byId = new Map(
    visits.filter((visit) => subjectKey(visit) === person).map((visit) => [String(visit._id), visit])
  );
  return records
    .filter((record) => byId.has(String(record.appointmentId)))
    .map((record) => ({ record, appointment: byId.get(String(record.appointmentId)) }));
};

// GET /api/user/record-sharing
export const listMyRecordShares = async (req, res) => {
  try {
    const shares = await recordShareModel
      .find({ userId: String(req.userId) })
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();
    const now = new Date();
    res.json({ success: true, shares: shares.map((share) => shareForPatient(share, now)) });
  } catch (error) {
    serverError(res, error);
  }
};

// GET /api/user/record-sharing/:appointmentId
export const getRecordSharingOptions = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const appointment = isObjectId(appointmentId) ? await ownAppointment(req.userId, appointmentId) : null;
    if (!appointment) return fail(res, 404, "Appointment not found");
    const [choices, share] = await Promise.all([
      shareableRecords(req.userId, appointment),
      recordShareModel.findOne({ appointmentId: appointment._id, userId: String(req.userId) }).lean(),
    ]);
    res.json({
      success: true,
      canShare: appointmentAllowsSharing(appointment),
      doctorName: appointment.docData?.name || "",
      patientName: appointment.patientProfile?.kind === "dependent" ? appointment.patientProfile.name || "" : "",
      dayChoices: shareDayChoices,
      maxRecords: maxSharedRecords,
      records: choices.map(({ record, appointment: visit }) => shareableRecordForPatient(record, visit)),
      share: share ? shareForPatient(share) : null,
    });
  } catch (error) {
    serverError(res, error);
  }
};

// POST /api/user/record-sharing { appointmentId, recordIds, days }
// Shares (or changes the shared set and end date). Body checked by
// recordShareBody.
export const saveRecordShare = async (req, res) => {
  const { appointmentId, recordIds, days } = req.body;
  try {
    const appointment = await ownAppointment(req.userId, appointmentId);
    if (!appointment) return fail(res, 404, "Appointment not found");
    if (!appointmentAllowsSharing(appointment)) {
      audit(req, "patient", req.userId, "record-share.grant", "denied", appointmentId);
      return fail(res, 409, "Records cannot be shared for a cancelled or declined visit");
    }
    const allowed = await shareableRecords(req.userId, appointment, recordIds);
    if (allowed.length !== recordIds.length) {
      audit(req, "patient", req.userId, "record-share.grant", "denied", appointmentId);
      return fail(res, 400, "Choose records from this person's own visits");
    }

    const now = new Date();
    const expiresAt = shareExpiry(days, now);
    const share = await recordShareModel.findOneAndUpdate(
      { appointmentId: appointment._id, userId: String(req.userId) },
      {
        $set: {
          doctorId: String(appointment.docId),
          doctorName: appointment.docData?.name || "",
          patient: {
            kind: appointment.patientProfile?.kind === "dependent" ? "dependent" : "self",
            ...(appointment.patientProfile?.kind === "dependent"
              ? { dependentId: String(appointment.patientProfile.dependentId || "") }
              : {}),
            name:
              appointment.patientProfile?.kind === "dependent"
                ? appointment.patientProfile.name || ""
                : appointment.userData?.name || "",
          },
          recordIds,
          expiresAt,
        },
        $unset: { revokedAt: "" },
        $push: {
          history: { $each: [{ action: "shared", at: now, recordCount: recordIds.length, expiresAt }], $slice: -100 },
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    audit(req, "patient", req.userId, "record-share.grant", "success", appointment._id, {
      records: recordIds.length,
      days,
    });
    // The doctor is told records were shared (no record content). A repeat
    // of the same choice the same day is not notified twice.
    const choice = createHash("sha256")
      .update(`${[...recordIds].sort().join(",")}:${days}:${now.toISOString().slice(0, 10)}`)
      .digest("hex")
      .slice(0, 16);
    notifyDoctorAboutAppointment(appointment, "records-shared", {}, `records-shared:${appointment._id}:${choice}`);
    res.json({ success: true, message: "Records shared with the doctor", share: shareForPatient(share, now) });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "Appointment not found");
    serverError(res, error);
  }
};

// POST /api/user/record-sharing/revoke { appointmentId }
export const revokeRecordShare = async (req, res) => {
  const { appointmentId } = req.body;
  try {
    const now = new Date();
    const share = await recordShareModel.findOneAndUpdate(
      { appointmentId, userId: String(req.userId), revokedAt: { $exists: false } },
      {
        $set: { revokedAt: now },
        $push: { history: { $each: [{ action: "revoked", at: now, recordCount: 0 }], $slice: -100 } },
      },
      { new: true }
    );
    if (!share) return fail(res, 404, "This visit has no active record sharing");
    audit(req, "patient", req.userId, "record-share.revoke", "success", appointmentId);
    res.json({ success: true, message: "Sharing stopped", share: shareForPatient(share, now) });
  } catch (error) {
    serverError(res, error);
  }
};

// GET /api/doctor/shared-records/:appointmentId
// The records this appointment's patient chose to share with this doctor,
// while the consent is active. Read-only.
export const getSharedRecordsForDoctor = async (req, res) => {
  const doctorId = String(req.doctorId);
  const { appointmentId } = req.params;
  try {
    const appointment = isObjectId(appointmentId)
      ? await appointmentModel.findById(appointmentId).select(appointmentFields).lean()
      : null;
    if (!appointment || String(appointment.docId) !== doctorId || !appointmentAllowsSharing(appointment)) {
      audit(req, "doctor", doctorId, "record-share.view", "denied", appointmentId);
      return fail(res, 404, "Appointment not found");
    }
    const share = await recordShareModel
      .findOne({ appointmentId: appointment._id, doctorId })
      .lean();
    const now = new Date();
    if (shareStatus(share, now) !== "active") {
      return res.json({ success: true, shared: false, records: [] });
    }
    const records = await clinicalRecordModel
      .find({ _id: { $in: share.recordIds }, patientId: share.userId })
      .select("appointmentId diagnosis notes medications labTests followUp version updatedAt")
      .lean();
    const visits = records.length
      ? await appointmentModel
          .find({ _id: { $in: records.map((record) => record.appointmentId) }, userId: share.userId })
          .select("docData.name docData.speciality slotDate scheduledAt patientProfile")
          .lean()
      : [];
    const person = subjectKey(appointment);
    const byId = new Map(
      visits.filter((visit) => subjectKey(visit) === person).map((visit) => [String(visit._id), visit])
    );
    const shared = records
      .filter((record) => byId.has(String(record.appointmentId)))
      .map((record) => sharedRecordForDoctor(record, byId.get(String(record.appointmentId))))
      .sort((a, b) => new Date(b.visitDate || 0) - new Date(a.visitDate || 0));

    await recordShareModel.updateOne(
      { _id: share._id, revokedAt: { $exists: false } },
      { $inc: { "views.count": 1 }, $set: { "views.lastViewedAt": now } }
    );
    audit(req, "doctor", doctorId, "record-share.view", "success", appointment._id, { records: shared.length });
    res.json({ success: true, shared: true, expiresAt: share.expiresAt, records: shared });
  } catch (error) {
    serverError(res, error);
  }
};
