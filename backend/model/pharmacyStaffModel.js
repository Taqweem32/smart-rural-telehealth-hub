import mongoose from "mongoose";

// Phase 6B: people who work at a pharmacy listed in the provider directory
// (serviceproviders, type "pharmacy"). Admins create these accounts.
//   manager     medicine catalog, prices, stock and pharmacy settings, plus
//               everything an assistant does
//   pharmacist  everything an assistant does, plus verifying prescriptions
//               (the only role that can approve or reject one)
//   assistant   preparing, dispatching and completing orders, cash payments
export const pharmacyStaffRoles = ["manager", "pharmacist", "assistant"];

const pharmacyStaffSchema = new mongoose.Schema(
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
    pharmacyRole: { type: String, enum: pharmacyStaffRoles, default: "assistant" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const pharmacyStaffModel =
  mongoose.models.pharmacyStaff || mongoose.model("pharmacyStaff", pharmacyStaffSchema);

export default pharmacyStaffModel;
