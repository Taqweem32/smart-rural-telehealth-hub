import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changePatientPassword } from "../controllers/passwordController.js";
import {
  registerUser,
  loginUser,
  logoutUser,
  getProfile,
  updateProfile,
  bookAppointment,
  listAppointment,
  cancelAppointment,
  rescheduleUserAppointment,
  deferAppointmentPayment,
} from "../controllers/userController.js";
import authUser from "../middleware/authUser.js";
import { uploadImage } from "../middleware/multer.js";
import { getPatientClinicalRecord } from "../controllers/clinicalRecordController.js";
import { submitDoctorReview } from "../controllers/doctorReviewController.js";
import {
  addDependent,
  archiveDependent,
  updateDependent,
  updateHealthProfile,
} from "../controllers/patientHealthController.js";
import {
  reportDoctorNoShow,
  requestInstantConsultation,
} from "../controllers/telemedicineController.js";
import { validate } from "../middleware/validate.js";
import {
  appointmentIdBody,
  instantConsultationBody,
  recordShareBody,
} from "../validation/schemas.js";
import {
  getRecordSharingOptions,
  listMyRecordShares,
  revokeRecordShare,
  saveRecordShare,
} from "../controllers/recordSharingController.js";

const userRouter = express.Router();

userRouter.post("/register", registerUser);
userRouter.post("/login", loginUser);

userRouter.post("/logout", authUser, logoutUser);
userRouter.post("/change-password", authUser, validate({ body: passwordChangeBody }), changePatientPassword);
userRouter.get("/get-profile", authUser, getProfile);
userRouter.post(
  "/update-profile",
  authUser,
  uploadImage("image"),
  updateProfile
);
userRouter.post("/book-appointment", authUser, bookAppointment);
userRouter.get("/appointments", authUser, listAppointment);
userRouter.get(
  "/clinical-record/:appointmentId",
  authUser,
  getPatientClinicalRecord
);
userRouter.post("/cancel-appointment", authUser, cancelAppointment);
userRouter.post("/reschedule-appointment", authUser, rescheduleUserAppointment);
userRouter.post("/review-doctor", authUser, submitDoctorReview);
userRouter.post(
  "/instant-consultation",
  authUser,
  validate({ body: instantConsultationBody }),
  requestInstantConsultation
);
userRouter.post(
  "/report-doctor-no-show",
  authUser,
  validate({ body: appointmentIdBody }),
  reportDoctorNoShow
);

// Health details and family members
userRouter.post("/health-profile", authUser, updateHealthProfile);
userRouter.post("/dependents", authUser, addDependent);
userRouter.post("/dependents/update", authUser, updateDependent);
userRouter.post("/dependents/remove", authUser, archiveDependent);
userRouter.post("/payment/defer", authUser, deferAppointmentPayment);

// Phase 8C: sharing earlier visit records with a doctor (patient consent)
userRouter.get("/record-sharing", authUser, listMyRecordShares);
userRouter.get("/record-sharing/:appointmentId", authUser, getRecordSharingOptions);
userRouter.post("/record-sharing", authUser, validate({ body: recordShareBody }), saveRecordShare);
userRouter.post(
  "/record-sharing/revoke",
  authUser,
  validate({ body: appointmentIdBody }),
  revokeRecordShare
);

export default userRouter;
