import mongoose from "mongoose";

const adminSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true },
    // Phase 8A: set when an admin chose the password (new account or reset);
    // the account can only change its password until it does.
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    role: {
      type: String,
      // assistant_reviewer: Phase A7 (see config/permissions.js).
      enum: ["super_admin", "admin", "viewer", "assistant_reviewer"],
      required: true,
    },
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true }
);

const adminModel =
  mongoose.models.admin || mongoose.model("admin", adminSchema);

export default adminModel;
