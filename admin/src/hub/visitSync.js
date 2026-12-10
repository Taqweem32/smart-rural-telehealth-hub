// Phase 5A: how queued hub visit changes are shown before the server has
// them. The server stays the authority: once a change is sent, the visit it
// returns replaces this local picture.

export const identityMethods = [
  ["cnic-seen", "CNIC seen"],
  ["b-form-or-guardian", "B-form or guardian confirmed"],
  ["known-to-staff", "Known to hub staff"],
  ["not-verified", "Not verified"],
];

export const vitalFields = [
  ["systolic", "Systolic BP (mmHg)", 50, 260, 1],
  ["diastolic", "Diastolic BP (mmHg)", 30, 160, 1],
  ["temperatureC", "Temperature (°C)", 30, 45, 0.1],
  ["heartRate", "Heart rate (per min)", 20, 250, 1],
  ["respiratoryRate", "Breathing rate (per min)", 4, 80, 1],
  ["spo2", "Oxygen saturation (%)", 50, 100, 1],
  ["weightKg", "Weight (kg)", 0.5, 350, 0.1],
  ["heightCm", "Height (cm)", 30, 250, 0.1],
  ["bloodGlucoseMgDl", "Blood glucose (mg/dL)", 20, 700, 1],
];

export const historyFields = [
  ["reasonForVisit", "Reason for visit"],
  ["allergies", "Allergies"],
  ["knownConditions", "Known conditions"],
  ["currentMedicines", "Current medicines"],
];

export const newOpId = () =>
  globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

// The visit as the desk should show it: the server's copy plus queued
// changes for this appointment (marked `pending`).
export const overlayVisit = (serverVisit, entries) => {
  const visit = {
    vitals: [],
    history: {},
    version: 0,
    historyVersion: 0,
    ...(serverVisit || {}),
  };
  visit.vitals = [...visit.vitals];
  const pending = entries.filter((entry) => entry.status === "pending");
  for (const { op } of pending) {
    const at = op.occurredAt;
    const by = { name: "" };
    if (op.type === "check-in" && !visit.checkIn?.at) {
      visit.checkIn = { at, by, pending: true };
      visit.identity = { method: op.data.identityMethod, at, pending: true };
    } else if (op.type === "vitals") {
      visit.vitals.push({ ...op.data, measuredAt: at, opId: op.opId, pending: true });
    } else if (op.type === "history") {
      visit.history = { ...visit.history, ...op.data, updatedAt: at, pending: true };
    } else if (op.type === "ready-for-doctor" && !visit.readyForDoctor?.at) {
      visit.readyForDoctor = { at, pending: true };
    } else if (op.type === "discharge" && !visit.discharge?.at) {
      visit.discharge = { ...op.data, at, pending: true };
    }
  }
  return visit;
};

// A history edit is based on the server's history version plus the history
// edits already queued for this appointment (each one moves it on by one).
export const nextHistoryBase = (serverVisit, entries, appointmentId) =>
  (serverVisit?.historyVersion || 0) +
  entries.filter(
    (entry) =>
      entry.status === "pending" &&
      entry.op.appointmentId === appointmentId &&
      entry.op.type === "history"
  ).length;
