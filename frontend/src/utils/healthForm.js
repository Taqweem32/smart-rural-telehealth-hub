// Helpers shared by the health-details and family-member forms.

export const bloodGroups = ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

// One item per line in the form; arrays in the API.
export const linesToList = (text) =>
  String(text || "")
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);

export const listToLines = (list) => (Array.isArray(list) ? list.join("\n") : "");

export const toHealthPayload = (form) => ({
  bloodGroup: form.bloodGroup,
  allergies: linesToList(form.allergies),
  currentMedications: linesToList(form.currentMedications),
  conditions: linesToList(form.conditions),
});
