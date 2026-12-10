import express from "express";
import authUser from "../middleware/authUser.js";
import { validate } from "../middleware/validate.js";
import {
  cancelMyPharmacyOrder,
  getPharmacyCatalog,
  listMyPharmacyOrders,
  listMyPrescriptions,
  listPharmacies,
  placePharmacyOrder,
  searchMedicines,
} from "../controllers/patientPharmacyController.js";
import { medicineSearchQuery, pharmacyOrderBody, pharmacyOrderIdBody } from "../validation/schemas.js";

// Phase 6B: pharmacies for patients. Browsing pharmacies, medicines and prices
// is public; everything about a patient's own orders needs the patient token.
const pharmacyRouter = express.Router();

pharmacyRouter.get("/", listPharmacies);
pharmacyRouter.get("/search", validate({ query: medicineSearchQuery }), searchMedicines);
pharmacyRouter.get("/catalog/:providerId", getPharmacyCatalog);
pharmacyRouter.get("/my/prescriptions", authUser, listMyPrescriptions);
pharmacyRouter.get("/my/orders", authUser, listMyPharmacyOrders);
pharmacyRouter.post("/my/orders", authUser, validate({ body: pharmacyOrderBody }), placePharmacyOrder);
pharmacyRouter.post("/my/orders/cancel", authUser, validate({ body: pharmacyOrderIdBody }), cancelMyPharmacyOrder);

export default pharmacyRouter;
