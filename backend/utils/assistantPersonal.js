// AI assistant: personal help the patient opts into (Phase A6).
//
// A signed-in patient may choose, for one chat, to let the assistant see
// their own patient-reported health profile and/or their upcoming visits.
// Nothing is shared by default, the choice is per chat and can be stopped at
// any time, and the details are read fresh for each message (never copied
// into the chat). Never included: their name, contact details, ID numbers,
// family members' details, doctors' notes, clinical records or lab results.

import userModel from "../model/userModel.js";
import appointmentModel from "../model/appointmentModel.js";
import { getAppointmentDateTime } from "./appointmentSlots.js";
import { redactPersonalDetails } from "./assistantSafety.js";
import { hideDirections } from "./assistantDocuments.js";

export const maxSharedVisits = 3;
const maxListItems = 10;
const maxItemLength = 80;

// Age in whole years from "YYYY-MM-DD"; null when unknown or not sensible.
export const ageFromDob = (dob, now = new Date()) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ""));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  let age = now.getUTCFullYear() - year;
  if (now.getUTCMonth() + 1 < month || (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
};

// One patient-written list item, made safe to send: identity numbers
// removed, medicine amounts hidden, length capped.
const cleanItem = (value) =>
  hideDirections(redactPersonalDetails(String(value || "")).text)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxItemLength);

const cleanList = (values) =>
  (Array.isArray(values) ? values : []).map(cleanItem).filter(Boolean).slice(0, maxListItems);

export const profileLines = (user, now = new Date()) => {
  if (!user) return [];
  const age = ageFromDob(user.dob, now);
  const gender = ["Male", "Female", "Other"].includes(user.gender) ? user.gender : null;
  const details = [
    age !== null ? `age ${age}` : null,
    gender ? `gender ${gender.toLowerCase()}` : null,
    user.bloodGroup ? `blood group ${user.bloodGroup}` : null,
  ].filter(Boolean);
  const lists = [
    ["Long-term conditions", cleanList(user.conditions)],
    ["Allergies", cleanList(user.allergies)],
    ["Medicines they say they take (names only)", cleanList(user.currentMedications)],
  ];
  return [
    `Health profile (patient-reported, not checked by a doctor): ${details.length ? details.join(", ") : "no age or gender given"}.`,
    ...lists.map(([label, items]) => `${label}: ${items.length ? items.join("; ") : "none listed"}.`),
  ];
};

const typeNames = { video: "video call", audio: "audio call", clinic: "clinic visit" };

export const visitLines = (appointments, now = new Date()) => {
  const upcoming = appointments
    .map((item) => ({
      item,
      at: item.scheduledAt ? new Date(item.scheduledAt) : getAppointmentDateTime(item.slotDate, item.slotTime, item.timeZone || "UTC"),
    }))
    .filter(({ at }) => at && !Number.isNaN(at.getTime()) && at.getTime() > now.getTime() - 30 * 60 * 1000)
    .sort((a, b) => a.at - b.at)
    .slice(0, maxSharedVisits);
  if (!upcoming.length) return ["Upcoming visits on this website: none booked."];
  return upcoming.map(({ item }, index) => {
    const speciality = String(item.docData?.speciality || "doctor").slice(0, 60);
    const forWhom = item.patientProfile?.kind === "dependent" ? " (for a family member)" : "";
    const status = item.approvalStatus === "pending" ? ", waiting for the doctor to confirm" : "";
    return `Upcoming visit ${index + 1}: ${speciality}, ${typeNames[item.consultationType] || typeNames.video}, on ${item.slotDate.replace(/_/g, "/")} at ${item.slotTime}${forWhom}${status}.`;
  });
};

// System prompt lines for the items the patient chose. A lookup failure
// leaves the item out rather than stopping the chat.
export const personalContext = async ({ userId, items, now = new Date() }) => {
  if (!userId || !items?.length) return [];
  const lines = [];
  if (items.includes("profile")) {
    const user = await userModel
      .findById(userId)
      .select("dob gender bloodGroup allergies currentMedications conditions")
      .lean();
    lines.push(...profileLines(user, now));
  }
  if (items.includes("appointments")) {
    const appointments = await appointmentModel
      .find({ userId: String(userId), cancelled: { $ne: true }, isCompleted: { $ne: true }, approvalStatus: { $ne: "rejected" } })
      .sort({ date: -1 })
      .limit(20)
      .select("slotDate slotTime timeZone scheduledAt consultationType approvalStatus docData.speciality patientProfile.kind")
      .lean();
    lines.push(...visitLines(appointments, now));
  }
  if (!lines.length) return [];
  return [
    "The person chose to share these details from their own account for this chat. Use them only to make general information and preparation more relevant to them. They are patient-reported and may be out of date: never treat them as verified facts, never diagnose from them, never say a medicine is right or wrong for them and never give medicine amounts. If something they shared matters for safety (for example an allergy), remind them to tell their doctor or pharmacist.",
    "If they ask to prepare for a visit, help them write a short list to take along: the main concern and when it started, how it has changed, what they have already tried, the medicines they take (names as they say), and three to five questions for the doctor. Never guess what the doctor will find.",
    ...lines,
  ];
};
