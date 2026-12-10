import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changeDoctorPassword } from "../controllers/passwordController.js";
import {
  appointmentsDoctor,
  appointmentApprove,
  doctorList,
  loginDoctor,
  logoutDoctor,
  appointmentComplete,
  appointmentCancel,
  doctorDashboard,
  doctorProfile,
  updateDoctorProfile,
  registerDoctor,
} from "../controllers/doctorController.js";
import authDoctor from "../middleware/authDoctor.js";
import { uploadImage } from "../middleware/multer.js";
import {
  getClinicalRecordHistory,
  getDoctorClinicalRecord,
  saveDoctorClinicalRecord,
} from "../controllers/clinicalRecordController.js";
import { getSharedRecordsForDoctor } from "../controllers/recordSharingController.js";
import { listDoctorReviews } from "../controllers/doctorReviewController.js";
import {
  answerForumQuestion,
  getForumQuestionForDoctor,
  listForumQuestionsForDoctor,
} from "../controllers/healthForumController.js";
import { submitDoctorCredentials } from "../controllers/doctorCredentialController.js";
import { getPatientSummaryForDoctor } from "../controllers/patientHealthController.js";
import { getDoctorEarnings } from "../controllers/doctorEarningsController.js";
import { getHubIntakeForDoctor } from "../controllers/hubIntakeController.js";
import {
  getDocumentLinkForDoctor,
  listDocumentsForDoctor,
} from "../controllers/hubOperationsController.js";
import { validate } from "../middleware/validate.js";
import {
  doctorAvailabilityQuery,
  doctorEarningsQuery,
  doctorScheduleBody,
  documentIdBody,
  forumAnswerBody,
  forumListQuery,
  instantAvailabilityBody,
  labOrderIdBody,
} from "../validation/schemas.js";
import {
  getLabReportLinkForDoctor,
  listLabOrdersForDoctor,
} from "../controllers/patientLabController.js";
import {
  getDoctorWaitingRoom,
  getInstantAvailability,
  setInstantAvailability,
} from "../controllers/telemedicineController.js";
import {
  getDoctorAvailability,
  getDoctorSchedule,
  markPatientNoShow,
  recordClinicPayment,
  updateDoctorSchedule,
} from "../controllers/doctorScheduleController.js";

const doctorRouter = express.Router();

doctorRouter.get("/list", doctorList);
doctorRouter.get(
  "/availability/:docId",
  validate({ query: doctorAvailabilityQuery }),
  getDoctorAvailability
);
doctorRouter.get("/schedule", authDoctor, getDoctorSchedule);
doctorRouter.post(
  "/schedule",
  authDoctor,
  validate({ body: doctorScheduleBody }),
  updateDoctorSchedule
);
doctorRouter.post("/mark-no-show", authDoctor, markPatientNoShow);
doctorRouter.get("/instant", authDoctor, getInstantAvailability);
doctorRouter.post(
  "/instant",
  authDoctor,
  validate({ body: instantAvailabilityBody }),
  setInstantAvailability
);
doctorRouter.get("/waiting-room", authDoctor, getDoctorWaitingRoom);
doctorRouter.get("/hub-intake/:appointmentId", authDoctor, getHubIntakeForDoctor);
doctorRouter.get("/hub-documents/:appointmentId", authDoctor, listDocumentsForDoctor);
doctorRouter.post(
  "/hub-documents/link",
  authDoctor,
  validate({ body: documentIdBody }),
  getDocumentLinkForDoctor
);
// Phase 6A: lab reports the patient chose to share with this doctor.
doctorRouter.get("/lab-orders/:appointmentId", authDoctor, listLabOrdersForDoctor);
doctorRouter.post(
  "/lab-orders/report-link",
  authDoctor,
  validate({ body: labOrderIdBody }),
  getLabReportLinkForDoctor
);
doctorRouter.post("/clinic-payment", authDoctor, recordClinicPayment);
doctorRouter.get("/reviews/:docId", listDoctorReviews);
doctorRouter.post("/login", loginDoctor);
doctorRouter.post("/logout", authDoctor, logoutDoctor);
doctorRouter.post("/change-password", authDoctor, validate({ body: passwordChangeBody }), changeDoctorPassword);
doctorRouter.post("/register", uploadImage("image"), registerDoctor);
doctorRouter.get("/appointments", authDoctor, appointmentsDoctor);
doctorRouter.post("/approve-appointment", authDoctor, appointmentApprove);
doctorRouter.post("/complete-appointment", authDoctor, appointmentComplete);
doctorRouter.post("/cancel-appointment", authDoctor, appointmentCancel);
doctorRouter.get("/dashboard", authDoctor, doctorDashboard);
doctorRouter.get(
  "/earnings",
  authDoctor,
  validate({ query: doctorEarningsQuery }),
  getDoctorEarnings
);
doctorRouter.get("/profile", authDoctor, doctorProfile);
doctorRouter.post("/update-profile", authDoctor, updateDoctorProfile);
doctorRouter.post("/credentials", authDoctor, submitDoctorCredentials);
doctorRouter.get(
  "/patient-summary/:appointmentId",
  authDoctor,
  getPatientSummaryForDoctor
);
doctorRouter.get(
  "/clinical-record/:appointmentId",
  authDoctor,
  getDoctorClinicalRecord
);
doctorRouter.post(
  "/clinical-record/:appointmentId",
  authDoctor,
  saveDoctorClinicalRecord
);
// Phase 8C: earlier versions of a visit record, and records shared by consent
doctorRouter.get(
  "/clinical-record/:appointmentId/history",
  authDoctor,
  getClinicalRecordHistory
);
doctorRouter.get("/shared-records/:appointmentId", authDoctor, getSharedRecordsForDoctor);

// Health forum: questions from patients (asker never shown) and answers.
doctorRouter.get(
  "/forum/questions",
  authDoctor,
  validate({ query: forumListQuery }),
  listForumQuestionsForDoctor
);
doctorRouter.get("/forum/questions/:questionId", authDoctor, getForumQuestionForDoctor);
doctorRouter.post(
  "/forum/answers",
  authDoctor,
  validate({ body: forumAnswerBody }),
  answerForumQuestion
);

export default doctorRouter;
