import mongoose from "mongoose";
import notificationModel, {
  notificationRecipientRoles,
  notificationTypes,
} from "../model/notificationModel.js";

// Phase 7A. One way to tell a patient or doctor that something happened.
// Like the audit log and the accounts registry, a notification never delays
// or fails the request that caused it.

const allowedParamKeys = [
  "appointmentId",
  "orderId",
  "questionId",
  "scheduledAt",
  "timeZone",
  "doctorName",
  "patientName",
  "providerName",
  "by",
  "test",
];

// Keep parameters to short display values; anything else is dropped so
// clinical content cannot slip in through a caller.
export const cleanNotificationParams = (params = {}) =>
  Object.fromEntries(
    allowedParamKeys
      .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== "")
      .map((key) => {
        const value = params[key];
        if (value instanceof Date) return [key, value.toISOString()];
        return [key, String(value).slice(0, 120)];
      })
  );

// External channels (SMS, email). None is integrated yet: each needs a
// provider account and credentials (see docs/roadmap.md, Phase 7A notes).
// A provider registers itself here with a send function; until then
// nothing leaves the platform and the apps say so.
const externalChannels = new Map();

export const registerNotificationChannel = (name, send) => {
  externalChannels.set(name, send);
};

export const notificationChannelStatus = () => ({
  inApp: true,
  sms: externalChannels.has("sms"),
  email: externalChannels.has("email"),
});

export const notify = ({ recipientRole, recipientId, type, params, link = "", dedupeKey }) => {
  if (
    !notificationRecipientRoles.includes(recipientRole) ||
    !notificationTypes.includes(type) ||
    !recipientId
  ) {
    console.error("Notification skipped: invalid recipient or type", recipientRole, type);
    return Promise.resolve(null);
  }
  if (mongoose.connection.readyState !== 1 && !notify.allowWithoutConnection) {
    return Promise.resolve(null);
  }
  const doc = {
    recipientRole,
    recipientId: String(recipientId),
    type,
    params: cleanNotificationParams(params),
    link: typeof link === "string" ? link.slice(0, 200) : "",
    ...(dedupeKey ? { dedupeKey: String(dedupeKey).slice(0, 200) } : {}),
  };
  return notificationModel
    .create(doc)
    .then((created) => {
      for (const [name, send] of externalChannels) {
        Promise.resolve()
          .then(() => send(created))
          .catch((error) => console.error(`Notification channel ${name} failed:`, error.message));
      }
      return created;
    })
    .catch((error) => {
      // Duplicate dedupe key: this event was already notified.
      if (error?.code === 11000) return null;
      console.error("Notification write failed:", error.message);
      return null;
    });
};

// Test hook, like recordAudit.allowWithoutConnection.
notify.allowWithoutConnection = false;

// Convenience for appointment events: the account holder is told, with the
// family member's name when the visit is for one.
const appointmentParams = (appointment, extra = {}) => ({
  appointmentId: appointment?._id,
  scheduledAt: appointment?.scheduledAt,
  timeZone: appointment?.timeZone,
  doctorName: appointment?.docData?.name,
  patientName:
    appointment?.patientProfile?.kind === "dependent"
      ? appointment.patientProfile.name
      : appointment?.userData?.name,
  ...extra,
});

// The account holder does not need their own name repeated; a family
// member's name is shown so they know whose visit it is.
const forPatient = (params, isDependent) => ({
  ...params,
  patientName: isDependent ? params.patientName : undefined,
});

export const notifyPatientAboutAppointment = (appointment, type, extra = {}, dedupeKey) =>
  notify({
    recipientRole: "user",
    recipientId: appointment?.userId,
    type,
    params: forPatient(
      appointmentParams(appointment, extra),
      appointment?.patientProfile?.kind === "dependent"
    ),
    link: "/my-appointments",
    dedupeKey,
  });

// Lab and pharmacy orders: the account holder is told; the link opens the
// matching "My ..." page. Only the order id, provider and patient names.
export const notifyPatientAboutOrder = (order, type, link, dedupeKey) =>
  notify({
    recipientRole: "user",
    recipientId: order?.userId,
    type,
    params: forPatient(
      { orderId: order?._id, providerName: order?.providerName, patientName: order?.patient?.name },
      order?.patient?.kind === "dependent"
    ),
    link,
    dedupeKey,
  });

export const notifyDoctorAboutAppointment =(appointment, type, extra = {}, dedupeKey) =>
  notify({
    recipientRole: "doctor",
    recipientId: appointment?.docId,
    type,
    params: appointmentParams(appointment, extra),
    link: "/doctor/appointments",
    dedupeKey,
  });
