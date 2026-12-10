// Health forum display helpers (patient app).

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

// "3 hours ago" style, in the reader's language.
export const timeAgo = (value, language) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const format = new Intl.RelativeTimeFormat(language === "ur" ? "ur" : "en", { numeric: "auto" });
  const steps = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, "minute");
};
