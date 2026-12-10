import express from "express";
import { passwordChangeBody } from "../validation/schemas.js";
import { changePharmacyStaffPassword } from "../controllers/passwordController.js";
import authPharmacyStaff, { requirePharmacyRole } from "../middleware/authPharmacyStaff.js";
import { validate } from "../middleware/validate.js";
import {
  adjustMedicineStock,
  getPharmacyAnalytics,
  getPharmacyProfile,
  listMedicines,
  listPharmacyOrders,
  loginPharmacyStaff,
  logoutPharmacyStaff,
  recordPharmacyPayment,
  saveMedicine,
  savePharmacySettings,
  setMedicineActive,
  updatePharmacyOrderStatus,
  verifyPharmacyPrescription,
} from "../controllers/pharmacyController.js";
import {
  medicineActiveBody,
  medicineBody,
  medicineStockBody,
  pharmacyAnalyticsQuery,
  pharmacyLoginBody,
  pharmacyOrderIdBody,
  pharmacyOrderListQuery,
  pharmacyOrderStatusBody,
  pharmacySettingsBody,
  pharmacyVerifyBody,
} from "../validation/schemas.js";

// Phase 6B: pharmacy portal (`phtoken` header).
const pharmacyStaffRouter = express.Router();
const manager = requirePharmacyRole("manager");
const pharmacist = requirePharmacyRole("pharmacist");

pharmacyStaffRouter.post("/login", validate({ body: pharmacyLoginBody, status: 401 }), loginPharmacyStaff);
pharmacyStaffRouter.post("/logout", authPharmacyStaff, logoutPharmacyStaff);
pharmacyStaffRouter.post("/change-password", authPharmacyStaff, validate({ body: passwordChangeBody }), changePharmacyStaffPassword);
pharmacyStaffRouter.get("/me", authPharmacyStaff, getPharmacyProfile);

pharmacyStaffRouter.get("/medicines", authPharmacyStaff, listMedicines);
pharmacyStaffRouter.post("/medicines", authPharmacyStaff, manager, validate({ body: medicineBody }), saveMedicine);
pharmacyStaffRouter.post("/medicines/active", authPharmacyStaff, manager, validate({ body: medicineActiveBody }), setMedicineActive);
pharmacyStaffRouter.post("/medicines/stock", authPharmacyStaff, manager, validate({ body: medicineStockBody }), adjustMedicineStock);
pharmacyStaffRouter.post("/settings", authPharmacyStaff, manager, validate({ body: pharmacySettingsBody }), savePharmacySettings);

pharmacyStaffRouter.get("/orders", authPharmacyStaff, validate({ query: pharmacyOrderListQuery }), listPharmacyOrders);
pharmacyStaffRouter.post("/orders/status", authPharmacyStaff, validate({ body: pharmacyOrderStatusBody }), updatePharmacyOrderStatus);
pharmacyStaffRouter.post("/orders/verify", authPharmacyStaff, pharmacist, validate({ body: pharmacyVerifyBody }), verifyPharmacyPrescription);
pharmacyStaffRouter.post("/orders/payment", authPharmacyStaff, validate({ body: pharmacyOrderIdBody }), recordPharmacyPayment);

pharmacyStaffRouter.get("/analytics", authPharmacyStaff, validate({ query: pharmacyAnalyticsQuery }), getPharmacyAnalytics);

export default pharmacyStaffRouter;
