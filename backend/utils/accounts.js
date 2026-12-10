import mongoose from "mongoose";
import accountModel from "../model/accountModel.js";

// Keeps the `accounts` registry in step with the role collections.
// Registry writes never block or fail the request that triggers them: a
// failure is logged, and the registry can be rebuilt from the role
// collections (see migrations/20261125000000-accounts-registry.js).
export const accountRegistry = {
  // Tests replace this to exercise the registry without a database.
  isAvailable: () => mongoose.connection.readyState === 1,
};

// Status of a doctor account from its approval state. Legacy doctors without
// approvalStatus count as approved (CLAUDE.md rule 6).
export const doctorAccountStatus = (approvalStatus) =>
  approvalStatus === "pending"
    ? "pending"
    : approvalStatus === "rejected"
      ? "disabled"
      : "active";

export const activeStatus = (active) => (active === false ? "disabled" : "active");

const safely = async (task) => {
  if (!accountRegistry.isAvailable()) return;
  try {
    await task();
  } catch (error) {
    console.error(error);
  }
};

// Create or update the registry entry for one identity. Sign-ins pass
// `signedIn: true`, which also repairs entries missing from the registry.
export const syncAccount = ({ role, subjectId, email, status, signedIn = false }) =>
  safely(() => {
    const set = {};
    if (status) set.status = status;
    if (signedIn) set.lastLoginAt = new Date();
    if (typeof email === "string" && email) set.email = email.trim().toLowerCase();
    if (!set.status && !set.lastLoginAt) return undefined;
    // An entry can only be created when email and status are both known.
    if (!set.status || !set.email) {
      return accountModel.updateOne({ role, subjectId: String(subjectId) }, { $set: set });
    }
    return accountModel.updateOne(
      { role, subjectId: String(subjectId) },
      { $set: set },
      { upsert: true }
    );
  });

export const setAccountStatus = (role, subjectId, status) =>
  syncAccount({ role, subjectId, status });

// Admin lookup: every identity using an email, with no passwords or profile data.
export const findAccountsByEmail = (email) =>
  accountModel
    .find({ email: email.trim().toLowerCase() })
    .select("role subjectId email status lastLoginAt createdAt")
    .sort({ role: 1 })
    .lean();
