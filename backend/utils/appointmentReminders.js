import appointmentModel from "../model/appointmentModel.js";
import { notifyPatientAboutAppointment } from "./notifications.js";

// Phase 7A. Reminds patients of approved visits starting within the next
// 24 hours. Each visit time gets one reminder: the dedupe key includes the
// start time, so a rescheduled visit is reminded again, and running this on
// several servers at once still sends one.
export const reminderWindowHours = 24;
const maxPerRun = 500;

export const reminderDedupeKey = (appointment) =>
  `appointment-reminder:${appointment._id}:${new Date(appointment.scheduledAt).getTime()}`;

export const sendDueReminders = async (now = new Date()) => {
  const until = new Date(now.getTime() + reminderWindowHours * 60 * 60 * 1000);
  const due = await appointmentModel
    .find({
      approvalStatus: "approved",
      cancelled: false,
      isCompleted: false,
      scheduledAt: { $gt: now, $lte: until },
      "noShow.party": { $exists: false },
    })
    .select("userId docId docData.name userData.name patientProfile scheduledAt timeZone consultationType")
    .limit(maxPerRun);
  const results = await Promise.all(
    due.map((appointment) =>
      notifyPatientAboutAppointment(
        appointment,
        "appointment-reminder",
        {},
        reminderDedupeKey(appointment)
      )
    )
  );
  return { checked: due.length, sent: results.filter(Boolean).length };
};

// Started by server.js once MongoDB is connected. REMINDERS_ENABLED=false
// turns it off (e.g. when another process runs reminders).
export const startReminderJob = ({ intervalMinutes = 5 } = {}) => {
  if (String(process.env.REMINDERS_ENABLED || "").toLowerCase() === "false") {
    console.log("Appointment reminders are off (REMINDERS_ENABLED=false)");
    return null;
  }
  const run = () =>
    sendDueReminders().catch((error) =>
      console.error("Appointment reminder run failed:", error.message)
    );
  run();
  const timer = setInterval(run, intervalMinutes * 60 * 1000);
  timer.unref?.();
  return timer;
};
