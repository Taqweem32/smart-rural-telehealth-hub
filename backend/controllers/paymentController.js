import paymentModel from "../model/paymentModel.js";
import { recordAudit } from "../utils/audit.js";
import {
  demoPaymentsAllowed,
  getPaymentProvider,
  paymentOptionsView,
} from "../utils/payments/providers.js";
import { confirmPayment, paymentView, startCheckout } from "../utils/payments/paymentService.js";

const serverError = (res, error) => {
  console.error(error);
  res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

// ---- Patients ---------------------------------------------------------------

export const getPaymentOptions = (_req, res) => {
  res.json({ success: true, ...paymentOptionsView() });
};

export const createCheckout = async (req, res) => {
  try {
    const { purpose, targetId } = req.body;
    const result = await startCheckout({ purpose, targetId, userId: req.userId });
    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message });
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "payment.checkout",
      targetType: purpose,
      targetId,
      details: { amountRs: result.payment.amountRs, provider: result.payment.provider },
    });
    res.json({ success: true, payment: paymentView(result.payment), checkout: result.checkout });
  } catch (error) {
    serverError(res, error);
  }
};

const demoMessages = {
  paid: "Test payment successful. No money was charged.",
  failed: "Test payment marked as failed. No money was charged.",
  "refund-due": "This item was already paid or cancelled. The test payment is marked for refund.",
  "already-processed": "This payment was already processed",
};

// The test provider's "result": the patient picks success or failure on a
// screen that says no money moves. Only for PAYMENT_MODE=demo outside
// production, and only for the patient's own pending test payment.
export const completeDemoPayment = async (req, res) => {
  try {
    if (!demoPaymentsAllowed()) {
      return res.status(503).json({
        success: false,
        message: "Online payment is not available yet. You can pay at the clinic, laboratory or pharmacy.",
      });
    }
    const { paymentId, outcome } = req.body;
    const payment = await paymentModel.findOne({
      _id: paymentId,
      userId: String(req.userId),
      provider: "demo",
    });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
    const result = await confirmPayment(payment._id, {
      outcome,
      providerReference: `TEST-${payment._id}`,
      reason: outcome === "failed" ? "Test failure chosen by the patient" : "",
    });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "payment.test-result",
      targetType: "payment",
      targetId: payment._id,
      details: { result: result.result },
    });
    res.status(result.result === "already-processed" ? 409 : 200).json({
      success: result.result === "paid" || result.result === "failed",
      result: result.result,
      message: demoMessages[result.result],
      ...(result.payment ? { payment: paymentView(result.payment) } : {}),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const listMyPayments = async (req, res) => {
  try {
    const payments = await paymentModel
      .find({ userId: String(req.userId) })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, payments: payments.map(paymentView) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Provider callbacks -----------------------------------------------------

// A real gateway posts its result here; the provider module verifies the
// request (signature, amount, merchant) before anything changes. With no
// gateway integrated, every provider name is unknown (404).
export const paymentWebhook = async (req, res) => {
  try {
    const provider = getPaymentProvider(String(req.params.provider || ""));
    if (!provider || provider.isTest) {
      return res.status(404).json({ success: false, message: "Payment provider not found" });
    }
    const parsed = await provider.parseWebhook(req);
    if (!parsed?.paymentId) {
      return res.status(400).json({ success: false, message: "Payment notice could not be verified" });
    }
    const payment = await paymentModel.findOne({ _id: parsed.paymentId, provider: provider.name });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
    const result = await confirmPayment(payment._id, parsed);
    res.json({ success: true, result: result.result });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Admins -------------------------------------------------------------------

export const listPaymentsForAdmin = async (req, res) => {
  try {
    const { status, purpose, refund, page } = req.validQuery;
    const filter = {
      ...(status !== "all" ? { status } : {}),
      ...(purpose !== "all" ? { purpose } : {}),
      ...(refund !== "all" ? { "refund.status": refund } : {}),
    };
    const pageSize = 25;
    const [payments, total, refundsDue] = await Promise.all([
      paymentModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize),
      paymentModel.countDocuments(filter),
      paymentModel.countDocuments({ "refund.status": "due" }),
    ]);
    res.json({
      success: true,
      payments: payments.map((payment) => ({
        ...paymentView(payment),
        userId: payment.userId,
        providerReference: payment.providerReference || "",
        refund: {
          status: payment.refund?.status || "none",
          reason: payment.refund?.reason || "",
          dueAt: payment.refund?.dueAt || null,
          recordedAt: payment.refund?.recordedAt || null,
          recordedBy: payment.refund?.recordedBy?.name || "",
          note: payment.refund?.note || "",
        },
      })),
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      total,
      refundsDue,
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Records a refund the finance team made outside the platform. It does not
// move money.
export const recordPaymentRefund = async (req, res) => {
  try {
    const { paymentId, note } = req.body;
    const payment = await paymentModel.findOneAndUpdate(
      { _id: paymentId, status: "paid", "refund.status": "due" },
      {
        $set: {
          "refund.status": "refunded",
          "refund.recordedAt": new Date(),
          "refund.recordedBy": { kind: "admin", id: String(req.admin?.id || ""), name: req.admin?.name || "" },
          "refund.note": note,
        },
        $push: { history: { status: "refunded", at: new Date(), note: "Recorded by an administrator" } },
      },
      { new: true }
    );
    if (!payment) {
      return res.status(409).json({ success: false, message: "This payment has no refund due" });
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: "payment.refund-recorded",
      targetType: "payment",
      targetId: paymentId,
      details: { amountRs: payment.amountRs },
    });
    res.json({ success: true, message: "Refund recorded" });
  } catch (error) {
    serverError(res, error);
  }
};
