import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changeAdminPassword } from "../controllers/passwordController.js";
import {
  addDoctor,
  allDoctors,
  loginAdmin,
  appointmentsAdmin,
  appointmentCancel,
  adminDashboard,
  reviewDoctor,
  updateDoctor,
  deleteDoctor,
  allHubs,
  saveHub,
  setHubActive,
  createHubStaff,
  setHubStaffActive,
  setHubStaffRole,
} from "../controllers/adminController.js";
import {
  createAdmin,
  getAdminMe,
  listAdmins,
  listAuditLogs,
  logoutAdmin,
  lookupAccounts,
  updateAdmin,
} from "../controllers/adminAccountController.js";
import {
  accountLookupQuery,
  adminHubAnalyticsQuery,
  hubResourceActiveBody,
  hubResourceBody,
  hubResourceListQuery,
  hubStaffRoleBody,
  labStaffActiveBody,
  labStaffCreateBody,
  labStaffListQuery,
  labStaffRoleBody,
  pharmacyStaffActiveBody,
  pharmacyStaffCreateBody,
  pharmacyStaffListQuery,
  pharmacyStaffRoleBody,
  adminPaymentListQuery,
  paymentRefundBody,
  adminAnalyticsQuery,
} from "../validation/schemas.js";
import { listPaymentsForAdmin, recordPaymentRefund } from "../controllers/paymentController.js";
import { listForumForAdmin, moderateForumPost } from "../controllers/healthForumController.js";
import { adminForumListQuery, forumModerateBody } from "../validation/schemas.js";
import { getPlatformAnalytics } from "../controllers/platformAnalyticsController.js";
import {
  getAssistantEvaluation,
  getAssistantOverview,
  getAssistantTestQuestions,
  listAssistantEvaluations,
  reviewAssistantResult,
  startAssistantEvaluation,
  stopAssistantEvaluation,
} from "../controllers/assistantAdminController.js";
import {
  adminAssistantEvalRunBody,
  adminAssistantEvalStartBody,
  adminAssistantOverviewQuery,
  adminAssistantReviewBody,
} from "../validation/schemas.js";
import {
  createPharmacyStaff,
  listPharmacyStaff,
  setPharmacyStaffActive,
  setPharmacyStaffRole,
} from "../controllers/pharmacyAdminController.js";
import {
  createLabStaff,
  listLabStaff,
  setLabStaffActive,
  setLabStaffRole,
} from "../controllers/labAdminController.js";
import {
  getUtilizationForAdmin,
  listResourcesForAdmin,
  saveResource,
  setResourceActive,
} from "../controllers/hubOperationsController.js";
import { validate } from "../middleware/validate.js";
import { uploadImage } from "../middleware/multer.js";
import { reviewDoctorCredentials } from "../controllers/doctorCredentialController.js";
import {
  listReviewsForAdmin,
  moderateReview,
} from "../controllers/doctorReviewController.js";
import authAdmin, { requirePermission } from "../middleware/authAdmin.js";
import { permissions as p } from "../config/permissions.js";
import { changeAvailabilities } from "../controllers/doctorController.js";
import {
  listAllServiceProviders,
  saveServiceProvider,
  setServiceProviderActive,
} from "../controllers/serviceProviderController.js";

const adminRouter = express.Router();
const can = (permission) => [authAdmin, requirePermission(permission)];

// Session
adminRouter.post("/login", loginAdmin);
adminRouter.post("/logout", authAdmin, logoutAdmin);
adminRouter.post("/change-password", authAdmin, validate({ body: passwordChangeBody }), changeAdminPassword);
adminRouter.get("/me", authAdmin, getAdminMe);

// Administrator accounts and audit trail
adminRouter.get("/admins", can(p.adminsManage), listAdmins);
adminRouter.post("/admins", can(p.adminsManage), createAdmin);
adminRouter.post("/admins/update", can(p.adminsManage), updateAdmin);
adminRouter.get("/audit-logs", can(p.auditRead), listAuditLogs);
adminRouter.get(
  "/accounts",
  can(p.accountsRead),
  validate({ query: accountLookupQuery }),
  lookupAccounts
);

// Doctors
adminRouter.post("/add-doctor", can(p.doctorsWrite), uploadImage("image"), addDoctor);
adminRouter.post("/all-doctors", can(p.doctorsRead), allDoctors);
adminRouter.post("/review-doctor", can(p.doctorsReview), reviewDoctor);
adminRouter.post("/update-doctor", can(p.doctorsWrite), uploadImage("image"), updateDoctor);
adminRouter.post("/delete-doctor", can(p.doctorsWrite), deleteDoctor);
adminRouter.post("/change-availability", can(p.doctorsWrite), changeAvailabilities);
adminRouter.post(
  "/doctor-credentials/review",
  can(p.doctorsReview),
  reviewDoctorCredentials
);

// Patient reviews of doctors
adminRouter.get("/reviews", can(p.reviewsRead), listReviewsForAdmin);
adminRouter.post("/reviews/moderate", can(p.reviewsModerate), moderateReview);

// Health forum moderation (hide or show again; nothing is deleted)
adminRouter.get("/forum", can(p.forumRead), validate({ query: adminForumListQuery }), listForumForAdmin);
adminRouter.post(
  "/forum/moderate",
  can(p.forumModerate),
  validate({ body: forumModerateBody }),
  moderateForumPost
);

// Hubs and hub staff
adminRouter.get("/hubs", can(p.hubsRead), allHubs);
adminRouter.post("/hubs", can(p.hubsWrite), saveHub);
adminRouter.post("/hubs/active", can(p.hubsWrite), setHubActive);
adminRouter.post("/hub-staff", can(p.hubStaffWrite), createHubStaff);
adminRouter.post("/hub-staff/active", can(p.hubStaffWrite), setHubStaffActive);
adminRouter.post(
  "/hub-staff/role",
  can(p.hubStaffWrite),
  validate({ body: hubStaffRoleBody }),
  setHubStaffRole
);
// Phase 5B: hub equipment and utilization
adminRouter.get(
  "/hub-resources",
  can(p.hubsRead),
  validate({ query: hubResourceListQuery }),
  listResourcesForAdmin
);
adminRouter.post(
  "/hub-resources",
  can(p.hubsWrite),
  validate({ body: hubResourceBody }),
  saveResource
);
adminRouter.post(
  "/hub-resources/active",
  can(p.hubsWrite),
  validate({ body: hubResourceActiveBody }),
  setResourceActive
);
adminRouter.get(
  "/hub-utilization",
  can(p.hubsRead),
  validate({ query: adminHubAnalyticsQuery }),
  getUtilizationForAdmin
);

// Pharmacy and laboratory directory
adminRouter.get("/service-providers", can(p.providersRead), listAllServiceProviders);
adminRouter.post("/service-providers", can(p.providersWrite), saveServiceProvider);
adminRouter.post(
  "/service-providers/active",
  can(p.providersWrite),
  setServiceProviderActive
);

// Phase 6A: laboratory staff accounts
adminRouter.get(
  "/lab-staff",
  can(p.providersRead),
  validate({ query: labStaffListQuery }),
  listLabStaff
);
adminRouter.post(
  "/lab-staff",
  can(p.providersWrite),
  validate({ body: labStaffCreateBody }),
  createLabStaff
);
adminRouter.post(
  "/lab-staff/active",
  can(p.providersWrite),
  validate({ body: labStaffActiveBody }),
  setLabStaffActive
);
adminRouter.post(
  "/lab-staff/role",
  can(p.providersWrite),
  validate({ body: labStaffRoleBody }),
  setLabStaffRole
);

// Phase 6B: pharmacy staff accounts
adminRouter.get(
  "/pharmacy-staff",
  can(p.providersRead),
  validate({ query: pharmacyStaffListQuery }),
  listPharmacyStaff
);
adminRouter.post(
  "/pharmacy-staff",
  can(p.providersWrite),
  validate({ body: pharmacyStaffCreateBody }),
  createPharmacyStaff
);
adminRouter.post(
  "/pharmacy-staff/active",
  can(p.providersWrite),
  validate({ body: pharmacyStaffActiveBody }),
  setPharmacyStaffActive
);
adminRouter.post(
  "/pharmacy-staff/role",
  can(p.providersWrite),
  validate({ body: pharmacyStaffRoleBody }),
  setPharmacyStaffRole
);

// Phase 7B: payments ledger and refunds recorded outside the platform
adminRouter.get(
  "/payments",
  can(p.paymentsRead),
  validate({ query: adminPaymentListQuery }),
  listPaymentsForAdmin
);
adminRouter.post(
  "/payments/refund",
  can(p.paymentsRefund),
  validate({ body: paymentRefundBody }),
  recordPaymentRefund
);

// Phase 7C: platform analytics
adminRouter.get(
  "/analytics",
  can(p.analyticsRead),
  validate({ query: adminAnalyticsQuery }),
  getPlatformAnalytics
);

// Phase A7: AI assistant totals, test question runs and reviews
adminRouter.get("/assistant/overview", can(p.assistantRead), validate({ query: adminAssistantOverviewQuery }), getAssistantOverview);
adminRouter.get("/assistant/questions", can(p.assistantRead), getAssistantTestQuestions);
adminRouter.get("/assistant/evaluations", can(p.assistantRead), listAssistantEvaluations);
adminRouter.get("/assistant/evaluations/:runId", can(p.assistantRead), getAssistantEvaluation);
adminRouter.post(
  "/assistant/evaluations",
  can(p.assistantEvaluate),
  validate({ body: adminAssistantEvalStartBody }),
  startAssistantEvaluation
);
adminRouter.post(
  "/assistant/evaluations/stop",
  can(p.assistantEvaluate),
  validate({ body: adminAssistantEvalRunBody }),
  stopAssistantEvaluation
);
adminRouter.post(
  "/assistant/evaluations/review",
  can(p.assistantReview),
  validate({ body: adminAssistantReviewBody }),
  reviewAssistantResult
);

// Appointments and overview
adminRouter.get("/appointments", can(p.appointmentsRead), appointmentsAdmin);
adminRouter.post("/cancel-appointments", can(p.appointmentsCancel), appointmentCancel);
adminRouter.get("/dashboard", can(p.dashboardRead), adminDashboard);

export default adminRouter;
