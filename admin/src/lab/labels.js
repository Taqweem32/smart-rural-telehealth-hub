// Phase 6A: labels for laboratory screens (values match the backend models).

export const labOrderStatusLabels = {
  booked: "Booked",
  "sample-collected": "Sample collected",
  processing: "Processing",
  "report-ready": "Report ready",
  cancelled: "Cancelled",
};

export const labStatusClass = {
  booked: "bg-slate-100 text-slate-700",
  "sample-collected": "bg-sky-50 text-sky-800",
  processing: "bg-amber-50 text-amber-800",
  "report-ready": "bg-emerald-50 text-emerald-700",
  cancelled: "bg-rose-50 text-rose-700",
};

export const sampleTypes = [
  ["blood", "Blood"],
  ["urine", "Urine"],
  ["stool", "Stool"],
  ["swab", "Swab"],
  ["sputum", "Sputum"],
  ["other", "Other"],
];

export const labRoles = [
  ["manager", "Lab manager"],
  ["technician", "Lab technician"],
  ["pathologist", "Pathologist"],
];

export const collectionMethodLabels = {
  "lab-visit": "At the laboratory",
  home: "Home collection",
};
