import mongoose from "mongoose";

const doctorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    // Phase 8A: set when an admin chose the password (new account or reset);
    // the account can only change its password until it does.
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    image: { type: String, required: true },
    approvalStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "approved",
    },
    reviewedAt: { type: Date },
    speciality: { type: String, required: true },
    gender: {
      type: String,
      enum: ["Male", "Female", "Other", "Not specified"],
      default: "Not specified",
    },
    languages: { type: [String], default: [] },
    degree: { type: String, required: true },
    experience: { type: String, required: true },
    about: { type: String, required: true },
    available: { type: Boolean, default: true },
    fee: { type: Number, required: true },
    address: { type: Object, required: true },
    location: {
      latitude: { type: Number, min: -90, max: 90 },
      longitude: { type: Number, min: -180, max: 180 },
    },
    // Professional credentials (Phase 3). "verified" means a CarePoint
    // administrator checked them manually (e.g. against the public PMDC
    // register); there is no automated PMDC integration.
    pmdcNumber: { type: String, trim: true, default: "", maxlength: 40 },
    qualifications: {
      type: [
        new mongoose.Schema(
          {
            degree: { type: String, required: true, trim: true, maxlength: 120 },
            institution: { type: String, trim: true, default: "", maxlength: 160 },
            year: { type: Number, min: 1950, max: 2100 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    subSpecialities: { type: [String], default: [] },
    credentialStatus: {
      type: String,
      enum: ["unsubmitted", "submitted", "verified", "rejected"],
      default: "unsubmitted",
    },
    credentialsSubmittedAt: { type: Date },
    credentialsReviewedAt: { type: Date },
    credentialsReviewNote: { type: String, trim: true, default: "", maxlength: 500 },
    // Working hours and consultation types (Phase 4A, utils/doctorSchedule.js).
    // An empty weeklySchedule means "hours not set": any future time can be
    // booked, as before. Older doctors offer video only.
    timeZone: { type: String, default: "Asia/Karachi", maxlength: 64 },
    weeklySchedule: {
      type: [
        new mongoose.Schema(
          {
            day: { type: Number, min: 0, max: 6, required: true },
            start: { type: String, required: true },
            end: { type: String, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    daysOff: { type: [String], default: [] },
    consultationTypes: {
      type: [{ type: String, enum: ["video", "audio", "clinic"] }],
      default: ["video"],
    },
    // Phase 4B. The doctor takes instant (start-now) video/audio visits until
    // this moment. Missing or past means instant visits are off.
    instantUntil: { type: Date },
    date: { type: Number, required: true },
    slots_booked: { type: Object, default: {} },
    slotReservations: { type: Object, default: {} },
    reservedMeetingMinutes: { type: [Number], default: [] },
  },
  { minimize: false }
);

// Also created in production by migrations/20261123000000-core-indexes.js
doctorSchema.index({ approvalStatus: 1 });
// Also created in production by migrations/20261124000000-sessions-audit-reviews-indexes.js
doctorSchema.index({ credentialStatus: 1 });

const doctorModel =
  mongoose.models.doctor || mongoose.model("doctor", doctorSchema);

export default doctorModel;
