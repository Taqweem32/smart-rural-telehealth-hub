// Phase 6B: labels shared by the pharmacy desk and the admin staff panel.
// Values are English keys translated with t(...).

export const pharmacyOrderStatusLabels = {
  "pending-verification": "Prescription check",
  confirmed: "Confirmed",
  preparing: "Preparing",
  "ready-for-pickup": "Ready for pickup",
  "out-for-delivery": "Out for delivery",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Prescription not accepted",
};

export const pharmacyStatusClass = {
  "pending-verification": "bg-amber-50 text-amber-800",
  confirmed: "bg-sky-50 text-sky-800",
  preparing: "bg-indigo-50 text-indigo-800",
  "ready-for-pickup": "bg-emerald-50 text-emerald-700",
  "out-for-delivery": "bg-emerald-50 text-emerald-700",
  completed: "bg-slate-100 text-slate-700",
  cancelled: "bg-rose-50 text-rose-700",
  rejected: "bg-rose-50 text-rose-700",
};

export const medicineForms = [
  ["tablet", "Tablet"],
  ["capsule", "Capsule"],
  ["syrup", "Syrup"],
  ["injection", "Injection"],
  ["cream", "Cream"],
  ["drops", "Drops"],
  ["inhaler", "Inhaler"],
  ["other", "Other"],
];

export const pharmacyRoles = [
  ["manager", "Pharmacy manager"],
  ["pharmacist", "Pharmacist"],
  ["assistant", "Pharmacy assistant"],
];

export const fulfilmentLabels = {
  pickup: "Pickup at the pharmacy",
  delivery: "Home delivery",
};
