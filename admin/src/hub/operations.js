// Phase 5B: labels shared by the hub desk, admin and doctor screens.
// Values match backend/model/hubResourceModel.js and hubDocumentModel.js.

export const resourceCategories = [
  ["measurement-device", "Measurement device"],
  ["video-equipment", "Video equipment"],
  ["connectivity", "Internet connection"],
  ["power", "Power supply"],
  ["room", "Room"],
  ["consumable", "Consumable supplies"],
  ["other", "Other"],
];

export const resourceStatuses = [
  ["working", "Working"],
  ["needs-repair", "Needs repair"],
  ["out-of-service", "Out of service"],
];

export const statusClass = {
  working: "bg-emerald-50 text-emerald-700",
  "needs-repair": "bg-amber-50 text-amber-800",
  "out-of-service": "bg-rose-50 text-rose-700",
};

export const documentKinds = [
  ["previous-prescription", "Earlier prescription"],
  ["lab-report", "Lab report"],
  ["imaging-report", "Imaging report"],
  ["referral-letter", "Referral letter"],
  ["other", "Other document"],
];
