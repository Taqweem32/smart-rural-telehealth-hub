// Small, dependency-free input normalisers. Each returns `null` when the input
// has the wrong type or is too long, so controllers can reject it cleanly.

export const cleanString = (value, maxLength, { required = false } = {}) => {
  if (value === undefined || value === null) return required ? null : "";
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (required && !trimmed) return null;
  if (trimmed.length > maxLength) return null;
  return trimmed;
};

export const cleanStringList = (
  value,
  { maxItems = 30, maxLength = 120 } = {}
) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const items = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const trimmed = item.trim();
    if (trimmed.length > maxLength) return null;
    if (trimmed && !items.includes(trimmed)) items.push(trimmed);
  }
  return items;
};

export const isObjectId = (value) =>
  typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
