import userModel, { bloodGroups } from "../model/userModel.js";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import { recordAudit } from "../utils/audit.js";
import { cleanString, cleanStringList, isObjectId } from "../utils/inputs.js";

const maxDependents = 10;

// Health details shared by the account holder and family members.
export const normalizeHealthInfo = (body = {}) => {
  const bloodGroup = body.bloodGroup ?? "";
  const allergies = cleanStringList(body.allergies);
  const currentMedications = cleanStringList(body.currentMedications);
  const conditions = cleanStringList(body.conditions);
  if (
    !bloodGroups.includes(bloodGroup) ||
    !allergies ||
    !currentMedications ||
    !conditions
  ) {
    return { error: "Enter valid health details" };
  }
  return { bloodGroup, allergies, currentMedications, conditions };
};

const normalizeDependent = (body = {}) => {
  const name = cleanString(body.name, 120, { required: true });
  const relationship = cleanString(body.relationship, 60, { required: true });
  const dob = cleanString(body.dob, 20);
  const gender = cleanString(body.gender, 30);
  if (name === null || relationship === null || dob === null || gender === null) {
    return { error: "Enter the family member's name and relationship" };
  }
  const health = normalizeHealthInfo(body);
  if (health.error) return health;
  return { name, relationship, dob, gender: gender || "Not Selected", ...health };
};

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

// POST /api/user/health-profile
export const updateHealthProfile = async (req, res) => {
  try {
    const health = normalizeHealthInfo(req.body);
    if (health.error) return fail(res, 400, health.error);
    const contact = req.body.emergencyContact ?? {};
    const emergencyContact = {
      name: cleanString(contact.name, 120),
      relationship: cleanString(contact.relationship, 60),
      phone: cleanString(contact.phone, 30),
    };
    if (Object.values(emergencyContact).some((value) => value === null)) {
      return fail(res, 400, "Enter a valid emergency contact");
    }
    await userModel.findByIdAndUpdate(req.userId, {
      $set: { ...health, emergencyContact, healthProfileUpdatedAt: new Date() },
    });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "health-profile.write",
      targetType: "patient",
      targetId: req.userId,
    });
    return res.json({ success: true, message: "Health details saved" });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/user/dependents
export const addDependent = async (req, res) => {
  try {
    const dependent = normalizeDependent(req.body);
    if (dependent.error) return fail(res, 400, dependent.error);
    // The size guard is part of the update so two requests cannot exceed it.
    const updated = await userModel.findOneAndUpdate(
      {
        _id: req.userId,
        [`dependents.${maxDependents - 1}`]: { $exists: false },
      },
      { $push: { dependents: dependent } },
      { new: true, projection: { dependents: 1 } }
    );
    if (!updated) {
      return fail(res, 400, "You can add up to 10 family members");
    }
    return res.json({
      success: true,
      message: "Family member added",
      dependents: updated.dependents.filter((item) => !item.archived),
    });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/user/dependents/update  { dependentId, ...fields }
export const updateDependent = async (req, res) => {
  try {
    const { dependentId } = req.body;
    if (!isObjectId(dependentId)) return fail(res, 400, "Choose a family member");
    const dependent = normalizeDependent(req.body);
    if (dependent.error) return fail(res, 400, dependent.error);
    const set = Object.fromEntries(
      Object.entries(dependent).map(([key, value]) => [`dependents.$.${key}`, value])
    );
    const updated = await userModel.findOneAndUpdate(
      {
        _id: req.userId,
        dependents: { $elemMatch: { _id: dependentId, archived: false } },
      },
      { $set: set },
      { new: true, projection: { dependents: 1 } }
    );
    if (!updated) return fail(res, 404, "Family member not found");
    return res.json({
      success: true,
      message: "Family member updated",
      dependents: updated.dependents.filter((item) => !item.archived),
    });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/user/dependents/remove  { dependentId }
// Archives rather than deletes, so past appointments keep their context.
export const archiveDependent = async (req, res) => {
  try {
    const { dependentId } = req.body;
    if (!isObjectId(dependentId)) return fail(res, 400, "Choose a family member");
    const updated = await userModel.findOneAndUpdate(
      {
        _id: req.userId,
        dependents: { $elemMatch: { _id: dependentId, archived: false } },
      },
      { $set: { "dependents.$.archived": true } },
      { new: true, projection: { dependents: 1 } }
    );
    if (!updated) return fail(res, 404, "Family member not found");
    return res.json({
      success: true,
      message: "Family member removed",
      dependents: updated.dependents.filter((item) => !item.archived),
    });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

const pickHealth = (source = {}) => ({
  bloodGroup: source.bloodGroup || "",
  allergies: source.allergies || [],
  currentMedications: source.currentMedications || [],
  conditions: source.conditions || [],
});

// GET /api/doctor/patient-summary/:appointmentId
// A doctor sees the patient-reported health details and their OWN earlier
// visit records for this patient, only through an appointment with them.
// Records written by other doctors are not included here; the patient can
// share chosen ones with consent (Phase 8C, recordSharingController.js).
export const getPatientSummaryForDoctor = async (req, res) => {
  const doctorId = String(req.doctorId);
  const { appointmentId } = req.params;
  const audit = (outcome) =>
    recordAudit(req, {
      actorRole: "doctor",
      actorId: doctorId,
      action: "patient-summary.read",
      outcome,
      targetType: "appointment",
      targetId: appointmentId,
    });
  try {
    if (!isObjectId(appointmentId)) {
      audit("denied");
      return fail(res, 404, "Appointment not found");
    }
    const appointment = await appointmentModel.findById(appointmentId);
    if (
      !appointment ||
      String(appointment.docId) !== doctorId ||
      appointment.cancelled ||
      appointment.approvalStatus === "rejected"
    ) {
      audit("denied");
      return fail(res, 404, "Appointment not found");
    }

    // Hub-booked patients (Phase 5A note) have no online account: their
    // userId is "hub-patient-<uuid>", so there is no profile to read. Looking
    // it up by id used to fail with a cast error (HTTP 500).
    const patient = isObjectId(appointment.userId)
      ? await userModel
          .findById(appointment.userId)
          .select("name dob gender bloodGroup allergies currentMedications conditions emergencyContact dependents healthProfileUpdatedAt")
      : null;
    const dependentId = appointment.patientProfile?.dependentId;
    const dependent = dependentId
      ? patient?.dependents?.find((item) => String(item._id) === String(dependentId))
      : null;
    const subject = dependentId
      ? {
          kind: "dependent",
          name: dependent?.name || appointment.patientProfile?.name || "",
          relationship: dependent?.relationship || appointment.patientProfile?.relationship || "",
          dob: dependent?.dob || appointment.patientProfile?.dob || "",
          gender: dependent?.gender || appointment.patientProfile?.gender || "",
          ...pickHealth(dependent || {}),
        }
      : {
          kind: "self",
          name: patient?.name || appointment.userData?.name || "",
          dob: patient?.dob || "",
          gender: patient?.gender || "",
          ...pickHealth(patient || {}),
        };

    // Earlier visits with this doctor for the same person (self or the same
    // family member).
    const sameSubject = dependentId
      ? { "patientProfile.dependentId": String(dependentId) }
      : { "patientProfile.dependentId": { $exists: false } };
    const earlierAppointments = await appointmentModel
      .find({
        userId: appointment.userId,
        docId: doctorId,
        _id: { $ne: appointment._id },
        cancelled: false,
        ...sameSubject,
      })
      .sort({ scheduledAt: -1 })
      .limit(20);
    const earlierIds = earlierAppointments.map((item) => item._id);
    const records = earlierIds.length
      ? await clinicalRecordModel.find({
          appointmentId: { $in: earlierIds },
          doctorId,
        })
      : [];
    const recordsByAppointment = new Map(
      records.map((record) => [String(record.appointmentId), record])
    );
    const history = earlierAppointments
      .filter((item) => recordsByAppointment.has(String(item._id)))
      .map((item) => {
        const record = recordsByAppointment.get(String(item._id));
        return {
          appointmentId: String(item._id),
          scheduledAt: item.scheduledAt,
          slotDate: item.slotDate,
          slotTime: item.slotTime,
          diagnosis: record.diagnosis,
          medications: record.medications,
          labTests: record.labTests,
          followUp: record.followUp,
        };
      });

    audit("success");
    return res.json({
      success: true,
      summary: {
        patient: subject,
        emergencyContact: patient?.emergencyContact || {},
        healthProfileUpdatedAt: patient?.healthProfileUpdatedAt || null,
        history,
      },
    });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};
