import medicineModel from "../model/medicineModel.js";

// Phase 6B: rules for pharmacy orders, shared by the patient and pharmacy
// controllers.

// Pharmacy-side status changes: target status -> statuses it may come from.
// Approving or rejecting a prescription is a separate pharmacist action.
export const pharmacyTransitions = Object.freeze({
  preparing: ["confirmed"],
  "ready-for-pickup": ["preparing"],
  "out-for-delivery": ["preparing"],
  completed: ["ready-for-pickup", "out-for-delivery"],
  cancelled: ["pending-verification", "confirmed", "preparing"],
});

// The patient may cancel until the pharmacy starts preparing.
export const patientCancellableStatuses = ["pending-verification", "confirmed"];
// Orders that still need the pharmacy's attention.
export const openPharmacyStatuses = [
  "pending-verification",
  "confirmed",
  "preparing",
  "ready-for-pickup",
  "out-for-delivery",
];
export const maxItemsPerOrder = 20;
export const maxQuantityPerItem = 100;

const dayKey = (date, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

export const isLowStock = (medicine) => (medicine.stockQty || 0) <= (medicine.lowStockThreshold ?? 10);

// Takes the ordered quantities out of stock, one guarded update per medicine
// (never below zero). If any medicine is short, the ones already taken are
// put back and false is returned.
export const reserveStock = async (providerId, items) => {
  const taken = [];
  for (const item of items) {
    const result = await medicineModel.updateOne(
      { _id: item.medicineId, providerId, active: true, stockQty: { $gte: item.quantity } },
      { $inc: { stockQty: -item.quantity } }
    );
    if (!result.modifiedCount) {
      await releaseStock(providerId, taken);
      return false;
    }
    taken.push(item);
  }
  return true;
};

export const releaseStock = async (providerId, items) => {
  for (const item of items) {
    await medicineModel.updateOne({ _id: item.medicineId, providerId }, { $inc: { stockQty: item.quantity } });
  }
};

const baseOrder = (order) => ({
  _id: String(order._id),
  providerId: String(order.providerId),
  providerName: order.providerName,
  patientName: order.patient?.kind === "dependent" ? order.patient.name : "",
  items: (order.items || []).map(
    ({ medicineId, name, genericName, strength, form, prescriptionRequired, quantity, priceRs, lineTotalRs }) => ({
      medicineId,
      name,
      genericName: genericName || "",
      strength: strength || "",
      form: form || "",
      prescriptionRequired: Boolean(prescriptionRequired),
      quantity,
      priceRs,
      lineTotalRs,
    })
  ),
  itemsTotalRs: order.itemsTotalRs,
  deliveryFeeRs: order.deliveryFeeRs || 0,
  totalRs: order.totalRs,
  prescription: order.prescription?.appointmentId
    ? {
        appointmentId: order.prescription.appointmentId,
        doctorName: order.prescription.doctorName || "",
        issuedAt: order.prescription.issuedAt || null,
      }
    : null,
  verification: {
    status: order.verification?.status || "not-needed",
    at: order.verification?.at || null,
    note: order.verification?.note || "",
  },
  fulfilment: {
    method: order.fulfilment?.method,
    address: order.fulfilment?.method === "delivery" ? order.fulfilment.address : null,
  },
  status: order.status,
  paymentStatus: order.payment?.status || "unpaid",
  paymentMethod: order.payment?.method === "online" ? (order.payment.isTest ? "online-test" : "online") : order.payment?.status === "paid" ? "cash" : "",
  cancellation:
    order.status === "cancelled"
      ? {
          at: order.cancellation?.at || null,
          by: order.cancellation?.by?.role || "",
          reason: order.cancellation?.reason || "",
        }
      : null,
  createdAt: order.createdAt,
});

// What the patient sees: tracking steps with times, without staff names.
export const pharmacyOrderForPatient = (order) => ({
  ...baseOrder(order),
  tracking: (order.statusHistory || []).map(({ status, at }) => ({ status, at })),
});

// What the pharmacy sees: the prescription as written, who did what, payment.
export const pharmacyOrderForStaff = (order, prescriptionUses = 0) => ({
  ...baseOrder(order),
  patientName: order.patient?.name || "",
  patientKind: order.patient?.kind || "self",
  accountName: order.patient?.accountName || "",
  patientPhone: order.patient?.phone || "",
  prescription: order.prescription?.appointmentId
    ? {
        appointmentId: order.prescription.appointmentId,
        doctorName: order.prescription.doctorName || "",
        issuedAt: order.prescription.issuedAt || null,
        medicines: (order.prescription.medicines || []).map(({ name, strength, dosage, frequency, duration }) => ({
          name,
          strength: strength || "",
          dosage: dosage || "",
          frequency: frequency || "",
          duration: duration || "",
        })),
        // Other live orders that rely on the same prescription.
        otherOrders: prescriptionUses,
      }
    : null,
  verification: {
    status: order.verification?.status || "not-needed",
    at: order.verification?.at || null,
    by: order.verification?.by?.name || "",
    note: order.verification?.note || "",
  },
  statusHistory: (order.statusHistory || []).map(({ status, at, by, note }) => ({
    status,
    at,
    by: by?.name || by?.role || "",
    note: note || "",
  })),
  payment: {
    status: order.payment?.status || "unpaid",
    method: order.payment?.method === "online" ? (order.payment.isTest ? "online-test" : "online") : order.payment?.status === "paid" ? "cash" : "",
    recordedAt: order.payment?.recordedAt || null,
    recordedBy: order.payment?.recordedBy?.name || "",
  },
});

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const hoursBetween = (start, end) =>
  start && end ? Math.round(((new Date(end) - new Date(start)) / 3600000) * 10) / 10 : null;

const statusKey = {
  "pending-verification": "pendingVerification",
  confirmed: "confirmed",
  preparing: "preparing",
  "ready-for-pickup": "readyForPickup",
  "out-for-delivery": "outForDelivery",
  completed: "completed",
  cancelled: "cancelled",
  rejected: "rejected",
};

// Pharmacy dashboard: counts, cash recorded and timings. No patient details.
export const summarizePharmacyOrders = (orders, timeZone = "Asia/Karachi") => {
  const totals = {
    orders: orders.length,
    pendingVerification: 0,
    confirmed: 0,
    preparing: 0,
    readyForPickup: 0,
    outForDelivery: 0,
    completed: 0,
    cancelled: 0,
    rejected: 0,
    delivery: 0,
    withPrescription: 0,
    paid: 0,
    paidRs: 0,
    paidOnlineRs: 0,
    testPayments: 0,
  };
  const placedToCompleted = [];
  const placedToVerified = [];
  const byMedicine = new Map();
  const byDay = new Map();
  for (const order of orders) {
    if (statusKey[order.status]) totals[statusKey[order.status]] += 1;
    if (order.fulfilment?.method === "delivery") totals.delivery += 1;
    if (order.prescription?.appointmentId) totals.withPrescription += 1;
    // Phase 7B: paidRs is cash recorded by staff; paidOnlineRs is real online
    // payments; test payments move no money and are only counted.
    if (order.payment?.status === "paid" && order.payment.isTest) {
      totals.testPayments += 1;
    } else if (order.payment?.status === "paid") {
      totals.paid += 1;
      if (order.payment.method === "online") totals.paidOnlineRs += order.totalRs || 0;
      else totals.paidRs += order.totalRs || 0;
    }
    const completedAt = (order.statusHistory || []).find((entry) => entry.status === "completed")?.at;
    if (completedAt) placedToCompleted.push(hoursBetween(order.createdAt, completedAt));
    if (["approved", "rejected"].includes(order.verification?.status) && order.verification.at) {
      placedToVerified.push(hoursBetween(order.createdAt, order.verification.at));
    }
    if (!["cancelled", "rejected"].includes(order.status)) {
      for (const item of order.items || []) {
        const key = `${item.name} ${item.strength || ""}`.trim();
        const row = byMedicine.get(key) || { name: key, quantity: 0, orders: 0 };
        row.quantity += item.quantity || 0;
        row.orders += 1;
        byMedicine.set(key, row);
      }
    }
    const day = dayKey(new Date(order.createdAt), timeZone);
    const dayRow = byDay.get(day) || { day, orders: 0, completed: 0 };
    dayRow.orders += 1;
    if (order.status === "completed") dayRow.completed += 1;
    byDay.set(day, dayRow);
  }
  return {
    totals,
    medians: {
      orderToCompletedHours: median(placedToCompleted.filter((value) => value !== null)),
      orderToVerifiedHours: median(placedToVerified.filter((value) => value !== null)),
    },
    topMedicines: [...byMedicine.values()].sort((first, second) => second.quantity - first.quantity).slice(0, 10),
    byDay: [...byDay.values()].sort((first, second) => first.day.localeCompare(second.day)),
  };
};
