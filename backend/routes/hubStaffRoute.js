import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changeHubStaffPassword } from "../controllers/passwordController.js";
import {
  bookForPatient,
  createPatientRoomToken,
  getHubDesk,
  loginHubStaff,
  logoutHubStaff,
  markHubCashReceived,
  submitHubReview,
  submitHubVisitOp,
} from "../controllers/hubStaffController.js";
import authHubStaff from "../middleware/authHubStaff.js";
import { validate } from "../middleware/validate.js";
import { uploadDocument } from "../middleware/multer.js";
import {
  documentIdBody,
  hubAnalyticsQuery,
  hubRescheduleBody,
  hubResourceStatusBody,
  hubVisitOpBody,
} from "../validation/schemas.js";
import {
  getDocumentLinkForStaff,
  getUtilizationForStaff,
  listDocumentsForStaff,
  listResourcesForStaff,
  removeDocumentForStaff,
  reportResourceStatus,
  rescheduleHubAppointment,
  uploadDocumentForStaff,
} from "../controllers/hubOperationsController.js";

const hubStaffRouter = express.Router();

hubStaffRouter.post("/login", loginHubStaff);
hubStaffRouter.post("/logout", authHubStaff, logoutHubStaff);
hubStaffRouter.post("/change-password", authHubStaff, validate({ body: passwordChangeBody }), changeHubStaffPassword);
hubStaffRouter.get("/desk", authHubStaff, getHubDesk);
hubStaffRouter.post("/appointments", authHubStaff, bookForPatient);
hubStaffRouter.post("/appointments/record-cash", authHubStaff, markHubCashReceived);
hubStaffRouter.post("/appointments/patient-room", authHubStaff, createPatientRoomToken);
hubStaffRouter.post("/appointments/review", authHubStaff, submitHubReview);
hubStaffRouter.post(
  "/visit-ops",
  authHubStaff,
  validate({ body: hubVisitOpBody }),
  submitHubVisitOp
);

// Phase 5B
hubStaffRouter.post(
  "/appointments/reschedule",
  authHubStaff,
  validate({ body: hubRescheduleBody }),
  rescheduleHubAppointment
);
hubStaffRouter.get("/resources", authHubStaff, listResourcesForStaff);
hubStaffRouter.post(
  "/resources/status",
  authHubStaff,
  validate({ body: hubResourceStatusBody }),
  reportResourceStatus
);
hubStaffRouter.get("/appointments/:appointmentId/documents", authHubStaff, listDocumentsForStaff);
hubStaffRouter.post(
  "/appointments/:appointmentId/documents",
  authHubStaff,
  uploadDocument("file"),
  uploadDocumentForStaff
);
hubStaffRouter.post(
  "/documents/link",
  authHubStaff,
  validate({ body: documentIdBody }),
  getDocumentLinkForStaff
);
hubStaffRouter.post(
  "/documents/remove",
  authHubStaff,
  validate({ body: documentIdBody }),
  removeDocumentForStaff
);
hubStaffRouter.get(
  "/utilization",
  authHubStaff,
  validate({ query: hubAnalyticsQuery }),
  getUtilizationForStaff
);

export default hubStaffRouter;
