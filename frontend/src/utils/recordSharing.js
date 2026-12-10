// Phase 8C: labels and dates for the record-sharing pages.

export const shareStatusLabels = {
  active: "Shared",
  expired: "Ended (time limit reached)",
  revoked: "Stopped by you",
  none: "Not shared",
};

export const formatShareDate = (value, language, withTime = false) =>
  value
    ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", {
        dateStyle: "medium",
        ...(withTime ? { timeStyle: "short" } : {}),
      })
    : "";
