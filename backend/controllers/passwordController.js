import userModel from "../model/userModel.js";
import doctorModel from "../model/doctorModel.js";
import adminModel from "../model/adminModel.js";
import hubStaffModel from "../model/hubStaffModel.js";
import labStaffModel from "../model/labStaffModel.js";
import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import { changePasswordHandler } from "../utils/passwords.js";

// Phase 8A: POST /api/<role>/change-password for each signed-in role. The
// account id always comes from the authenticated session, never the body.
export const changePatientPassword = changePasswordHandler({
  model: userModel,
  role: "patient",
  subject: (req) => req.userId,
});
export const changeDoctorPassword = changePasswordHandler({
  model: doctorModel,
  role: "doctor",
  subject: (req) => req.doctorId,
});
export const changeAdminPassword = changePasswordHandler({
  model: adminModel,
  role: "admin",
  subject: (req) => req.admin.id,
});
export const changeHubStaffPassword = changePasswordHandler({
  model: hubStaffModel,
  role: "hub-staff",
  subject: (req) => String(req.hubStaff._id),
});
export const changeLabStaffPassword = changePasswordHandler({
  model: labStaffModel,
  role: "lab-staff",
  subject: (req) => String(req.labStaff._id),
});
export const changePharmacyStaffPassword = changePasswordHandler({
  model: pharmacyStaffModel,
  role: "pharmacy-staff",
  subject: (req) => String(req.pharmacyStaff._id),
});
