import mongoose from "mongoose";

// Phase 6A: people who work at a laboratory listed in the provider directory
// (serviceproviders, type "lab"). Admins create these accounts.
//   manager      test catalog and lab settings, plus everything a technician does
//   technician   sample collection, processing, cash payments, report upload
//   pathologist  everything a technician does, plus verifying and publishing
//                reports (the only role that can release a report)
export const labStaffRoles = ["manager", "technician", "pathologist"];

const labStaffSchema = new mongoose.Schema(
  {
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "serviceProvider",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    // Phase 8A: set when an admin chose the password (new account or reset);
    // the account can only change its password until it does.
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    labRole: { type: String, enum: labStaffRoles, default: "technician" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const labStaffModel =
  mongoose.models.labStaff || mongoose.model("labStaff", labStaffSchema);

export default labStaffModel;
