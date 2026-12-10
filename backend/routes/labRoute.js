import express from "express";
import authUser from "../middleware/authUser.js";
import { validate } from "../middleware/validate.js";
import {
  bookLabOrder,
  cancelMyLabOrder,
  getLabCatalog,
  getMyLabReportLink,
  listLabs,
  listMyLabOrders,
  listMyLabReferrals,
  setLabOrderSharing,
} from "../controllers/patientLabController.js";
import { labBookingBody, labOrderIdBody, labShareBody } from "../validation/schemas.js";

// Phase 6A: laboratories for patients. Browsing labs and prices is public;
// everything about a patient's own bookings needs the patient token.
const labRouter = express.Router();

labRouter.get("/", listLabs);
labRouter.get("/catalog/:providerId", getLabCatalog);
labRouter.get("/my/referrals", authUser, listMyLabReferrals);
labRouter.get("/my/orders", authUser, listMyLabOrders);
labRouter.post("/my/orders", authUser, validate({ body: labBookingBody }), bookLabOrder);
labRouter.post("/my/orders/cancel", authUser, validate({ body: labOrderIdBody }), cancelMyLabOrder);
labRouter.post("/my/orders/share", authUser, validate({ body: labShareBody }), setLabOrderSharing);
labRouter.post("/my/orders/report-link", authUser, validate({ body: labOrderIdBody }), getMyLabReportLink);

export default labRouter;
