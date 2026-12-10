import userModel from "../model/userModel.js";
import { isObjectId } from "./inputs.js";

// Who an online booking is for: the account holder, or a family member saved
// on the account (Phase 3). Returns { patientProfile } or { message }.
export const resolvePatientProfile = async (userId, dependentId) => {
  if (dependentId === undefined || dependentId === null || dependentId === "") {
    return { patientProfile: { kind: "self" } };
  }
  const account = isObjectId(dependentId)
    ? await userModel.findById(userId).select("dependents")
    : null;
  const dependent = account?.dependents?.find(
    (item) => String(item._id) === dependentId && !item.archived
  );
  if (!dependent) return { message: "Family member not found" };
  return {
    patientProfile: {
      kind: "dependent",
      dependentId: String(dependent._id),
      name: dependent.name,
      relationship: dependent.relationship,
      dob: dependent.dob,
      gender: dependent.gender,
    },
  };
};
