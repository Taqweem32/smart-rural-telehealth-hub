import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import clinicalRecordRevisionModel from "../model/clinicalRecordRevisionModel.js";
import { recordAudit } from "../utils/audit.js";
import { notifyPatientAboutAppointment } from "../utils/notifications.js";

// Every read or write of a clinical record (and every refused attempt) is
// written to the audit trail. Only ids and counts are logged, never content.
const auditClinical = (req, actorRole, actorId, action, outcome, appointmentId, details) =>
  recordAudit(req, {
    actorRole,
    actorId,
    action,
    outcome,
    targetType: "appointment",
    targetId: appointmentId,
    details,
  });

const recordError = (res, status, message) =>
  res.status(status).json({ success: false, message });

const recordChangedMessage = "This visit record was changed elsewhere. Reload it and try again.";

// The content of a record version, as kept in clinicalrecordrevisions.
const revisionOf = (record, version, replacedBy) => ({
  recordId: record._id,
  appointmentId: record.appointmentId,
  doctorId: String(record.doctorId),
  version,
  writtenAt: record.updatedAt || record.createdAt,
  replacedAt: new Date(),
  replacedBy: String(replacedBy),
  diagnosis: record.diagnosis || "",
  notes: record.notes || "",
  medications: record.medications || [],
  labTests: record.labTests || [],
  ...(record.followUp?.inDays ? { followUp: record.followUp } : {}),
});

// GET /api/doctor/clinical-record/:appointmentId/history
// The earlier versions of this visit's record, for the doctor of the visit.
const getClinicalRecordHistory = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const appointment = /^[a-f\d]{24}$/i.test(String(appointmentId))
      ? await appointmentModel.findById(appointmentId)
      : null;
    if (!appointment || String(appointment.docId) !== String(req.doctorId)) {
      auditClinical(req, "doctor", req.doctorId, "clinical-record.history", "denied", appointmentId);
      return recordError(res, 404, "Appointment not found");
    }
    const revisions = await clinicalRecordRevisionModel
      .find({ appointmentId: appointment._id })
      .select("-_id version writtenAt replacedAt diagnosis notes medications labTests followUp")
      .sort({ version: -1 })
      .limit(50)
      .lean();
    auditClinical(req, "doctor", req.doctorId, "clinical-record.history", "success", appointment._id);
    return res.json({ success: true, revisions });
  } catch (error) {
    console.error(error);
    return recordError(res, 500, "An unexpected server error occurred");
  }
};

const getPatientClinicalRecord = async (req, res) => {
  try {
    const appointment = await appointmentModel.findById(
      req.params.appointmentId
    );
    if (!appointment || String(appointment.userId) !== String(req.body.userId)) {
      auditClinical(req, "patient", req.body.userId, "clinical-record.read", "denied", req.params.appointmentId);
      return recordError(res, 404, "Appointment not found");
    }
    const record = await clinicalRecordModel.findOne({
      appointmentId: appointment._id,
    });
    auditClinical(req, "patient", req.body.userId, "clinical-record.read", "success", appointment._id);
    return res.json({ success: true, record });
  } catch (error) {
    console.error(error);
    return recordError(res, 500, error.message);
  }
};

const getDoctorClinicalRecord = async (req, res) => {
  try {
    const appointment = await appointmentModel.findById(
      req.params.appointmentId
    );
    if (!appointment || String(appointment.docId) !== String(req.body.docId)) {
      auditClinical(req, "doctor", req.body.docId, "clinical-record.read", "denied", req.params.appointmentId);
      return recordError(res, 404, "Appointment not found");
    }
    const record = await clinicalRecordModel.findOne({
      appointmentId: appointment._id,
    });
    auditClinical(req, "doctor", req.body.docId, "clinical-record.read", "success", appointment._id);
    return res.json({
      success: true,
      record,
      appointment: {
        patientName:
          appointment.patientProfile?.kind === "dependent"
            ? appointment.patientProfile.name || ""
            : appointment.userData?.name || "",
        slotDate: appointment.slotDate,
        slotTime: appointment.slotTime,
      },
    });
  } catch (error) {
    console.error(error);
    return recordError(res, 500, error.message);
  }
};

const normalizeClinicalRecord = (body) => {
  const diagnosis = typeof body.diagnosis === "string" ? body.diagnosis.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const medications = body.medications;
  const labTests = body.labTests;
  if (
    !Array.isArray(medications) ||
    !Array.isArray(labTests) ||
    medications.length > 30 ||
    labTests.length > 40 ||
    (!diagnosis && !notes && !medications.length && !labTests.length)
  ) {
    return { error: "Enter a diagnosis, note, medication, or lab test" };
  }

  const normalizedMedications = [];
  for (const medication of medications) {
    if (
      typeof medication?.name !== "string" ||
      !medication.name.trim() ||
      typeof medication.dosage !== "string" ||
      !medication.dosage.trim() ||
      typeof medication.frequency !== "string" ||
      !medication.frequency.trim() ||
      typeof medication.duration !== "string" ||
      !medication.duration.trim()
    ) {
      return {
        error: "Each medicine needs a name, dosage, frequency, and duration",
      };
    }
    normalizedMedications.push({
      name: medication.name.trim(),
      strength: typeof medication.strength === "string" ? medication.strength.trim() : "",
      dosage: medication.dosage.trim(),
      frequency: medication.frequency.trim(),
      duration: medication.duration.trim(),
      instructions:
        typeof medication.instructions === "string"
          ? medication.instructions.trim()
          : "",
    });
  }
  const normalizedLabTests = [];
  for (const labTest of labTests) {
    if (typeof labTest?.name !== "string" || !labTest.name.trim()) {
      return { error: "Each lab referral needs a test name" };
    }
    normalizedLabTests.push({
      name: labTest.name.trim(),
      instructions:
        typeof labTest.instructions === "string"
          ? labTest.instructions.trim()
          : "",
    });
  }
  if (
    diagnosis.length > 1000 ||
    notes.length > 3000 ||
    normalizedMedications.some(
      (item) =>
        item.name.length > 160 ||
        item.strength.length > 80 ||
        item.dosage.length > 120 ||
        item.frequency.length > 120 ||
        item.duration.length > 120 ||
        item.instructions.length > 500
    ) ||
    normalizedLabTests.some(
      (item) => item.name.length > 160 || item.instructions.length > 500
    )
  ) {
    return { error: "One or more clinical record fields are too long" };
  }

  // Optional follow-up advice: a number of days and a short note.
  let followUp;
  const rawFollowUp = body.followUp;
  if (rawFollowUp !== undefined && rawFollowUp !== null && rawFollowUp !== "") {
    const hasDays =
      rawFollowUp.inDays !== undefined &&
      rawFollowUp.inDays !== null &&
      rawFollowUp.inDays !== "";
    const inDays = hasDays ? Number(rawFollowUp.inDays) : undefined;
    const followUpNote =
      typeof rawFollowUp.note === "string" ? rawFollowUp.note.trim() : "";
    if (
      typeof rawFollowUp !== "object" ||
      (hasDays && (!Number.isInteger(inDays) || inDays < 1 || inDays > 365)) ||
      followUpNote.length > 500 ||
      (followUpNote && !hasDays)
    ) {
      return { error: "Enter a follow-up between 1 and 365 days" };
    }
    if (hasDays) followUp = { inDays, note: followUpNote };
  }

  return {
    diagnosis,
    notes,
    medications: normalizedMedications,
    labTests: normalizedLabTests,
    ...(followUp ? { followUp } : {}),
  };
};

const saveDoctorClinicalRecord = async (req, res) => {
  try {
    const appointment = await appointmentModel.findById(
      req.params.appointmentId
    );
    if (!appointment || String(appointment.docId) !== String(req.body.docId)) {
      auditClinical(req, "doctor", req.body.docId, "clinical-record.write", "denied", req.params.appointmentId);
      return recordError(res, 404, "Appointment not found");
    }
    if (
      appointment.cancelled ||
      appointment.approvalStatus !== "approved" ||
      !appointment.payment ||
      (!appointment.isCompleted && !appointment.meetingEndedAt)
    ) {
      return recordError(
        res,
        403,
        "A record can be added after the approved, paid visit has ended"
      );
    }
    const recordData = normalizeClinicalRecord(req.body);
    if (recordData.error) return recordError(res, 400, recordData.error);

    // Phase 8C: an edit first keeps the version it replaces. The revision's
    // unique (recordId, version) and the version-guarded update below make
    // two simultaneous edits fail cleanly instead of losing one.
    const existing = await clinicalRecordModel.findOne({ appointmentId: appointment._id }).lean();
    const currentVersion = existing ? existing.version || 1 : 0;
    let revision = null;
    if (existing) {
      try {
        revision = await clinicalRecordRevisionModel.create(revisionOf(existing, currentVersion, req.body.docId));
      } catch (error) {
        if (error?.code === 11000) return recordError(res, 409, recordChangedMessage);
        throw error;
      }
    }

    const filter = existing
      ? {
          _id: existing._id,
          ...(existing.version ? { version: existing.version } : { version: { $exists: false } }),
        }
      : { appointmentId: appointment._id };
    let record;
    try {
      record = await clinicalRecordModel.findOneAndUpdate(
        filter,
        {
          $set: {
            ...recordData,
            patientId: String(appointment.userId),
            doctorId: String(appointment.docId),
            version: currentVersion + 1,
          },
          // Clearing the follow-up fields in the form removes the advice.
          ...(recordData.followUp ? {} : { $unset: { followUp: "" } }),
        },
        { new: true, upsert: !existing, runValidators: true, setDefaultsOnInsert: true }
      );
    } catch (error) {
      // Another first save for this visit won the race.
      if (error?.code === 11000) return recordError(res, 409, recordChangedMessage);
      throw error;
    }
    if (!record) {
      // The record changed between reading and writing: drop the revision we
      // just wrote for a version that was not replaced by this request.
      if (revision) await clinicalRecordRevisionModel.deleteOne({ _id: revision._id });
      return recordError(res, 409, recordChangedMessage);
    }
    auditClinical(req, "doctor", req.body.docId, "clinical-record.write", "success", appointment._id, {
      medications: recordData.medications.length,
      labTests: recordData.labTests.length,
      version: currentVersion + 1,
    });
    // Told once per visit (later edits keep the same key); no record content.
    notifyPatientAboutAppointment(
      appointment,
      "visit-record-ready",
      {},
      `visit-record-ready:${appointment._id}`
    );
    return res.json({
      success: true,
      record,
      message: "Visit record saved",
    });
  } catch (error) {
    console.error(error);
    return recordError(res, 500, error.message);
  }
};

export {
  getPatientClinicalRecord,
  getDoctorClinicalRecord,
  saveDoctorClinicalRecord,
  getClinicalRecordHistory,
  normalizeClinicalRecord,
};
