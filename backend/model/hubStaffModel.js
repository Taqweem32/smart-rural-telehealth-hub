import mongoose from "mongoose";

const hubStaffSchema = new mongoose.Schema(
  {
    hubId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "hub",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    // Phase 8A: set when an admin chose the password (new account or reset);
    // the account can only change its password until it does.
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    // Phase 5A. Coordinators book, take cash and check patients in; nurses
    // and health workers also record vitals and history. Missing = coordinator.
    staffRole: {
      type: String,
      enum: ["coordinator", "nurse", "health-worker"],
      default: "coordinator",
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const hubStaffModel =
  mongoose.models.hubStaff || mongoose.model("hubStaff", hubStaffSchema);

export default hubStaffModel;
