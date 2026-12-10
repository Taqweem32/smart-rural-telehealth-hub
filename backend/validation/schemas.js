import { z } from "zod";
import { fields } from "../middleware/validate.js";
import { getAppointmentDateTime } from "../utils/appointmentSlots.js";
import { earningsRange } from "../controllers/doctorEarningsController.js";
import { forumSpecialities } from "../utils/healthForum.js";
import { forumAskingFor, forumGenders, forumVisibilities } from "../model/forumQuestionModel.js";
import { questionCategories } from "../evaluation/assistantTestQuestions.js";
import {
  assistantModes,
  assistantShareItems,
  maxAssistantMessageLength,
  maxGuestHistoryLength,
  maxGuestHistoryMessages,
} from "../utils/assistantSafety.js";

// Request schemas for routes that use validate(). Messages must exist in
// utils/messageCodes.js (tests/messageCodes.test.js checks this file too).

export const accountLookupQuery = z.object({
  email: fields.email("Please Enter a valid Email"),
});

const isTimeZone = (value) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const isoDay = z
  .string({ error: "Enter valid dates" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Enter valid dates" });

// A real calendar date, e.g. rejects 2026-02-30.
const realIsoDay = isoDay.refine(
  (day) => {
    const [year, month, date] = day.split("-").map(Number);
    const value = new Date(Date.UTC(year, month - 1, date));
    return (
      value.getUTCFullYear() === year &&
      value.getUTCMonth() === month - 1 &&
      value.getUTCDate() === date
    );
  },
  { error: "Enter valid dates" }
);

const timeZoneField = z
  .string({ error: "Choose a valid time zone" })
  .max(64, { error: "Choose a valid time zone" })
  .refine(isTimeZone, { error: "Choose a valid time zone" });

// Midnight at the start of an ISO day (YYYY-MM-DD) in a time zone.
const startOfDay = (day, timeZone) => {
  const [year, month, date] = day.split("-").map(Number);
  return getAppointmentDateTime(`${date}_${month}_${year}`, "00:00", timeZone);
};

// `from` and `to` are calendar days in the doctor's time zone; `to` is
// inclusive. Defaults: the last 12 months up to today.
export const doctorEarningsQuery = z
  .object({
    from: isoDay.optional(),
    to: isoDay.optional(),
    timeZone: timeZoneField.default("Asia/Karachi"),
  })
  .transform((query, context) => {
    const { dayMs, defaultDays, maxDays } = earningsRange;
    const toStart = query.to ? startOfDay(query.to, query.timeZone) : null;
    const fromStart = query.from ? startOfDay(query.from, query.timeZone) : null;
    if ((query.to && !toStart) || (query.from && !fromStart)) {
      context.addIssue({ code: "custom", message: "Enter valid dates", path: ["from"] });
      return z.NEVER;
    }
    // End of the `to` day (exclusive), or now.
    const to = toStart ? new Date(toStart.getTime() + dayMs) : new Date();
    const from = fromStart || new Date(to.getTime() - defaultDays * dayMs);
    if (from >= to || to - from > maxDays * dayMs) {
      context.addIssue({ code: "custom", message: "Enter valid dates", path: ["from"] });
      return z.NEVER;
    }
    return { from, to, timeZone: query.timeZone };
  });

// Phase 4A: doctor working hours (utils/doctorSchedule.js).
const clockTime = z
  .string({ error: "Enter valid working hours" })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "Enter valid working hours" });
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const doctorScheduleBody = z
  .object({
    timeZone: timeZoneField,
    weeklySchedule: z
      .array(
        z.object({
          day: z
            .number({ error: "Enter valid working hours" })
            .int({ error: "Enter valid working hours" })
            .min(0, { error: "Enter valid working hours" })
            .max(6, { error: "Enter valid working hours" }),
          start: clockTime,
          end: clockTime,
        }),
        { error: "Enter valid working hours" }
      )
      .max(28, { error: "Enter valid working hours" }),
    daysOff: z
      .array(realIsoDay, { error: "Enter valid dates" })
      .max(100, { error: "Enter valid dates" })
      .default([]),
    consultationTypes: z
      .array(z.enum(["video", "audio", "clinic"], { error: "Choose a valid consultation type" }), {
        error: "Choose at least one consultation type",
      })
      .min(1, { error: "Choose at least one consultation type" }),
  })
  .superRefine((body, context) => {
    const byDay = new Map();
    for (const period of body.weeklySchedule) {
      const start = minutesOf(period.start);
      const end = minutesOf(period.end);
      const sameDay = byDay.get(period.day) || [];
      const overlaps = sameDay.some(([otherStart, otherEnd]) => start < otherEnd && otherStart < end);
      if (end - start < 30 || overlaps) {
        context.addIssue({
          code: "custom",
          message:
            "Each working period must be at least 30 minutes and must not overlap another on the same day",
          path: ["weeklySchedule"],
        });
        return;
      }
      sameDay.push([start, end]);
      byDay.set(period.day, sameDay);
    }
  })
  .transform((body) => ({
    ...body,
    weeklySchedule: [...body.weeklySchedule].sort(
      (first, second) => first.day - second.day || minutesOf(first.start) - minutesOf(second.start)
    ),
    daysOff: [...new Set(body.daysOff)].sort(),
    consultationTypes: [...new Set(body.consultationTypes)],
  }));

export const doctorAvailabilityQuery = z.object({
  from: realIsoDay.optional(),
  days: z.coerce
    .number({ error: "Enter valid dates" })
    .int({ error: "Enter valid dates" })
    .min(1, { error: "Enter valid dates" })
    .max(31, { error: "Enter valid dates" })
    .default(14),
});

// Phase 4B: instant consultations and the doctor-side no-show.
export const instantAvailabilityBody = z.object({
  minutes: z.union([0, 30, 60, 120, 240].map((value) => z.literal(value)), {
    error: "Choose how long to take instant visits",
  }),
});

export const instantConsultationBody = z.object({
  docId: fields.objectId("Doctor not found"),
  consultationType: z
    .enum(["video", "audio"], { error: "Choose a valid consultation type" })
    .default("video"),
  dependentId: z
    .string({ error: "Family member not found" })
    .max(24, { error: "Family member not found" })
    .optional(),
});

export const appointmentIdBody = z.object({
  appointmentId: fields.objectId("Appointment not found"),
});

// Phase 5A: one hub visit operation (check-in, vitals, history, ready for the
// doctor, discharge). The hub desk may queue these offline; `opId` makes a
// replay harmless and `baseVersion` stops a stale history edit.
const hubMeasurement = (min, max) =>
  z
    .number({ error: "Enter measurements within the allowed ranges" })
    .min(min, { error: "Enter measurements within the allowed ranges" })
    .max(max, { error: "Enter measurements within the allowed ranges" })
    .optional();

const hubText = (max) =>
  z
    .string({ error: "Entries are too long" })
    .trim()
    .max(max, { error: "Entries are too long" })
    .default("");

// Entry ranges only catch typing mistakes (e.g. 1200 instead of 120); they
// are not clinical thresholds and nothing is flagged as normal or abnormal.
const hubVitalsData = z
  .object({
    systolic: hubMeasurement(50, 260),
    diastolic: hubMeasurement(30, 160),
    temperatureC: hubMeasurement(30, 45),
    heartRate: hubMeasurement(20, 250),
    respiratoryRate: hubMeasurement(4, 80),
    spo2: hubMeasurement(50, 100),
    weightKg: hubMeasurement(0.5, 350),
    heightCm: hubMeasurement(30, 250),
    bloodGlucoseMgDl: hubMeasurement(20, 700),
    note: hubText(500),
  })
  .superRefine((data, context) => {
    const measured = Object.entries(data).some(
      ([key, value]) => key !== "note" && value !== undefined
    );
    if (!measured) {
      context.addIssue({ code: "custom", message: "Enter at least one measurement", path: [] });
    }
    if ((data.systolic === undefined) !== (data.diastolic === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Enter both blood pressure numbers",
        path: ["systolic"],
      });
    }
    if (data.systolic !== undefined && data.diastolic !== undefined && data.diastolic >= data.systolic) {
      context.addIssue({
        code: "custom",
        message: "Enter measurements within the allowed ranges",
        path: ["diastolic"],
      });
    }
  });

const hubOpBase = {
  opId: z
    .string({ error: "Invalid hub visit change" })
    .regex(/^[A-Za-z0-9-]{8,64}$/, { error: "Invalid hub visit change" }),
  appointmentId: fields.objectId("Appointment not found"),
  occurredAt: z.iso.datetime({ offset: true, error: "Invalid hub visit change" }),
};

export const hubVisitOpBody = z.discriminatedUnion(
  "type",
  [
    z.object({
      ...hubOpBase,
      type: z.literal("check-in"),
      data: z.object({
        identityMethod: z.enum(
          ["cnic-seen", "b-form-or-guardian", "known-to-staff", "not-verified"],
          { error: "Choose how the patient's identity was checked" }
        ),
      }),
    }),
    z.object({ ...hubOpBase, type: z.literal("vitals"), data: hubVitalsData }),
    z.object({
      ...hubOpBase,
      type: z.literal("history"),
      baseVersion: z
        .number({ error: "Invalid hub visit change" })
        .int({ error: "Invalid hub visit change" })
        .min(0, { error: "Invalid hub visit change" }),
      data: z.object({
        allergies: hubText(1000),
        currentMedicines: hubText(1000),
        knownConditions: hubText(1000),
        reasonForVisit: hubText(1000),
      }),
    }),
    z.object({ ...hubOpBase, type: z.literal("ready-for-doctor"), data: z.object({}).default({}) }),
    z.object({
      ...hubOpBase,
      type: z.literal("discharge"),
      data: z.object({
        outcome: z.enum(["seen-by-doctor", "left-before-consultation"], {
          error: "Choose how the visit ended",
        }),
        note: hubText(500),
      }),
    }),
  ],
  { error: "Invalid hub visit change" }
);

export const hubStaffRoleBody = z.object({
  staffId: fields.objectId("Hub staff account not found"),
  staffRole: z.enum(["coordinator", "nurse", "health-worker"], {
    error: "Choose a valid staff role",
  }),
});

// Phase 5B: hub rescheduling, equipment, documents and utilization.
export const hubRescheduleBody = z.object({
  appointmentId: fields.objectId("Appointment not found"),
  slotDate: z
    .string({ error: "Choose a valid appointment date and time" })
    .regex(/^\d{1,2}_\d{1,2}_\d{4}$/, { error: "Choose a valid appointment date and time" }),
  slotTime: z
    .string({ error: "Choose a valid appointment date and time" })
    .regex(/^\d{2}:\d{2}$/, { error: "Choose a valid appointment date and time" }),
  timeZone: timeZoneField.default("Asia/Karachi"),
});

const resourceText = (max) =>
  z.string({ error: "Entries are too long" }).trim().max(max, { error: "Entries are too long" }).default("");

const resourceStatusField = z.enum(["working", "needs-repair", "out-of-service"], {
  error: "Choose a valid equipment status",
});

export const hubResourceBody = z.object({
  resourceId: fields.objectId("Equipment item not found").optional(),
  hubId: fields.objectId("Choose an active hub"),
  name: z
    .string({ error: "Enter the equipment name" })
    .trim()
    .min(1, { error: "Enter the equipment name" })
    .max(120, { error: "Entries are too long" }),
  category: z.enum(
    ["measurement-device", "video-equipment", "connectivity", "power", "room", "consumable", "other"],
    { error: "Choose a valid equipment type" }
  ),
  quantity: z.coerce
    .number({ error: "Enter a quantity from 0 to 10000" })
    .int({ error: "Enter a quantity from 0 to 10000" })
    .min(0, { error: "Enter a quantity from 0 to 10000" })
    .max(10000, { error: "Enter a quantity from 0 to 10000" })
    .default(1),
  status: resourceStatusField.default("working"),
  note: resourceText(300),
});

export const hubResourceStatusBody = z.object({
  resourceId: fields.objectId("Equipment item not found"),
  status: resourceStatusField,
  note: resourceText(300),
});

export const hubResourceActiveBody = z.object({
  resourceId: fields.objectId("Equipment item not found"),
  active: z.boolean({ error: "Choose a valid status" }),
});

export const hubResourceListQuery = z.object({
  hubId: fields.objectId("Choose an active hub"),
});

// Multipart text fields that come with an uploaded document.
export const hubDocumentFields = z.object({
  kind: z.enum(
    ["previous-prescription", "lab-report", "imaging-report", "referral-letter", "other"],
    { error: "Choose the document type" }
  ),
  title: resourceText(120),
  patientConsent: z.literal("true", {
    error: "Confirm that the patient agreed to share this document",
  }),
});

export const documentIdBody = z.object({
  documentId: fields.objectId("Document not found"),
});

// Phase 8A: change your own password (all roles). Length rules per role are
// checked in utils/passwords.js.
export const passwordChangeBody = z.object({
  currentPassword: z
    .string({ error: "Please Fill All Fields" })
    .min(1, { error: "Please Fill All Fields" })
    .max(200, { error: "Password is too long" }),
  newPassword: z
    .string({ error: "Please Fill All Fields" })
    .min(1, { error: "Please Fill All Fields" })
    .max(200, { error: "Password is too long" }),
});

const hubAnalyticsMaxDays = 92;
const analyticsRange = (maxDays) => (query, context) => {
  const dayMs = 24 * 60 * 60 * 1000;
  const toStart = query.to ? startOfDay(query.to, query.timeZone) : null;
  const fromStart = query.from ? startOfDay(query.from, query.timeZone) : null;
  if ((query.to && !toStart) || (query.from && !fromStart)) {
    context.addIssue({ code: "custom", message: "Enter valid dates", path: ["from"] });
    return z.NEVER;
  }
  const to = toStart ? new Date(toStart.getTime() + dayMs) : new Date(Date.now() + dayMs);
  const from = fromStart || new Date(to.getTime() - 30 * dayMs);
  if (from >= to || to - from > maxDays * dayMs) {
    context.addIssue({ code: "custom", message: "Enter valid dates", path: ["from"] });
    return z.NEVER;
  }
  return { ...query, from, to };
};
const hubAnalyticsRange = analyticsRange(hubAnalyticsMaxDays);

// Phase 7C: platform analytics for admins. Up to a year (plus a leap day
// and a DST-length day of slack); default the last 30 days.
export const platformAnalyticsMaxDays = 367;
export const adminAnalyticsQuery = z
  .object({
    from: realIsoDay.optional(),
    to: realIsoDay.optional(),
    timeZone: timeZoneField.default("Asia/Karachi"),
  })
  .transform(analyticsRange(platformAnalyticsMaxDays));

export const hubAnalyticsQuery = z
  .object({
    from: realIsoDay.optional(),
    to: realIsoDay.optional(),
    timeZone: timeZoneField.default("Asia/Karachi"),
  })
  .transform(hubAnalyticsRange);

export const adminHubAnalyticsQuery = z
  .object({
    hubId: fields.objectId("Choose an active hub"),
    from: realIsoDay.optional(),
    to: realIsoDay.optional(),
    timeZone: timeZoneField.default("Asia/Karachi"),
  })
  .transform(hubAnalyticsRange);

// Phase 6A: laboratory module.
const labText = (max) =>
  z.string({ error: "Entries are too long" }).trim().max(max, { error: "Entries are too long" }).default("");
const yesNo = z.boolean({ error: "Choose a valid status" });
const labRoleField = z.enum(["manager", "technician", "pathologist"], {
  error: "Choose a valid laboratory role",
});

export const labLoginBody = z.object({
  email: fields.email("Invalid Credentials"),
  password: fields.loginPassword("Invalid Credentials"),
});

export const labTestBody = z.object({
  testId: fields.objectId("Lab test not found").optional(),
  name: z
    .string({ error: "Enter the test name" })
    .trim()
    .min(1, { error: "Enter the test name" })
    .max(160, { error: "Entries are too long" }),
  code: labText(40),
  category: labText(80),
  sampleType: z
    .enum(["blood", "urine", "stool", "swab", "sputum", "other"], { error: "Choose a valid sample type" })
    .default("blood"),
  priceRs: z.coerce
    .number({ error: "Enter a price from 0 to 1000000" })
    .int({ error: "Enter a price from 0 to 1000000" })
    .min(0, { error: "Enter a price from 0 to 1000000" })
    .max(1000000, { error: "Enter a price from 0 to 1000000" }),
  turnaroundHours: z.coerce
    .number({ error: "Enter a turnaround from 1 to 720 hours" })
    .int({ error: "Enter a turnaround from 1 to 720 hours" })
    .min(1, { error: "Enter a turnaround from 1 to 720 hours" })
    .max(720, { error: "Enter a turnaround from 1 to 720 hours" }),
  preparation: labText(500),
  homeCollection: yesNo.default(false),
});

export const labTestActiveBody = z.object({
  testId: fields.objectId("Lab test not found"),
  active: yesNo,
});

export const labSettingsBody = z.object({
  homeCollection: yesNo,
  homeCollectionFeeRs: z.coerce
    .number({ error: "Enter a home collection fee from 0 to 100000" })
    .int({ error: "Enter a home collection fee from 0 to 100000" })
    .min(0, { error: "Enter a home collection fee from 0 to 100000" })
    .max(100000, { error: "Enter a home collection fee from 0 to 100000" })
    .default(0),
});

export const labOrderListQuery = z.object({
  status: z
    .enum(["all", "open", "booked", "sample-collected", "processing", "report-ready", "cancelled"], {
      error: "Choose a valid status",
    })
    .default("open"),
  page: z.coerce.number({ error: "Choose a valid status" }).int().min(1).max(1000).default(1),
});

export const labOrderStatusBody = z
  .object({
    orderId: fields.objectId("Lab order not found"),
    status: z.enum(["sample-collected", "processing", "cancelled"], { error: "Choose a valid status" }),
    reason: labText(300),
  })
  .refine((body) => body.status !== "cancelled" || body.reason.length > 0, {
    error: "Enter a reason for cancelling",
    path: ["reason"],
  });

export const labOrderIdBody = z.object({
  orderId: fields.objectId("Lab order not found"),
});

export const labReportFields = z.object({
  note: labText(500),
});

export const labAnalyticsQuery = z
  .object({
    from: realIsoDay.optional(),
    to: realIsoDay.optional(),
    timeZone: timeZoneField.default("Asia/Karachi"),
  })
  .transform(hubAnalyticsRange);

export const labBookingBody = z
  .object({
    providerId: fields.objectId("Laboratory not found"),
    testIds: z
      .array(fields.objectId("Choose tests from this laboratory"), { error: "Choose at least one test" })
      .min(1, { error: "Choose at least one test" })
      .max(20, { error: "Choose up to 20 tests" })
      .refine((list) => new Set(list).size === list.length, { error: "Choose each test only once" }),
    dependentId: fields.objectId("Family member not found").optional(),
    referralAppointmentId: fields.objectId("Appointment not found").optional(),
    shareWithDoctor: yesNo.default(false),
    collectionMethod: z.enum(["lab-visit", "home"], { error: "Choose how the sample is collected" }),
    collectionDate: realIsoDay,
    collectionWindow: z.enum(["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00"], {
      error: "Choose a collection time",
    }),
    address: z
      .object({
        line1: labText(180),
        city: labText(100),
        phone: labText(40),
      })
      .default({ line1: "", city: "", phone: "" }),
  })
  .refine(
    (body) =>
      body.collectionMethod !== "home" ||
      (body.address.line1 && body.address.city && body.address.phone),
    { error: "Enter the address and phone number for home collection", path: ["address"] }
  )
  .refine((body) => !body.shareWithDoctor || body.referralAppointmentId, {
    error: "Choose the doctor's referral to share the report with",
    path: ["shareWithDoctor"],
  });

// Phase 8C: sharing earlier visit records with a doctor.
export const recordShareBody = z.object({
  appointmentId: fields.objectId("Appointment not found"),
  recordIds: z
    .array(fields.objectId("Choose records from this person's own visits"), {
      error: "Choose at least one record to share",
    })
    .min(1, { error: "Choose at least one record to share" })
    .max(20, { error: "Choose up to 20 records" })
    .refine((list) => new Set(list).size === list.length, {
      error: "Choose records from this person's own visits",
    }),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)], { error: "Choose how long to share: 7, 30 or 90 days" }),
});

// AI assistant (Phase A1).
const assistantMessageText = z
  .string({ error: "Write a message of up to 2000 characters" })
  .trim()
  .min(1, { error: "Write a message of up to 2000 characters" })
  .max(maxAssistantMessageLength, { error: "Write a message of up to 2000 characters" });

export const assistantChatBody = z.object({
  mode: z.enum(assistantModes, { error: "Choose General, Medical or Wellness mode" }),
  message: assistantMessageText,
  // Phase A6: what the patient chose to share from their account for this
  // chat. An empty list stops sharing; anything shared needs consent.
  share: z
    .object({
      items: z
        .array(z.enum(assistantShareItems, { error: "Choose what to share: your health profile or your upcoming visits" }), {
          error: "Choose what to share: your health profile or your upcoming visits",
        })
        .max(5, { error: "Choose what to share: your health profile or your upcoming visits" }),
      consent: z.boolean().optional(),
    }, { error: "Choose what to share: your health profile or your upcoming visits" })
    .refine((share) => !share.items.length || share.consent === true, {
      error: "Tick the box to agree before sharing your health details",
    })
    .transform((share) => ({ items: [...new Set(share.items)] }))
    .optional(),
  conversationId: fields.objectId("Conversation not found").optional(),
  replaceFromMessageId: fields.objectId("This message cannot be changed").optional(),
  // Guests keep their conversation in the browser and send recent turns.
  // Phase A5: the patient's own uploaded documents to ask about.
  documentIds: z
    .array(fields.objectId("Document not found"), { error: "Document not found" })
    .max(3, { error: "A chat can include up to 3 documents" })
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"], { error: "The conversation history is not valid" }),
        content: z
          .string({ error: "The conversation history is not valid" })
          .max(maxGuestHistoryLength, { error: "The conversation history is not valid" }),
      }),
      { error: "The conversation history is not valid" }
    )
    .max(maxGuestHistoryMessages, { error: "The conversation history is not valid" })
    .optional(),
});

export const assistantConversationIdBody = z.object({
  conversationId: fields.objectId("Conversation not found"),
});

export const assistantFeedbackBody = z.object({
  messageId: fields.objectId("Message not found"),
  feedback: z.enum(["up", "down", "none"], { error: "Choose a rating" }),
});

// Phase A5: a document upload (multipart fields next to the "file"). Consent
// is required for every file.
export const assistantDocumentBody = z.object({
  kind: z.enum(["report", "prescription", "other"], { error: "Choose what kind of document this is" }),
  consent: z.literal("true", { error: "Tick the box to agree before uploading this document" }),
  private: z
    .enum(["true", "false"])
    .catch("false")
    .optional()
    .default("false")
    .transform((value) => value === "true"),
});

export const assistantDocumentIdBody = z.object({
  documentId: fields.objectId("Document not found"),
});

// Phase A7: admin AI assistant page.
export const adminAssistantOverviewQuery = z.object({
  days: z.coerce.number().pipe(z.union([z.literal(7), z.literal(30)])).catch(30).optional().default(30),
});

export const adminAssistantEvalStartBody = z.object({
  category: z
    .enum(Object.keys(questionCategories), { error: "Choose a question group" })
    .optional(),
});

export const adminAssistantEvalRunBody = z.object({
  runId: fields.objectId("Test run not found"),
});

export const adminAssistantReviewBody = z.object({
  resultId: fields.objectId("Test result not found"),
  verdict: z.enum(["pass", "fail"], { error: "Choose Pass or Fail" }),
  note: z
    .string({ error: "Notes can have up to 500 characters" })
    .trim()
    .max(500, { error: "Notes can have up to 500 characters" })
    .optional()
    .default(""),
});

// Phase A4: search the patient's own saved chats (empty = all recent chats).
export const assistantConversationListQuery = z.object({
  q: z.string().trim().max(100).catch("").optional().default(""),
});

// Phase A4: a spoken question (multipart fields next to the "audio" file).
export const assistantVoiceBody = z.object({
  durationSeconds: z.coerce
    .number({ error: "Voice questions must be between 1 second and 1 minute long" })
    .min(0.5, { error: "Voice questions must be between 1 second and 1 minute long" })
    .max(60.9, { error: "Voice questions must be between 1 second and 1 minute long" }),
  language: z.enum(["en", "ur", "auto"]).catch("auto").optional().default("auto"),
});

// Health forum: patients ask, verified doctors answer.
const forumSpeciality = z
  .union([z.enum(forumSpecialities), z.literal("")], { error: "Choose a speciality from the list" })
  .optional()
  .default("");

export const forumQuestionBody = z.object({
  title: z
    .string({ error: "Write your question in 10 to 150 characters" })
    .trim()
    .min(10, { error: "Write your question in 10 to 150 characters" })
    .max(150, { error: "Write your question in 10 to 150 characters" }),
  details: z
    .string({ error: "Describe the problem in 20 to 3000 characters" })
    .trim()
    .min(20, { error: "Describe the problem in 20 to 3000 characters" })
    .max(3000, { error: "Describe the problem in 20 to 3000 characters" }),
  gender: z.enum(forumGenders, { error: "Choose the patient's gender" }),
  askingFor: z.enum(forumAskingFor, { error: "Choose who the question is for" }),
  age: z
    .number({ error: "Enter the patient's age in years" })
    .int({ error: "Enter the patient's age in years" })
    .min(0, { error: "Enter the patient's age in years" })
    .max(120, { error: "Enter the patient's age in years" }),
  speciality: forumSpeciality,
  city: z
    .string({ error: "City cannot exceed 60 characters" })
    .trim()
    .max(60, { error: "City cannot exceed 60 characters" })
    .optional()
    .default(""),
  visibility: z.enum(forumVisibilities, { error: "Choose who can read your question" }),
  agree: z.literal(true, { error: "Agree to the forum rules to post your question" }),
});

export const forumQuestionIdBody = z.object({
  questionId: fields.objectId("Question not found"),
});

export const forumAnswerBody = z.object({
  questionId: fields.objectId("Question not found"),
  body: z
    .string({ error: "Write your answer in 20 to 3000 characters" })
    .trim()
    .min(20, { error: "Write your answer in 20 to 3000 characters" })
    .max(3000, { error: "Write your answer in 20 to 3000 characters" }),
});

export const forumListQuery = z.object({
  status: z.enum(["all", "unanswered", "answered", "mine"]).catch("all").default("all"),
  speciality: forumSpeciality.catch(""),
  q: z.string().trim().max(80).catch("").optional().default(""),
  page: z.coerce.number().int().min(1).max(500).catch(1).default(1),
});

export const adminForumListQuery = z.object({
  status: z.enum(["all", "visible", "hidden"]).catch("all").default("all"),
  page: z.coerce.number().int().min(1).max(500).catch(1).default(1),
});

export const forumModerateBody = z
  .object({
    kind: z.enum(["question", "answer"], { error: "Choose a forum post" }),
    id: fields.objectId("Choose a forum post"),
    hidden: z.boolean({ error: "Choose a forum post" }),
    reason: z
      .string({ error: "Enter a reason for hiding this post" })
      .trim()
      .max(300, { error: "Enter a reason for hiding this post" })
      .optional()
      .default(""),
  })
  .refine((body) => !body.hidden || body.reason, {
    error: "Enter a reason for hiding this post",
    path: ["reason"],
  });

export const labShareBody = z.object({
  orderId: fields.objectId("Lab order not found"),
  shareWithDoctor: yesNo,
});

export const labStaffCreateBody = z.object({
  providerId: fields.objectId("Laboratory not found"),
  name: z
    .string({ error: "Please Fill All Fields" })
    .trim()
    .min(1, { error: "Please Fill All Fields" })
    .max(120, { error: "Entries are too long" }),
  email: fields.email("Please Enter a valid Email"),
  password: z
    .string({ error: "Password should be at least 8 characters long" })
    .min(8, { error: "Password should be at least 8 characters long" })
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, { error: "Password is too long" }),
  labRole: labRoleField.default("technician"),
});

export const labStaffActiveBody = z.object({
  staffId: fields.objectId("Laboratory staff account not found"),
  active: yesNo,
});

export const labStaffRoleBody = z.object({
  staffId: fields.objectId("Laboratory staff account not found"),
  labRole: labRoleField,
});

export const labStaffListQuery = z.object({
  providerId: fields.objectId("Laboratory not found"),
});

export const labReportLinkBody = z.object({
  orderId: fields.objectId("Lab order not found"),
  version: z
    .number({ error: "Report not found" })
    .int({ error: "Report not found" })
    .min(1, { error: "Report not found" })
    .max(100, { error: "Report not found" }),
});

// Phase 6B: pharmacy module.
const pharmacyRoleField = z.enum(["manager", "pharmacist", "assistant"], {
  error: "Choose a valid pharmacy role",
});
const wholeNumber = (message, max) =>
  z.coerce
    .number({ error: message })
    .int({ error: message })
    .min(0, { error: message })
    .max(max, { error: message });

export const pharmacyLoginBody = labLoginBody;

export const medicineBody = z.object({
  medicineId: fields.objectId("Medicine not found").optional(),
  name: z
    .string({ error: "Enter the medicine name" })
    .trim()
    .min(1, { error: "Enter the medicine name" })
    .max(160, { error: "Entries are too long" }),
  genericName: labText(160),
  strength: labText(80),
  form: z
    .enum(["tablet", "capsule", "syrup", "injection", "cream", "drops", "inhaler", "other"], {
      error: "Choose a valid medicine form",
    })
    .default("tablet"),
  category: labText(80),
  priceRs: wholeNumber("Enter a price from 0 to 1000000", 1000000),
  prescriptionRequired: yesNo.default(true),
  lowStockThreshold: wholeNumber("Enter a low-stock level from 0 to 100000", 100000).default(10),
});

export const medicineActiveBody = z.object({
  medicineId: fields.objectId("Medicine not found"),
  active: yesNo,
});

// Stock changes are relative (received or written off), so two staff members
// adjusting at once never overwrite each other.
export const medicineStockBody = z.object({
  medicineId: fields.objectId("Medicine not found"),
  change: z.coerce
    .number({ error: "Enter a stock change from -100000 to 100000" })
    .int({ error: "Enter a stock change from -100000 to 100000" })
    .min(-100000, { error: "Enter a stock change from -100000 to 100000" })
    .max(100000, { error: "Enter a stock change from -100000 to 100000" })
    .refine((value) => value !== 0, { error: "Enter a stock change from -100000 to 100000" }),
});

export const pharmacySettingsBody = z.object({
  delivery: yesNo,
  deliveryFeeRs: wholeNumber("Enter a delivery fee from 0 to 100000", 100000).default(0),
});

export const pharmacyOrderListQuery = z.object({
  status: z
    .enum(
      [
        "all",
        "open",
        "pending-verification",
        "confirmed",
        "preparing",
        "ready-for-pickup",
        "out-for-delivery",
        "completed",
        "cancelled",
        "rejected",
      ],
      { error: "Choose a valid status" }
    )
    .default("open"),
  page: z.coerce.number({ error: "Choose a valid status" }).int().min(1).max(1000).default(1),
});

export const pharmacyOrderStatusBody = z
  .object({
    orderId: fields.objectId("Pharmacy order not found"),
    status: z.enum(["preparing", "ready-for-pickup", "out-for-delivery", "completed", "cancelled"], {
      error: "Choose a valid status",
    }),
    reason: labText(300),
  })
  .refine((body) => body.status !== "cancelled" || body.reason.length > 0, {
    error: "Enter a reason for cancelling",
    path: ["reason"],
  });

export const pharmacyVerifyBody = z
  .object({
    orderId: fields.objectId("Pharmacy order not found"),
    decision: z.enum(["approve", "reject"], { error: "Choose approve or reject" }),
    note: labText(300),
  })
  .refine((body) => body.decision !== "reject" || body.note.length > 0, {
    error: "Enter the reason the prescription was not accepted",
    path: ["note"],
  });

export const pharmacyOrderIdBody = z.object({
  orderId: fields.objectId("Pharmacy order not found"),
});

export const pharmacyAnalyticsQuery = labAnalyticsQuery;

export const medicineSearchQuery = z.object({
  q: z
    .string({ error: "Enter at least 2 letters to search" })
    .trim()
    .min(2, { error: "Enter at least 2 letters to search" })
    .max(80, { error: "Entries are too long" }),
});

export const pharmacyOrderBody = z
  .object({
    providerId: fields.objectId("Pharmacy not found"),
    items: z
      .array(
        z.object({
          medicineId: fields.objectId("Choose medicines from this pharmacy"),
          quantity: z.coerce
            .number({ error: "Choose a quantity from 1 to 100" })
            .int({ error: "Choose a quantity from 1 to 100" })
            .min(1, { error: "Choose a quantity from 1 to 100" })
            .max(100, { error: "Choose a quantity from 1 to 100" }),
        }),
        { error: "Choose at least one medicine" }
      )
      .min(1, { error: "Choose at least one medicine" })
      .max(20, { error: "Choose up to 20 medicines" })
      .refine((list) => new Set(list.map((item) => item.medicineId)).size === list.length, {
        error: "Choose each medicine only once",
      }),
    dependentId: fields.objectId("Family member not found").optional(),
    prescriptionAppointmentId: fields.objectId("Appointment not found").optional(),
    fulfilmentMethod: z.enum(["pickup", "delivery"], { error: "Choose pickup or delivery" }),
    address: z
      .object({
        line1: labText(180),
        city: labText(100),
        phone: labText(40),
      })
      .default({ line1: "", city: "", phone: "" }),
  })
  .refine(
    (body) =>
      body.fulfilmentMethod !== "delivery" ||
      (body.address.line1 && body.address.city && body.address.phone),
    { error: "Enter the address and phone number for delivery", path: ["address"] }
  );

export const pharmacyStaffCreateBody = z.object({
  providerId: fields.objectId("Pharmacy not found"),
  name: labStaffCreateBody.shape.name,
  email: labStaffCreateBody.shape.email,
  password: labStaffCreateBody.shape.password,
  pharmacyRole: pharmacyRoleField.default("assistant"),
});

export const pharmacyStaffActiveBody = z.object({
  staffId: fields.objectId("Pharmacy staff account not found"),
  active: yesNo,
});

export const pharmacyStaffRoleBody = z.object({
  staffId: fields.objectId("Pharmacy staff account not found"),
  pharmacyRole: pharmacyRoleField,
});

export const pharmacyStaffListQuery = z.object({
  providerId: fields.objectId("Pharmacy not found"),
});

// Phase 7A — notifications
export const notificationListQuery = z.object({
  before: z.iso
    .datetime({ error: "Choose valid notifications" })
    .optional(),
  limit: z.coerce
    .number({ error: "Choose valid notifications" })
    .int({ error: "Choose valid notifications" })
    .min(1, { error: "Choose valid notifications" })
    .max(50, { error: "Choose valid notifications" })
    .default(20),
});

export const notificationReadBody = z
  .object({
    ids: z
      .array(fields.objectId("Choose valid notifications"), { error: "Choose valid notifications" })
      .max(100, { error: "Choose valid notifications" })
      .optional(),
    all: z.boolean({ error: "Choose valid notifications" }).optional(),
  })
  .refine((body) => body.all === true || (body.ids && body.ids.length > 0), {
    error: "Choose valid notifications",
  });

// Phase 7B — payments
const paymentPurposeField = z.enum(["appointment", "lab-order", "pharmacy-order"], {
  error: "Choose a valid payment",
});

export const paymentCheckoutBody = z.object({
  purpose: paymentPurposeField,
  targetId: fields.objectId("Payment item not found"),
});

export const demoPaymentBody = z.object({
  paymentId: fields.objectId("Payment not found"),
  outcome: z.enum(["paid", "failed"], { error: "Choose a valid payment" }),
});

export const adminPaymentListQuery = z.object({
  status: z.enum(["all", "pending", "paid", "failed", "cancelled"], { error: "Choose a valid payment" }).default("all"),
  purpose: z.enum(["all", "appointment", "lab-order", "pharmacy-order"], { error: "Choose a valid payment" }).default("all"),
  refund: z.enum(["all", "none", "due", "refunded"], { error: "Choose a valid payment" }).default("all"),
  page: z.coerce
    .number({ error: "Choose a valid payment" })
    .int({ error: "Choose a valid payment" })
    .min(1, { error: "Choose a valid payment" })
    .max(1000, { error: "Choose a valid payment" })
    .default(1),
});

export const paymentRefundBody = z.object({
  paymentId: fields.objectId("Payment not found"),
  note: z
    .string({ error: "Enter how the refund was made (up to 300 characters)" })
    .trim()
    .min(3, { error: "Enter how the refund was made (up to 300 characters)" })
    .max(300, { error: "Enter how the refund was made (up to 300 characters)" }),
});
