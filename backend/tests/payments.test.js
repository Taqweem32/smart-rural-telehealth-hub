import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import labOrderModel from "../model/labOrderModel.js";
import notificationModel from "../model/notificationModel.js";
import paymentModel from "../model/paymentModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import { notify } from "../utils/notifications.js";
import {
  clearRegisteredPaymentProviders,
  getActivePaymentProvider,
  paymentOptionsView,
  registerPaymentProvider,
} from "../utils/payments/providers.js";
import { confirmPayment, markRefundDueForOrder, startCheckout } from "../utils/payments/paymentService.js";
import {
  completeDemoPayment,
  paymentWebhook,
  recordPaymentRefund,
} from "../controllers/paymentController.js";
import { cancelMyLabOrder } from "../controllers/patientLabController.js";
import { cancelMyPharmacyOrder } from "../controllers/patientPharmacyController.js";
import { summarizeLabOrders } from "../utils/labOrders.js";
import { summarizePharmacyOrders } from "../utils/pharmacyOrders.js";
import { permissionsForAdminRole as adminPermissions } from "../config/permissions.js";
import { demoPaymentBody, paymentCheckoutBody, paymentRefundBody } from "../validation/schemas.js";
import { up, down } from "../migrations/20261202000000-payments.js";

const ids = {
  user: "65f5000000000000000000a1",
  other: "65f5000000000000000000a2",
  appointment: "65f5000000000000000000b1",
  lab: "65f5000000000000000000c1",
  pharmacy: "65f5000000000000000000d1",
  payment: "65f5000000000000000000e1",
};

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

const withEnv = async (values, run) => {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  notify.allowWithoutConnection = true;
  try {
    await run();
  } finally {
    notify.allowWithoutConnection = false;
    for (const [target, key, value] of originals) target[key] = value;
  }
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

const approvedAppointment = (extra = {}) => ({
  _id: ids.appointment,
  userId: ids.user,
  approvalStatus: "approved",
  cancelled: false,
  isCompleted: false,
  payment: false,
  amount: 1500,
  docData: { name: "Dr. A" },
  scheduledAt: new Date(Date.now() + 3 * 3600 * 1000),
  ...extra,
});

test("no payment provider unless demo mode is on outside production", async () => {
  await withEnv({ PAYMENT_MODE: undefined, NODE_ENV: undefined }, async () => {
    assert.equal(getActivePaymentProvider(), null);
    assert.deepEqual(paymentOptionsView(), { available: false, provider: null });
  });
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "production" }, async () => {
    assert.equal(getActivePaymentProvider(), null);
  });
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "development" }, async () => {
    const view = paymentOptionsView();
    assert.equal(view.available, true);
    assert.equal(view.provider.name, "demo");
    assert.equal(view.provider.isTest, true);
  });
});

test("checkout without a provider is refused before touching any item", async () => {
  await withEnv({ PAYMENT_MODE: undefined }, async () => {
    await withStubs(
      [[appointmentModel, "findById", async () => { throw new Error("must not load"); }]],
      async () => {
        const result = await startCheckout({ purpose: "appointment", targetId: ids.appointment, userId: ids.user });
        assert.equal(result.status, 503);
      }
    );
  });
});

test("checkout takes the amount from the appointment and only for its own patient", async () => {
  const created = [];
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "test" }, async () => {
    await withStubs(
      [
        [appointmentModel, "findById", async () => approvedAppointment()],
        [paymentModel, "findOne", async () => null],
        [paymentModel, "create", async (doc) => { created.push(doc); return { _id: ids.payment, ...doc }; }],
      ],
      async () => {
        const other = await startCheckout({ purpose: "appointment", targetId: ids.appointment, userId: ids.other });
        assert.equal(other.status, 404);
        const result = await startCheckout({ purpose: "appointment", targetId: ids.appointment, userId: ids.user });
        assert.equal(result.status, 200);
        assert.equal(created.length, 1);
        assert.equal(created[0].amountRs, 1500);
        assert.equal(created[0].provider, "demo");
        assert.equal(created[0].isTest, true);
        assert.equal(result.checkout.kind, "demo");
      }
    );
  });
});

test("an open attempt for the same item is reused; unpayable items are refused", async () => {
  let creates = 0;
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "test" }, async () => {
    await withStubs(
      [
        [paymentModel, "findOne", async () => ({ _id: ids.payment, amountRs: 900, status: "pending" })],
        [paymentModel, "create", async () => { creates += 1; }],
        [labOrderModel, "findById", async () => ({ _id: ids.lab, userId: ids.user, status: "booked", totalRs: 900, payment: { status: "unpaid" } })],
        [
          pharmacyOrderModel,
          "findById",
          async () => ({ _id: ids.pharmacy, userId: ids.user, status: "pending-verification", totalRs: 300, payment: { status: "unpaid" } }),
        ],
      ],
      async () => {
        const lab = await startCheckout({ purpose: "lab-order", targetId: ids.lab, userId: ids.user });
        assert.equal(lab.status, 200);
        assert.equal(String(lab.payment._id), ids.payment);
        assert.equal(creates, 0);
        // Pharmacy orders are paid only after the prescription check.
        const rx = await startCheckout({ purpose: "pharmacy-order", targetId: ids.pharmacy, userId: ids.user });
        assert.equal(rx.status, 409);
      }
    );
  });
});

test("confirming marks the item paid once; a repeat changes nothing", async () => {
  let paymentState = "pending";
  let appointmentUpdate;
  const notices = [];
  await withStubs(
    [
      [
        paymentModel,
        "findOneAndUpdate",
        async (filter, update) => {
          if (filter.status !== paymentState) return null;
          paymentState = update.$set.status;
          return { _id: ids.payment, userId: ids.user, purpose: "appointment", targetId: ids.appointment, provider: "demo", isTest: true, payeeName: "Dr. A", status: paymentState };
        },
      ],
      [appointmentModel, "findOneAndUpdate", async (filter, update) => { appointmentUpdate = { filter, update }; return { _id: ids.appointment }; }],
      [notificationModel, "create", async (doc) => { notices.push(doc); return doc; }],
    ],
    async () => {
      const first = await confirmPayment(ids.payment, { outcome: "paid", providerReference: "R1" });
      const again = await confirmPayment(ids.payment, { outcome: "paid", providerReference: "R1" });
      await settle();
      assert.equal(first.result, "paid");
      assert.equal(again.result, "already-processed");
      assert.equal(appointmentUpdate.filter.payment, false);
      assert.equal(appointmentUpdate.filter.cancelled, false);
      assert.equal(appointmentUpdate.update.paymentStatus, "paid");
      assert.equal(appointmentUpdate.update.paymentProvider, "demo");
      assert.equal(notices.length, 1);
      assert.equal(notices[0].type, "payment-received");
      assert.equal(notices[0].params.test, "yes");
    }
  );
});

test("money taken for an item that was cancelled meanwhile is marked for refund", async () => {
  const updates = [];
  await withStubs(
    [
      [
        paymentModel,
        "findOneAndUpdate",
        async (filter, update) => {
          updates.push(update);
          return { _id: ids.payment, userId: ids.user, purpose: "pharmacy-order", targetId: ids.pharmacy, provider: "demo", status: "paid" };
        },
      ],
      [pharmacyOrderModel, "findOneAndUpdate", async () => null],
    ],
    async () => {
      const result = await confirmPayment(ids.payment, { outcome: "paid" });
      assert.equal(result.result, "refund-due");
      assert.equal(updates[1].$set.refund.status, "due");
    }
  );
});

test("a failed payment leaves the item unpaid", async () => {
  await withStubs(
    [
      [paymentModel, "findOneAndUpdate", async (_filter, update) => ({ _id: ids.payment, ...update.$set })],
      [appointmentModel, "findOneAndUpdate", async () => { throw new Error("must not mark the visit"); }],
    ],
    async () => {
      const result = await confirmPayment(ids.payment, { outcome: "failed", reason: "Declined" });
      assert.equal(result.result, "failed");
      assert.equal(result.payment.status, "failed");
    }
  );
});

test("the test result screen works only in demo mode and only for the patient's own payment", async () => {
  await withEnv({ PAYMENT_MODE: undefined }, async () => {
    const res = createResponse();
    await completeDemoPayment({ userId: ids.user, body: { paymentId: ids.payment, outcome: "paid" } }, res);
    assert.equal(res.statusCode, 503);
  });
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "test" }, async () => {
    let lookup;
    await withStubs(
      [[paymentModel, "findOne", async (filter) => { lookup = filter; return null; }]],
      async () => {
        const res = createResponse();
        await completeDemoPayment({ userId: ids.other, body: { paymentId: ids.payment, outcome: "paid" }, headers: {} }, res);
        assert.equal(res.statusCode, 404);
        assert.equal(lookup.userId, ids.other);
        assert.equal(lookup.provider, "demo");
      }
    );
  });
});

test("callbacks: unknown or test providers are refused; a registered provider must verify the request", async () => {
  await withEnv({ PAYMENT_MODE: "demo", NODE_ENV: "test" }, async () => {
    const demo = createResponse();
    await paymentWebhook({ params: { provider: "demo" }, body: { paymentId: ids.payment } }, demo);
    assert.equal(demo.statusCode, 404);
    const unknown = createResponse();
    await paymentWebhook({ params: { provider: "jazzcash" }, body: {} }, unknown);
    assert.equal(unknown.statusCode, 404);

    registerPaymentProvider({ name: "fakegateway", label: "x", isTest: false, createCheckout: () => ({}), parseWebhook: () => null });
    try {
      const forged = createResponse();
      await paymentWebhook({ params: { provider: "fakegateway" }, body: { paymentId: ids.payment, outcome: "paid" } }, forged);
      assert.equal(forged.statusCode, 400);
    } finally {
      clearRegisteredPaymentProviders();
    }
  });
});

test("staff cancelling an order paid online marks its payment for refund; cash orders are untouched", async () => {
  let filter;
  await withStubs(
    [[paymentModel, "findOneAndUpdate", async (f) => { filter = f; return { _id: ids.payment }; }]],
    async () => {
      assert.equal(await markRefundDueForOrder({ payment: { method: "cash", status: "paid" } }, "x"), null);
      assert.equal(filter, undefined);
      await markRefundDueForOrder({ payment: { method: "online", paymentId: ids.payment } }, "cancelled-by-pharmacy");
      assert.equal(filter._id, ids.payment);
      assert.equal(filter.status, "paid");
      assert.equal(filter["refund.status"], "none");
    }
  );
});

test("patients cannot cancel lab or pharmacy orders paid online", async () => {
  const filters = [];
  await withStubs(
    [
      [labOrderModel, "findOneAndUpdate", async (f) => { filters.push(f); return null; }],
      [pharmacyOrderModel, "findOneAndUpdate", async (f) => { filters.push(f); return null; }],
    ],
    async () => {
      await cancelMyLabOrder({ userId: ids.user, body: { orderId: ids.lab }, headers: {} }, createResponse());
      await cancelMyPharmacyOrder({ userId: ids.user, body: { orderId: ids.pharmacy }, headers: {} }, createResponse());
      for (const f of filters) assert.deepEqual(f["payment.method"], { $ne: "online" });
    }
  );
});

test("admins record a refund only where one is due", async () => {
  let filter;
  await withStubs(
    [[paymentModel, "findOneAndUpdate", async (f) => { filter = f; return null; }]],
    async () => {
      const res = createResponse();
      await recordPaymentRefund(
        { admin: { id: "admin-1", name: "Admin" }, body: { paymentId: ids.payment, note: "Bank transfer" }, headers: {} },
        res
      );
      assert.equal(res.statusCode, 409);
      assert.equal(filter.status, "paid");
      assert.equal(filter["refund.status"], "due");
    }
  );
});

test("dashboards count cash, real online and test payments separately", () => {
  const orders = [
    { status: "completed", totalRs: 100, payment: { status: "paid", method: "cash" }, createdAt: new Date() },
    { status: "completed", totalRs: 200, payment: { status: "paid", method: "online", isTest: false }, createdAt: new Date() },
    { status: "completed", totalRs: 400, payment: { status: "paid", method: "online", isTest: true }, createdAt: new Date() },
  ];
  for (const summary of [summarizePharmacyOrders(orders), summarizeLabOrders(orders)]) {
    assert.equal(summary.totals.paid, 2);
    assert.equal(summary.totals.paidRs, 100);
    assert.equal(summary.totals.paidOnlineRs, 200);
    assert.equal(summary.totals.testPayments, 1);
  }
});

test("payment permissions: viewers read, only full admins record refunds", () => {
  assert.ok(adminPermissions("viewer").includes("payments:read"));
  assert.equal(adminPermissions("viewer").includes("payments:refund"), false);
  assert.ok(adminPermissions("admin").includes("payments:refund"));
});

test("payment request schemas", () => {
  assert.equal(paymentCheckoutBody.safeParse({ purpose: "appointment", targetId: ids.appointment }).success, true);
  assert.equal(paymentCheckoutBody.safeParse({ purpose: "appointment", targetId: ids.appointment, amountRs: 1 }).data.amountRs, undefined);
  assert.equal(paymentCheckoutBody.safeParse({ purpose: "gift", targetId: ids.appointment }).success, false);
  assert.equal(demoPaymentBody.safeParse({ paymentId: ids.payment, outcome: "refunded" }).success, false);
  assert.equal(paymentRefundBody.safeParse({ paymentId: ids.payment, note: "" }).success, false);
});

test("payments migration creates and drops only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (_keys, options) => created.push([name, options.name]),
      dropIndex: async (indexName) => dropped.push([name, indexName]),
    }),
  };
  await up(db);
  await down(db);
  assert.equal(created.length, 4);
  assert.ok(created.every(([collection]) => collection === "payments"));
  assert.deepEqual(created, dropped);
});
