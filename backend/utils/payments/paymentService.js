import appointmentModel from "../../model/appointmentModel.js";
import labOrderModel from "../../model/labOrderModel.js";
import paymentModel from "../../model/paymentModel.js";
import pharmacyOrderModel from "../../model/pharmacyOrderModel.js";
import { notify } from "../notifications.js";
import { getActivePaymentProvider } from "./providers.js";

// Phase 7B. Online payments for visits, lab bookings and pharmacy orders.
// The amount always comes from the item itself. An item is marked paid only
// after the provider confirms the payment, through one guarded update, so a
// repeated confirmation (a retried callback) changes nothing.

// Pharmacy orders are paid after the prescription check, never before.
export const pharmacyPayableStatuses = ["confirmed", "preparing", "ready-for-pickup", "out-for-delivery"];

const notPayable = { status: 409, message: "This item cannot be paid online now" };

const loaders = {
  appointment: async (targetId, userId) => {
    const appointment = await appointmentModel.findById(targetId);
    if (!appointment || String(appointment.userId) !== String(userId)) return null;
    if (
      appointment.cancelled ||
      appointment.approvalStatus !== "approved" ||
      appointment.isCompleted ||
      appointment.payment ||
      (appointment.scheduledAt && new Date(appointment.scheduledAt).getTime() <= Date.now())
    ) {
      return notPayable;
    }
    return { amountRs: Number(appointment.amount) || 0, payeeName: appointment.docData?.name || "" };
  },
  "lab-order": async (targetId, userId) => {
    const order = await labOrderModel.findById(targetId);
    if (!order || String(order.userId) !== String(userId)) return null;
    if (order.status === "cancelled" || order.payment?.status === "paid") return notPayable;
    return { amountRs: Number(order.totalRs) || 0, payeeName: order.providerName || "" };
  },
  "pharmacy-order": async (targetId, userId) => {
    const order = await pharmacyOrderModel.findById(targetId);
    if (!order || String(order.userId) !== String(userId)) return null;
    if (!pharmacyPayableStatuses.includes(order.status) || order.payment?.status === "paid") {
      return notPayable;
    }
    return { amountRs: Number(order.totalRs) || 0, payeeName: order.providerName || "" };
  },
};

export const paymentView = (payment) => ({
  _id: payment._id,
  purpose: payment.purpose,
  targetId: payment.targetId,
  payeeName: payment.payeeName || "",
  amountRs: payment.amountRs,
  currency: payment.currency || "PKR",
  provider: payment.provider,
  isTest: Boolean(payment.isTest),
  status: payment.status,
  failureReason: payment.failureReason || "",
  paidAt: payment.paidAt || null,
  refund: { status: payment.refund?.status || "none", recordedAt: payment.refund?.recordedAt || null },
  createdAt: payment.createdAt,
});

export const startCheckout = async ({ purpose, targetId, userId }) => {
  const provider = getActivePaymentProvider();
  if (!provider) {
    return {
      status: 503,
      message: "Online payment is not available yet. You can pay at the clinic, laboratory or pharmacy.",
    };
  }
  const payable = await loaders[purpose](targetId, userId);
  if (!payable) return { status: 404, message: "Payment item not found" };
  if (payable.message) return payable;
  if (!(payable.amountRs > 0)) return notPayable;

  // Reuse an open attempt for the same item and amount (double clicks,
  // reopening the payment screen).
  const existing = await paymentModel.findOne({
    purpose,
    targetId: String(targetId),
    userId: String(userId),
    provider: provider.name,
    status: "pending",
    amountRs: payable.amountRs,
  });
  const payment =
    existing ||
    (await paymentModel.create({
      userId: String(userId),
      purpose,
      targetId: String(targetId),
      payeeName: payable.payeeName,
      amountRs: payable.amountRs,
      provider: provider.name,
      isTest: provider.isTest,
      history: [{ status: "pending", at: new Date() }],
    }));
  return { status: 200, payment, checkout: provider.createCheckout(payment) };
};

const applyToTarget = async (payment, paidAt) => {
  const payment_ = {
    status: "paid",
    method: "online",
    paymentId: String(payment._id),
    isTest: Boolean(payment.isTest),
    recordedAt: paidAt,
  };
  if (payment.purpose === "appointment") {
    return appointmentModel.findOneAndUpdate(
      { _id: payment.targetId, userId: payment.userId, payment: false, cancelled: false },
      {
        payment: true,
        paymentStatus: "paid",
        paymentProvider: payment.provider,
        paymentReference: String(payment._id),
        paymentPaidAt: paidAt,
      },
      { new: true }
    );
  }
  if (payment.purpose === "lab-order") {
    return labOrderModel.findOneAndUpdate(
      {
        _id: payment.targetId,
        userId: payment.userId,
        status: { $ne: "cancelled" },
        "payment.status": { $ne: "paid" },
      },
      { $set: { payment: payment_ } },
      { new: true }
    );
  }
  return pharmacyOrderModel.findOneAndUpdate(
    {
      _id: payment.targetId,
      userId: payment.userId,
      status: { $in: pharmacyPayableStatuses },
      "payment.status": { $ne: "paid" },
    },
    { $set: { payment: payment_ } },
    { new: true }
  );
};

const linkFor = {
  appointment: "/my-appointments",
  "lab-order": "/my-lab-tests",
  "pharmacy-order": "/my-medicine-orders",
};

// Called by the provider callback (or the test screen). Returns
// { result: "paid" | "failed" | "refund-due" | "already-processed", payment }.
export const confirmPayment = async (paymentId, { outcome, providerReference = "", reason = "" }) => {
  const now = new Date();
  if (outcome !== "paid") {
    const failed = await paymentModel.findOneAndUpdate(
      { _id: paymentId, status: "pending" },
      {
        $set: { status: "failed", failureReason: String(reason).slice(0, 200), providerReference },
        $push: { history: { status: "failed", at: now, note: String(reason).slice(0, 200) } },
      },
      { new: true }
    );
    return failed ? { result: "failed", payment: failed } : { result: "already-processed" };
  }
  const paid = await paymentModel.findOneAndUpdate(
    { _id: paymentId, status: "pending" },
    {
      $set: { status: "paid", paidAt: now, providerReference },
      $push: { history: { status: "paid", at: now } },
    },
    { new: true }
  );
  if (!paid) return { result: "already-processed" };

  const applied = await applyToTarget(paid, now);
  if (!applied) {
    // Money was taken but the item was already paid or was cancelled in the
    // meantime: record that a refund is owed.
    const flagged = await paymentModel.findOneAndUpdate(
      { _id: paid._id, "refund.status": "none" },
      { $set: { refund: { status: "due", reason: "not-payable", dueAt: now } } },
      { new: true }
    );
    return { result: "refund-due", payment: flagged || paid };
  }
  notify({
    recipientRole: "user",
    recipientId: paid.userId,
    type: "payment-received",
    params: { providerName: paid.payeeName, ...(paid.isTest ? { test: "yes" } : {}) },
    link: linkFor[paid.purpose],
    dedupeKey: `payment-received:${paid._id}`,
  });
  return { result: "paid", payment: paid };
};

// Staff cancelled an order the patient already paid online: a refund is due.
export const markRefundDueForOrder = (order, reason) => {
  if (order?.payment?.method !== "online" || !order.payment.paymentId) return Promise.resolve(null);
  return paymentModel
    .findOneAndUpdate(
      { _id: order.payment.paymentId, status: "paid", "refund.status": "none" },
      { $set: { refund: { status: "due", reason, dueAt: new Date() } } },
      { new: true }
    )
    .catch((error) => {
      console.error("Refund flag failed:", error.message);
      return null;
    });
};
