import mongoose from "mongoose";

// Phase 5A: what happens at a hub on the day of a hub-booked appointment —
// check-in, identity check, nurse-measured vitals, patient-reported history,
// "ready for the doctor" and discharge. One document per appointment.
//
// Changes arrive as operations (utils/hubVisitOps.js) that may have been
// queued offline. `appliedOps` holds each operation id once, so a replayed
// operation is never applied twice; `version` increases with every change,
// and `historyVersion` guards edits of the history against silent overwrites.
//
// Nurses record measurements and what the patient reports. Nothing here is a
// diagnosis; clinical records stay with the doctor (clinicalrecords).

const staffRef = {
  staffId: { type: mongoose.Schema.Types.ObjectId, ref: "hubStaff" },
  name: { type: String, trim: true },
};

const vitalsSchema = new mongoose.Schema(
  {
    opId: { type: String, required: true },
    measuredAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    recordedBy: staffRef,
    systolic: Number,
    diastolic: Number,
    temperatureC: Number,
    heartRate: Number,
    respiratoryRate: Number,
    spo2: Number,
    weightKg: Number,
    heightCm: Number,
    bloodGlucoseMgDl: Number,
    note: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const hubVisitSchema = new mongoose.Schema(
  {
    appointmentId: { type: String, required: true },
    hubId: { type: mongoose.Schema.Types.ObjectId, ref: "hub", required: true },
    checkIn: {
      at: Date,
      by: staffRef,
    },
    identity: {
      method: {
        type: String,
        enum: ["cnic-seen", "b-form-or-guardian", "known-to-staff", "not-verified"],
      },
      at: Date,
      by: staffRef,
    },
    vitals: { type: [vitalsSchema], default: [] },
    // Reported by the patient (or their companion) and written down by staff.
    history: {
      allergies: { type: String, trim: true, default: "" },
      currentMedicines: { type: String, trim: true, default: "" },
      knownConditions: { type: String, trim: true, default: "" },
      reasonForVisit: { type: String, trim: true, default: "" },
      updatedAt: Date,
      updatedBy: staffRef,
    },
    readyForDoctor: {
      at: Date,
      by: staffRef,
    },
    discharge: {
      at: Date,
      by: staffRef,
      outcome: {
        type: String,
        enum: ["seen-by-doctor", "left-before-consultation"],
      },
      note: { type: String, trim: true, default: "" },
    },
    version: { type: Number, default: 0 },
    // Counts history edits only; a history edit must name the one it replaces.
    historyVersion: { type: Number, default: 0 },
    appliedOps: { type: [String], default: [] },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261127000000-hub-visits.js
hubVisitSchema.index({ appointmentId: 1 }, { unique: true });
hubVisitSchema.index({ hubId: 1, createdAt: -1 });

const hubVisitModel =
  mongoose.models.hubVisit || mongoose.model("hubVisit", hubVisitSchema);

export default hubVisitModel;
