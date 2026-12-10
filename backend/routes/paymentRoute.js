import express from "express";
import authUser from "../middleware/authUser.js";
import { validate } from "../middleware/validate.js";
import { demoPaymentBody, paymentCheckoutBody } from "../validation/schemas.js";
import {
  completeDemoPayment,
  createCheckout,
  getPaymentOptions,
  listMyPayments,
  paymentWebhook,
} from "../controllers/paymentController.js";

// Phase 7B — mounted at /api/payments
const paymentRouter = express.Router();

paymentRouter.get("/options", getPaymentOptions);
paymentRouter.get("/my", authUser, listMyPayments);
paymentRouter.post(
  "/checkout",
  authUser,
  validate({ body: paymentCheckoutBody, status: 400 }),
  createCheckout
);
paymentRouter.post(
  "/demo/complete",
  authUser,
  validate({ body: demoPaymentBody, status: 400 }),
  completeDemoPayment
);
// Provider callbacks: no user session; the provider module verifies them.
paymentRouter.post("/webhook/:provider", paymentWebhook);

export default paymentRouter;
