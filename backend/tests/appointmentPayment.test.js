import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import { deferAppointmentPayment } from "../controllers/userController.js";
import userRouter from "../routes/userRoute.js";

// The Phase 2 demo endpoint (POST /api/user/payment/easypaisa/demo) was
// removed in Phase 8A; online payments go only through /api/payments
// (Phase 7B, tests/payments.test.js).

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("the legacy Easypaisa demo payment route no longer exists", () => {
  const paths = userRouter.stack.map((layer) => layer.route?.path).filter(Boolean);
  assert.equal(paths.includes("/payment/easypaisa/demo"), false);
});

test("payment defer marks only the authenticated patient's approved appointment", async () => {
  const originalFindById = appointmentModel.findById;
  const originalFindOneAndUpdate = appointmentModel.findOneAndUpdate;
  let updateDocument;
  let updateCalls = 0;
  appointmentModel.findById = async () => ({
    _id: "appointment-2",
    userId: "patient-2",
    approvalStatus: "approved",
    cancelled: false,
    isCompleted: false,
    payment: false,
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  appointmentModel.findOneAndUpdate = async (_filter, update) => {
    updateCalls += 1;
    updateDocument = update;
    return { _id: "appointment-2", ...update };
  };

  try {
    const unauthorizedResponse = createResponse();
    await deferAppointmentPayment(
      { body: { appointmentId: "appointment-2", userId: "another-patient" } },
      unauthorizedResponse
    );
    assert.equal(unauthorizedResponse.body.success, false);
    assert.equal(updateCalls, 0);

    const response = createResponse();
    await deferAppointmentPayment(
      { body: { appointmentId: "appointment-2", userId: "patient-2" } },
      response
    );
    assert.equal(response.body.success, true);
    assert.equal(updateCalls, 1);
    assert.deepEqual(updateDocument, { paymentStatus: "deferred" });
  } finally {
    appointmentModel.findById = originalFindById;
    appointmentModel.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
