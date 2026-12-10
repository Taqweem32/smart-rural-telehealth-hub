// Phase 8C. Rules for sharing earlier visit records with a doctor, kept in
// one place. A patient shares chosen records, for one appointment, with that
// appointment's doctor, for a limited time; they can stop at any time.

export const shareDayChoices = [7, 30, 90];
export const maxSharedRecords = 20;

// Records can be shared for a visit that is still going ahead or took place.
export const appointmentAllowsSharing = (appointment) =>
  Boolean(
    appointment &&
      appointment.docId &&
      !appointment.cancelled &&
      appointment.approvalStatus !== "rejected"
  );

// The person an appointment is for: "" for the account holder, else the
// family member's id. Records are shared only for the same person.
export const subjectKey = (appointment) =>
  appointment?.patientProfile?.kind === "dependent"
    ? String(appointment.patientProfile.dependentId || "")
    : "";

export const shareStatus = (share, now = new Date()) => {
  if (!share) return "none";
  if (share.revokedAt) return "revoked";
  if (!share.expiresAt || new Date(share.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
};

export const shareExpiry = (days, now = new Date()) =>
  new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

// What the patient sees about one of their consents.
export const shareForPatient = (share, now = new Date()) => ({
  appointmentId: String(share.appointmentId),
  doctorName: share.doctorName || "",
  patientName: share.patient?.kind === "dependent" ? share.patient.name || "" : "",
  recordIds: (share.recordIds || []).map(String),
  recordCount: (share.recordIds || []).length,
  status: shareStatus(share, now),
  expiresAt: share.expiresAt,
  revokedAt: share.revokedAt || null,
  views: { count: share.views?.count || 0, lastViewedAt: share.views?.lastViewedAt || null },
  history: (share.history || []).map(({ action, at, recordCount, expiresAt }) => ({
    action,
    at,
    recordCount,
    expiresAt,
  })),
  updatedAt: share.updatedAt,
});

// What the receiving doctor sees of one shared record. Who wrote it and when
// are shown so the doctor knows it is another clinician's record.
export const sharedRecordForDoctor = (record, appointment) => ({
  recordId: String(record._id),
  visitDate: appointment?.scheduledAt || null,
  slotDate: appointment?.slotDate || "",
  writtenBy: appointment?.docData?.name || "",
  speciality: appointment?.docData?.speciality || "",
  diagnosis: record.diagnosis || "",
  notes: record.notes || "",
  medications: record.medications || [],
  labTests: record.labTests || [],
  followUp: record.followUp?.inDays ? record.followUp : null,
  version: record.version || 1,
  updatedAt: record.updatedAt || null,
});

// A choice the patient can make on the sharing screen (their own data).
export const shareableRecordForPatient = (record, appointment) => ({
  recordId: String(record._id),
  appointmentId: String(record.appointmentId),
  visitDate: appointment?.scheduledAt || null,
  slotDate: appointment?.slotDate || "",
  doctorName: appointment?.docData?.name || "",
  speciality: appointment?.docData?.speciality || "",
  diagnosis: record.diagnosis || "",
  medicationCount: (record.medications || []).length,
  labTestCount: (record.labTests || []).length,
});
