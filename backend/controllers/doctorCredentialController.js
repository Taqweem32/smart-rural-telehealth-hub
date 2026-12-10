import doctorModel from "../model/doctorModel.js";
import { recordAudit } from "../utils/audit.js";
import { cleanString, cleanStringList, isObjectId } from "../utils/inputs.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

const currentYear = () => new Date().getFullYear();

export const normalizeCredentials = (body = {}) => {
  const pmdcNumber = cleanString(body.pmdcNumber, 40, { required: true });
  if (pmdcNumber === null || !/^[A-Za-z0-9-/ ]+$/.test(pmdcNumber)) {
    return { error: "Enter your PMDC registration number" };
  }
  const subSpecialities = cleanStringList(body.subSpecialities, {
    maxItems: 10,
    maxLength: 80,
  });
  if (!subSpecialities) return { error: "Enter valid sub-specialities" };
  if (
    !Array.isArray(body.qualifications) ||
    body.qualifications.length < 1 ||
    body.qualifications.length > 10
  ) {
    return { error: "Add at least one qualification" };
  }
  const qualifications = [];
  for (const item of body.qualifications) {
    const degree = cleanString(item?.degree, 120, { required: true });
    const institution = cleanString(item?.institution, 160);
    const hasYear = item?.year !== undefined && item?.year !== null && item?.year !== "";
    const year = hasYear ? Number(item.year) : undefined;
    if (
      degree === null ||
      institution === null ||
      (hasYear && (!Number.isInteger(year) || year < 1950 || year > currentYear()))
    ) {
      return { error: "Each qualification needs a degree and a valid year" };
    }
    qualifications.push({ degree, institution, ...(hasYear ? { year } : {}) });
  }
  return { pmdcNumber: pmdcNumber.toUpperCase(), qualifications, subSpecialities };
};

// POST /api/doctor/credentials
// Saving credentials always sends them (back) for admin review: an edited
// registration number or degree must be checked again.
export const submitDoctorCredentials = async (req, res) => {
  try {
    const credentials = normalizeCredentials(req.body);
    if (credentials.error) return fail(res, 400, credentials.error);
    await doctorModel.findByIdAndUpdate(req.doctorId, {
      $set: {
        ...credentials,
        credentialStatus: "submitted",
        credentialsSubmittedAt: new Date(),
        credentialsReviewNote: "",
      },
      $unset: { credentialsReviewedAt: "" },
    });
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "doctor-credentials.submit",
      targetType: "doctor",
      targetId: req.doctorId,
    });
    return res.json({
      success: true,
      message: "Credentials submitted. An administrator will check them.",
    });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/admin/doctor-credentials/review  { docId, decision, note }
// The administrator confirms the details manually (for example against the
// public PMDC register). Only submitted credentials can be reviewed.
export const reviewDoctorCredentials = async (req, res) => {
  try {
    const { docId, decision } = req.body;
    const note = cleanString(req.body.note, 500);
    if (!isObjectId(docId)) return fail(res, 400, "Choose a doctor");
    if (!["verified", "rejected"].includes(decision)) {
      return fail(res, 400, "Choose a valid credential decision");
    }
    if (note === null || (decision === "rejected" && !note)) {
      return fail(res, 400, "Explain what the doctor needs to correct");
    }
    const doctor = await doctorModel.findOneAndUpdate(
      { _id: docId, credentialStatus: "submitted" },
      {
        $set: {
          credentialStatus: decision,
          credentialsReviewedAt: new Date(),
          credentialsReviewNote: note,
        },
      },
      { new: true }
    );
    if (!doctor) {
      return fail(res, 409, "These credentials are not waiting for review");
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: "doctor-credentials.review",
      targetType: "doctor",
      targetId: docId,
      details: { decision },
    });
    return res.json({ success: true, message: "Credential review saved" });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};
