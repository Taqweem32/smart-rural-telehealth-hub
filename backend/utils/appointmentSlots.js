export const appointmentDurationMinutes = 30;

export const parseSlotDate = (slotDate) => {
  if (typeof slotDate !== "string") return null;

  const match = slotDate.match(/^(\d{1,2})_(\d{1,2})_(\d{4})$/);
  if (!match) return null;

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
};

export const getAppointmentDateTime = (slotDate, slotTime, timeZone) => {
  const date = parseSlotDate(slotDate);
  const minuteOfDay = parseSlotTime(slotTime);
  if (!date || minuteOfDay === null || typeof timeZone !== "string") {
    return null;
  }

  const target = {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
  };
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
  let timestamp = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute
  );

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(timestamp))
        .filter(({ type }) => type !== "literal")
        .map(({ type, value }) => [type, Number(value)])
    );
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute
    );
    const desiredAsUtc = Date.UTC(
      target.year,
      target.month - 1,
      target.day,
      target.hour,
      target.minute
    );
    const difference = desiredAsUtc - representedAsUtc;
    timestamp += difference;
    if (difference === 0) break;
  }

  const finalParts = Object.fromEntries(
    formatter
      .formatToParts(new Date(timestamp))
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)])
  );
  if (
    finalParts.year !== target.year ||
    finalParts.month !== target.month ||
    finalParts.day !== target.day ||
    finalParts.hour !== target.hour ||
    finalParts.minute !== target.minute
  ) {
    return null;
  }

  return new Date(timestamp);
};

export const parseSlotTime = (slotTime) => {
  if (typeof slotTime !== "string") return null;

  const time24Hour = slotTime.match(/^(\d{1,2}):(\d{2})$/);
  if (time24Hour) {
    const hour = Number(time24Hour[1]);
    const minute = Number(time24Hour[2]);
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  }

  const time12Hour = slotTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!time12Hour) return null;
  const [, hourText, minuteText, meridiem] = time12Hour;
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour < 1 || hour > 12 || minute > 59) return null;

  return (
    (hour % 12 + (meridiem.toUpperCase() === "PM" ? 12 : 0)) * 60 + minute
  );
};

export const formatSlotTime = (minuteOfDay) =>
  `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(
    minuteOfDay % 60
  ).padStart(2, "0")}`;

export const getReservedMinutes = (startMinute) =>
  Array.from(
    { length: appointmentDurationMinutes },
    (_, offset) => startMinute + offset
  );

export const getReservedEpochMinutes = (scheduledAt) => {
  const startMinute = Math.floor(new Date(scheduledAt).getTime() / 60000);
  return Array.from(
    { length: appointmentDurationMinutes },
    (_, offset) => startMinute + offset
  );
};

export const slotsOverlap = (firstStart, secondStart) =>
  firstStart < secondStart + appointmentDurationMinutes &&
  secondStart < firstStart + appointmentDurationMinutes;

export const releaseAppointmentSlot = async (
  doctorModel,
  { docId, slotDate, slotTime, scheduledAt }
) => {
  const startMinute = parseSlotTime(slotTime);
  const update = {
    $pull: {
      [`slots_booked.${slotDate}`]: slotTime,
    },
  };

  if (startMinute !== null) {
    update.$pull[`slotReservations.${slotDate}`] = {
      $in: getReservedMinutes(startMinute),
    };
  }
  if (scheduledAt) {
    update.$pull.reservedMeetingMinutes = {
      $in: getReservedEpochMinutes(scheduledAt),
    };
  }

  await doctorModel.updateOne({ _id: docId }, update);
};
