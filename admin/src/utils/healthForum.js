// Health forum display helpers (staff portal).

export const forumSpecialities = [
  "General physician",
  "Gynecologist",
  "Dermatologist",
  "Pediatricians",
  "Neurologist",
  "Gastroenterologist",
];

export const genderLabels = { male: "Male", female: "Female", other: "Other" };
export const askingForLabels = { self: "For self", "someone-else": "For someone else" };

export const formatForumDate = (value, language) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(language === "ur" ? "ur-PK" : "en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};
