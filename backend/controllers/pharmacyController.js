import bcrypt from "bcrypt";
import medicineModel from "../model/medicineModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { issueSessionToken, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { syncAccount } from "../utils/accounts.js";
import { notifyPatientAboutOrder } from "../utils/notifications.js";
import { markRefundDueForOrder } from "../utils/payments/paymentService.js";
import {
  isLowStock,
  openPharmacyStatuses,
  pharmacyOrderForStaff,
  pharmacyTransitions,
  releaseStock,
  summarizePharmacyOrders,
} from "../utils/pharmacyOrders.js";

// Phase 6B: the pharmacy portal. Every query is limited to the signed-in
// staff member's own pharmacy (req.pharmacy from authPharmacyStaff).

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const pharmacyAudit = (req, action, targetType, targetId, details) =>
  recordAudit(req, {
    actorRole: "pharmacy-staff",
    actorId: req.pharmacyStaff?._id,
    action,
    targetType,
    targetId,
    details,
  });

const staffActor = (req) => ({
  role: "pharmacy-staff",
  id: String(req.pharmacyStaff._id),
  name: req.pharmacyStaff.name,
});

const historyEntry = (req, status, note = "") => ({ status, at: new Date(), by: staffActor(req), note });

// ---- Session ----------------------------------------------------------------

export const loginPharmacyStaff = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
    }
    const { email, password } = req.body;
    const staff = await pharmacyStaffModel.findOne({ email, active: true });
    const pharmacy = staff
      ? await serviceProviderModel.exists({ _id: staff.providerId, type: "pharmacy", active: true })
      : null;
    if (!staff || !pharmacy || !(await bcrypt.compare(password, staff.password))) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "pharmacy-staff",
        targetId: staff?._id,
      });
      return res.status(401).json({ success: false, message: "Invalid Credentials" });
    }
    const token = await issueSessionToken(req, { role: "pharmacy-staff", subjectId: staff._id });
    recordAudit(req, {
      actorRole: "pharmacy-staff",
      actorId: staff._id,
      action: "auth.login",
      details: { providerId: String(staff.providerId) },
    });
    await syncAccount({
      role: "pharmacy-staff",
      subjectId: staff._id,
      email: staff.email,
      status: "active",
      signedIn: true,
    });
    res.json({
      success: true,
      token,
      mustChangePassword: Boolean(staff.mustChangePassword),
      message: "Signed in to the pharmacy portal",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const logoutPharmacyStaff = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    pharmacyAudit(req, "auth.logout");
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    serverError(res, error);
  }
};

export const getPharmacyProfile = async (req, res) => {
  try {
    const { pharmacy, pharmacyStaff } = req;
    const medicines = await medicineModel
      .find({ providerId: pharmacy._id, active: true })
      .select("stockQty lowStockThreshold")
      .lean();
    res.json({
      success: true,
      staff: { _id: String(pharmacyStaff._id), name: pharmacyStaff.name, pharmacyRole: pharmacyStaff.pharmacyRole },
      pharmacy: {
        _id: String(pharmacy._id),
        name: pharmacy.name,
        phone: pharmacy.phone,
        address: pharmacy.address,
        openingHours: pharmacy.openingHours,
        pharmacySettings: {
          delivery: Boolean(pharmacy.pharmacySettings?.delivery),
          deliveryFeeRs: pharmacy.pharmacySettings?.deliveryFeeRs || 0,
        },
      },
      lowStockCount: medicines.filter(isLowStock).length,
    });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Catalog, stock and settings (manager) ---------------------------------------

const catalogFields =
  "name genericName strength form category priceRs prescriptionRequired stockQty lowStockThreshold active updatedAt";

export const listMedicines = async (req, res) => {
  try {
    const medicines = await medicineModel
      .find({ providerId: req.pharmacy._id })
      .select(catalogFields)
      .sort({ active: -1, name: 1 })
      .lean();
    res.json({
      success: true,
      medicines: medicines.map((medicine) => ({ ...medicine, lowStock: isLowStock(medicine) })),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const saveMedicine = async (req, res) => {
  try {
    const { medicineId, ...fields } = req.body;
    const data = { ...fields, nameKey: `${fields.name} ${fields.strength}`.trim().toLowerCase() };
    const medicine = medicineId
      ? await medicineModel.findOneAndUpdate({ _id: medicineId, providerId: req.pharmacy._id }, data, {
          new: true,
          runValidators: true,
        })
      : await medicineModel.create({ providerId: req.pharmacy._id, ...data, stockQty: 0 });
    if (!medicine) return res.status(404).json({ success: false, message: "Medicine not found" });
    pharmacyAudit(req, medicineId ? "medicine.update" : "medicine.create", "medicine", medicine._id, {
      priceRs: fields.priceRs,
      prescriptionRequired: fields.prescriptionRequired,
    });
    res.status(medicineId ? 200 : 201).json({
      success: true,
      message: medicineId ? "Medicine updated" : "Medicine added",
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This pharmacy already lists this medicine and strength",
      });
    }
    serverError(res, error);
  }
};

export const setMedicineActive = async (req, res) => {
  try {
    const { medicineId, active } = req.body;
    const medicine = await medicineModel.findOneAndUpdate(
      { _id: medicineId, providerId: req.pharmacy._id },
      { active },
      { new: true }
    );
    if (!medicine) return res.status(404).json({ success: false, message: "Medicine not found" });
    pharmacyAudit(req, "medicine.set-active", "medicine", medicineId, { active });
    res.json({ success: true, message: active ? "Medicine offered again" : "Medicine no longer offered" });
  } catch (error) {
    serverError(res, error);
  }
};

// Stock received (+) or written off (-). Never goes below zero.
export const adjustMedicineStock = async (req, res) => {
  try {
    const { medicineId, change } = req.body;
    const filter = { _id: medicineId, providerId: req.pharmacy._id };
    if (change < 0) filter.stockQty = { $gte: -change };
    const medicine = await medicineModel.findOneAndUpdate(
      filter,
      { $inc: { stockQty: change } },
      { new: true, runValidators: true }
    );
    if (!medicine) {
      const exists = await medicineModel.exists({ _id: medicineId, providerId: req.pharmacy._id });
      return exists
        ? res.status(409).json({ success: false, message: "Stock cannot go below zero" })
        : res.status(404).json({ success: false, message: "Medicine not found" });
    }
    pharmacyAudit(req, "medicine.stock", "medicine", medicineId, { change, stockQty: medicine.stockQty });
    res.json({
      success: true,
      message: "Stock updated",
      medicine: { _id: String(medicine._id), stockQty: medicine.stockQty, lowStock: isLowStock(medicine) },
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const savePharmacySettings = async (req, res) => {
  try {
    const { delivery, deliveryFeeRs } = req.body;
    await serviceProviderModel.updateOne(
      { _id: req.pharmacy._id, type: "pharmacy" },
      { $set: { pharmacySettings: { delivery, deliveryFeeRs } } }
    );
    pharmacyAudit(req, "pharmacy.settings", "service-provider", req.pharmacy._id, { delivery, deliveryFeeRs });
    res.json({ success: true, message: "Pharmacy settings saved" });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Orders -----------------------------------------------------------------

const pageSize = 30;

// Other live orders that rely on each prescription in this page of orders,
// so the pharmacist can spot a prescription being used again.
const prescriptionUseCounts = async (orders) => {
  const ids = [...new Set(orders.map((order) => order.prescription?.appointmentId).filter(Boolean))];
  if (!ids.length) return new Map();
  const uses = await pharmacyOrderModel
    .find({ "prescription.appointmentId": { $in: ids }, status: { $nin: ["cancelled", "rejected"] } })
    .select("prescription.appointmentId")
    .lean();
  const counts = new Map();
  for (const use of uses) {
    const key = use.prescription.appointmentId;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
};

const otherUses = (counts, order) => {
  const key = order.prescription?.appointmentId;
  if (!key) return 0;
  const live = !["cancelled", "rejected"].includes(order.status) ? 1 : 0;
  return Math.max(0, (counts.get(key) || 0) - live);
};

export const listPharmacyOrders = async (req, res) => {
  try {
    const { status, page } = req.validQuery;
    const filter = { providerId: req.pharmacy._id };
    if (status === "open") filter.status = { $in: openPharmacyStatuses };
    else if (status !== "all") filter.status = status;
    const [orders, total] = await Promise.all([
      pharmacyOrderModel
        .find(filter)
        .sort({ createdAt: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      pharmacyOrderModel.countDocuments(filter),
    ]);
    const counts = await prescriptionUseCounts(orders);
    res.json({
      success: true,
      orders: orders.map((order) => pharmacyOrderForStaff(order, otherUses(counts, order))),
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      total,
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Puts the reserved stock back exactly once for a cancelled or rejected order.
const returnStock = async (order) => {
  const claimed = await pharmacyOrderModel.findOneAndUpdate(
    { _id: order._id, stockReleased: false, status: { $in: ["cancelled", "rejected"] } },
    { $set: { stockReleased: true } }
  );
  if (claimed) await releaseStock(order.providerId, order.items || []);
};

export { returnStock as returnPharmacyStock };

export const updatePharmacyOrderStatus = async (req, res) => {
  try {
    const { orderId, status, reason } = req.body;
    const filter = { _id: orderId, providerId: req.pharmacy._id, status: { $in: pharmacyTransitions[status] } };
    // Pickup orders become ready for pickup; delivery orders go out for delivery.
    if (status === "ready-for-pickup") filter["fulfilment.method"] = "pickup";
    if (status === "out-for-delivery") filter["fulfilment.method"] = "delivery";
    const set = { status };
    if (status === "cancelled") set.cancellation = { at: new Date(), by: staffActor(req), reason };
    const order = await pharmacyOrderModel.findOneAndUpdate(
      filter,
      { $set: set, $push: { statusHistory: historyEntry(req, status, status === "cancelled" ? reason : "") } },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({ success: false, message: "This order cannot move to that status now" });
    }
    if (status === "cancelled") {
      await returnStock(order);
      markRefundDueForOrder(order, "cancelled-by-pharmacy");
    }
    pharmacyAudit(req, "pharmacy-order.status", "pharmacy-order", orderId, { status });
    const patientEvent = {
      "ready-for-pickup": "pharmacy-order-ready",
      "out-for-delivery": "pharmacy-order-out-for-delivery",
      cancelled: "pharmacy-order-cancelled",
    }[status];
    if (patientEvent) notifyPatientAboutOrder(order, patientEvent, "/my-medicine-orders");
    res.json({ success: true, message: "Order updated", order: pharmacyOrderForStaff(order) });
  } catch (error) {
    serverError(res, error);
  }
};

// Pharmacists only (route guard): approve or reject the prescription.
export const verifyPharmacyPrescription = async (req, res) => {
  try {
    const { orderId, decision, note } = req.body;
    const approved = decision === "approve";
    const status = approved ? "confirmed" : "rejected";
    const now = new Date();
    const order = await pharmacyOrderModel.findOneAndUpdate(
      {
        _id: orderId,
        providerId: req.pharmacy._id,
        status: "pending-verification",
        "verification.status": "pending",
      },
      {
        $set: {
          status,
          verification: { status: approved ? "approved" : "rejected", at: now, by: staffActor(req), note },
        },
        $push: { statusHistory: historyEntry(req, status, note) },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({ success: false, message: "This prescription has already been checked" });
    }
    if (!approved) await returnStock(order);
    pharmacyAudit(req, approved ? "prescription.approve" : "prescription.reject", "pharmacy-order", orderId);
    notifyPatientAboutOrder(
      order,
      approved ? "pharmacy-prescription-approved" : "pharmacy-prescription-rejected",
      "/my-medicine-orders"
    );
    res.json({
      success: true,
      message: approved ? "Prescription approved" : "Prescription not accepted. The patient will see your reason.",
      order: pharmacyOrderForStaff(order),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const recordPharmacyPayment = async (req, res) => {
  try {
    const { orderId } = req.body;
    const order = await pharmacyOrderModel.findOneAndUpdate(
      {
        _id: orderId,
        providerId: req.pharmacy._id,
        status: { $in: ["preparing", "ready-for-pickup", "out-for-delivery", "completed"] },
        "payment.status": { $ne: "paid" },
      },
      {
        $set: {
          payment: { status: "paid", method: "cash", recordedAt: new Date(), recordedBy: staffActor(req) },
        },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({
        success: false,
        message: "Payment is already recorded or the order is not being prepared",
      });
    }
    pharmacyAudit(req, "pharmacy-order.payment", "pharmacy-order", orderId, { totalRs: order.totalRs });
    res.json({ success: true, message: "Payment recorded", order: pharmacyOrderForStaff(order) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Dashboard -----------------------------------------------------------------

const maxAnalyticsOrders = 5000;

export const getPharmacyAnalytics = async (req, res) => {
  try {
    const { from, to, timeZone } = req.validQuery;
    const [orders, medicines] = await Promise.all([
      pharmacyOrderModel
        .find({ providerId: req.pharmacy._id, createdAt: { $gte: from, $lt: to } })
        .select("status fulfilment.method prescription.appointmentId verification payment.status totalRs items.name items.strength items.quantity statusHistory.status statusHistory.at createdAt")
        .limit(maxAnalyticsOrders)
        .lean(),
      medicineModel
        .find({ providerId: req.pharmacy._id, active: true })
        .select("name strength stockQty lowStockThreshold")
        .sort({ stockQty: 1 })
        .lean(),
    ]);
    res.json({
      success: true,
      analytics: {
        range: { from, to, timeZone },
        truncated: orders.length === maxAnalyticsOrders,
        ...summarizePharmacyOrders(orders, timeZone),
        lowStock: medicines.filter(isLowStock).map(({ _id, name, strength, stockQty, lowStockThreshold }) => ({
          _id: String(_id),
          name,
          strength: strength || "",
          stockQty,
          lowStockThreshold,
        })),
      },
    });
  } catch (error) {
    serverError(res, error);
  }
};
