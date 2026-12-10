import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changeLabStaffPassword } from "../controllers/passwordController.js";
import authLabStaff, { requireLabRole } from "../middleware/authLabStaff.js";
import { validate } from "../middleware/validate.js";
import { uploadDocument } from "../middleware/multer.js";
import {
  getLabAnalytics,
  getLabProfile,
  getLabReportLink,
  listLabOrders,
  listLabTests,
  loginLabStaff,
  logoutLabStaff,
  publishLabReport,
  recordLabPayment,
  saveLabSettings,
  saveLabTest,
  setLabTestActive,
  updateLabOrderStatus,
  uploadLabReport,
} from "../controllers/labController.js";
import {
  labAnalyticsQuery,
  labLoginBody,
  labOrderIdBody,
  labOrderListQuery,
  labOrderStatusBody,
  labReportLinkBody,
  labSettingsBody,
  labTestActiveBody,
  labTestBody,
} from "../validation/schemas.js";

// Phase 6A: laboratory portal (`ltoken` header).
const labStaffRouter = express.Router();
const manager = requireLabRole("manager");
const pathologist = requireLabRole("pathologist");

labStaffRouter.post("/login", validate({ body: labLoginBody, status: 401 }), loginLabStaff);
labStaffRouter.post("/logout", authLabStaff, logoutLabStaff);
labStaffRouter.post("/change-password", authLabStaff, validate({ body: passwordChangeBody }), changeLabStaffPassword);
labStaffRouter.get("/me", authLabStaff, getLabProfile);

labStaffRouter.get("/tests", authLabStaff, listLabTests);
labStaffRouter.post("/tests", authLabStaff, manager, validate({ body: labTestBody }), saveLabTest);
labStaffRouter.post("/tests/active", authLabStaff, manager, validate({ body: labTestActiveBody }), setLabTestActive);
labStaffRouter.post("/settings", authLabStaff, manager, validate({ body: labSettingsBody }), saveLabSettings);

labStaffRouter.get("/orders", authLabStaff, validate({ query: labOrderListQuery }), listLabOrders);
labStaffRouter.post("/orders/status", authLabStaff, validate({ body: labOrderStatusBody }), updateLabOrderStatus);
labStaffRouter.post("/orders/payment", authLabStaff, validate({ body: labOrderIdBody }), recordLabPayment);
labStaffRouter.post("/orders/:orderId/report", authLabStaff, uploadDocument("file"), uploadLabReport);
labStaffRouter.post("/orders/publish", authLabStaff, pathologist, validate({ body: labOrderIdBody }), publishLabReport);
labStaffRouter.post("/orders/report-link", authLabStaff, validate({ body: labReportLinkBody }), getLabReportLink);

labStaffRouter.get("/analytics", authLabStaff, validate({ query: labAnalyticsQuery }), getLabAnalytics);

export default labStaffRouter;
