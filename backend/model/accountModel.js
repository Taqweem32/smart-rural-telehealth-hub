import mongoose from "mongoose";

// Registry of every sign-in identity across roles (Phase 3B). It does not hold
// passwords: those stay in users / doctors / admins / hubstaffs, which remain
// the source of truth. The registry gives one place to look up an email
// across roles and the base for OTP sign-in later.
export const accountRoles = ["patient", "doctor", "admin", "hub-staff", "lab-staff", "pharmacy-staff"];
export const accountStatuses = ["active", "pending", "disabled", "removed"];

const accountSchema = new mongoose.Schema(
  {
    role: { type: String, enum: accountRoles, required: true },
    subjectId: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: accountStatuses, required: true },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

accountSchema.index({ role: 1, subjectId: 1 }, { unique: true });
accountSchema.index({ email: 1 });

const accountModel =
  mongoose.models.account || mongoose.model("account", accountSchema, "accounts");

export default accountModel;
