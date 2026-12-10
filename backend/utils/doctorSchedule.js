import {
  appointmentDurationMinutes,
  formatSlotTime,
  getAppointmentDateTime,
  parseSlotTime,
} from "./appointmentSlots.js";

// Doctor working hours, days off and consultation types (Phase 4A).
//
// - `weeklySchedule` holds working periods per weekday (0 = Sunday) as
//   "HH:MM" wall-clock times in the doctor's `timeZone`. An empty schedule
//   means the doctor has not set hours yet: patients may then choose any
//   future time, as before Phase 4A.
// - `daysOff` are ISO dates (YYYY-MM-DD) in the doctor's time zone. They block
//   booking even when no weekly schedule is set.
// - Doctors saved before Phase 4A offer video consultations only.

export const consultationTypes = ["video", "audio", "clinic"];
export const onlineConsultationTypes = new Set(["video", "audio"]);
export const defaultDoctorTimeZone = "Asia/Karachi";
export const maxAvailabilityDays = 31;

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (value) => String(value).padStart(2, "0");

export const doctorTimeZone = (doctor) =>
  typeof doctor?.timeZone === "string" && doctor.timeZone
    ? doctor.timeZone
    : defaultDoctorTimeZone;

export const offeredConsultationTypes = (doctor) => {
  const offered = Array.isArray(doctor?.consultationTypes)
    ? doctor.consultationTypes.filter((type) => consultationTypes.includes(type))
    : [];
  return offered.length ? offered : ["video"];
};

export const hasWeeklySchedule = (doctor) =>
  Array.isArray(doctor?.weeklySchedule) && doctor.weeklySchedule.length > 0;

// Wall-clock date, weekday and minute of an instant in a time zone.
export const wallClock = (instant, timeZone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(new Date(instant))
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, value])
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    weekday: weekdays.indexOf(parts.weekday),
    minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
    isoDate: `${year}-${pad(month)}-${pad(day)}`,
  };
};

// Returns { message } when the doctor's hours or days off rule out this
// appointment start, otherwise null.
export const scheduleProblem = (doctor, scheduledAt) => {
  const local = wallClock(scheduledAt, doctorTimeZone(doctor));
  if (Array.isArray(doctor?.daysOff) && doctor.daysOff.includes(local.isoDate)) {
    return { message: "The doctor is not available on this day" };
  }
  if (!hasWeeklySchedule(doctor)) return null;
  const fits = doctor.weeklySchedule.some((period) => {
    const start = parseSlotTime(period.start);
    const end = parseSlotTime(period.end);
    return (
      Number(period.day) === local.weekday &&
      start !== null &&
      end !== null &&
      start <= local.minute &&
      local.minute + appointmentDurationMinutes <= end
    );
  });
  return fits ? null : { message: "This time is outside the doctor's working hours" };
};

// Returns { message } when this doctor does not offer the requested type.
export const consultationTypeProblem = (doctor, consultationType) => {
  if (!consultationTypes.includes(consultationType)) {
    return { message: "Choose a valid consultation type" };
  }
  if (!offeredConsultationTypes(doctor).includes(consultationType)) {
    return { message: "This doctor does not offer that type of consultation" };
  }
  return null;
};

const addDays = (isoDate, days) => {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: date.getUTCDay(),
    isoDate: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
  };
};

// Free 30-minute starts from the weekly schedule, in the doctor's time zone,
// for `days` calendar days from `from` (ISO date, default today there).
// Past starts and starts that overlap reserved minutes are left out. Booking
// still re-checks everything, so this list is a convenience, not a lock.
export const listAvailableSlots = (
  doctor,
  { from, days = 14, now = Date.now() } = {}
) => {
  if (!hasWeeklySchedule(doctor)) return [];
  const timeZone = doctorTimeZone(doctor);
  const firstDay = from || wallClock(now, timeZone).isoDate;
  const reserved = new Set(doctor.reservedMeetingMinutes || []);
  const daysOff = new Set(doctor.daysOff || []);
  const dayCount = Math.min(Math.max(Number(days) || 1, 1), maxAvailabilityDays);
  const slots = [];

  for (let offset = 0; offset < dayCount; offset += 1) {
    const day = addDays(firstDay, offset);
    if (daysOff.has(day.isoDate)) continue;
    const periods = doctor.weeklySchedule
      .filter((period) => Number(period.day) === day.weekday)
      .map((period) => [parseSlotTime(period.start), parseSlotTime(period.end)])
      .filter(([start, end]) => start !== null && end !== null)
      .sort((first, second) => first[0] - second[0]);
    const seen = new Set();
    for (const [start, end] of periods) {
      for (
        let minute = start;
        minute + appointmentDurationMinutes <= end;
        minute += appointmentDurationMinutes
      ) {
        const slotDate = `${day.day}_${day.month}_${day.year}`;
        const slotTime = formatSlotTime(minute);
        if (seen.has(slotTime)) continue;
        seen.add(slotTime);
        // Wall-clock times that do not exist (daylight-saving gaps) are skipped.
        const scheduledAt = getAppointmentDateTime(slotDate, slotTime, timeZone);
        if (!scheduledAt || scheduledAt.getTime() <= now) continue;
        const epochStart = Math.floor(scheduledAt.getTime() / 60000);
        let taken = false;
        for (let step = 0; step < appointmentDurationMinutes && !taken; step += 1) {
          taken = reserved.has(epochStart + step);
        }
        if (taken) continue;
        slots.push({ date: day.isoDate, slotDate, slotTime, scheduledAt });
      }
    }
  }
  return slots;
};
