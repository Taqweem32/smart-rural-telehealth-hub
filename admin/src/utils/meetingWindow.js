export const getMeetingWindowStatus = (appointment, now = Date.now()) => {
  if (
    !appointment ||
    appointment.cancelled ||
    appointment.isCompleted ||
    appointment.approvalStatus !== "approved" ||
    !appointment.payment ||
    !appointment.scheduledAt
  ) {
    return "unavailable";
  }

  const start = new Date(appointment.scheduledAt).getTime();
  if (!Number.isFinite(start)) return "unavailable";
  if (now < start - 10 * 60 * 1000) return "upcoming";
  if (now <= start + 30 * 60 * 1000) return "open";
  return "closed";
};
