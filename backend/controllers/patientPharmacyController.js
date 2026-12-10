import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import medicineModel from "../model/medicineModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import userModel from "../model/userModel.js";
import { resolvePatientProfile } from "../utils/patientProfile.js";
import { recordAudit } from "../utils/audit.js";
import {
  patientCancellableStatuses,
  pharmacyOrderForPatient,
  releaseStock,
  reserveStock,
} from "../utils/pharmacyOrders.js";
import { returnPharmacyStock } from "./pharmacyController.js";

// Phase 6B: pharmacies for patients (browse, search, order, track, cancel).
// Prescription-only medicines can only be ordered against a prescription a
// platform doctor wrote for the same person, and a pharmacist checks it
// before the order goes ahead.

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const isObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value));
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const pharmacyPublicFields = "name phone address location openingHours website pharmacySettings";
const publicSettings = (pharmacy) => ({
  delivery: Boolean(pharmacy.pharmacySettings?.delivery),
  deliveryFeeRs: pharmacy.pharmacySettings?.deliveryFeeRs || 0,
});

// Patients see whether a medicine is in stock and how many they may order,
// not the pharmacy's exact stock.
const publicMedicine = (medicine) => ({
  _id: String(medicine._id),
  name: medicine.name,
  genericName: medicine.genericName || "",
  strength: medicine.strength || "",
  form: medicine.form,
  category: medicine.category || "",
  priceRs: medicine.priceRs,
  prescriptionRequired: Boolean(medicine.prescriptionRequired),
  inStock: (medicine.stockQty || 0) > 0,
  maxQuantity: Math.min(medicine.stockQty || 0, 100),
});

const medicinePublicFields = "name genericName strength form category priceRs prescriptionRequired stockQty";

// Public: active pharmacies that list at least one medicine.
export const listPharmacies = async (req, res) => {
  try {
    const ids = await medicineModel.distinct("providerId", { active: true });
    const pharmacies = await serviceProviderModel
      .find({ _id: { $in: ids }, type: "pharmacy", active: true })
      .select(pharmacyPublicFields)
      .sort({ name: 1 })
      .lean();
    res.json({
      success: true,
      pharmacies: pharmacies.map((pharmacy) => ({ ...pharmacy, pharmacySettings: publicSettings(pharmacy) })),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Public: one pharmacy's medicines and prices.
export const getPharmacyCatalog = async (req, res) => {
  try {
    const { providerId } = req.params;
    if (!isObjectId(providerId)) return res.status(404).json({ success: false, message: "Pharmacy not found" });
    const pharmacy = await serviceProviderModel
      .findOne({ _id: providerId, type: "pharmacy", active: true })
      .select(pharmacyPublicFields)
      .lean();
    if (!pharmacy) return res.status(404).json({ success: false, message: "Pharmacy not found" });
    const medicines = await medicineModel
      .find({ providerId, active: true })
      .select(medicinePublicFields)
      .sort({ name: 1 })
      .lean();
    res.json({
      success: true,
      pharmacy: { ...pharmacy, pharmacySettings: publicSettings(pharmacy) },
      medicines: medicines.map(publicMedicine),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Public: a medicine by brand or generic name across active pharmacies.
export const searchMedicines = async (req, res) => {
  try {
    const pattern = new RegExp(escapeRegex(req.validQuery.q), "i");
    const medicines = await medicineModel
      .find({ active: true, $or: [{ name: pattern }, { genericName: pattern }] })
      .select(`providerId ${medicinePublicFields}`)
      .limit(100)
      .lean();
    const pharmacies = medicines.length
      ? await serviceProviderModel
          .find({ _id: { $in: [...new Set(medicines.map((medicine) => String(medicine.providerId)))] }, type: "pharmacy", active: true })
          .select("name address.city")
          .lean()
      : [];
    const byId = new Map(pharmacies.map((pharmacy) => [String(pharmacy._id), pharmacy]));
    res.json({
      success: true,
      results: medicines
        .filter((medicine) => byId.has(String(medicine.providerId)))
        .map((medicine) => ({
          ...publicMedicine(medicine),
          providerId: String(medicine.providerId),
          pharmacyName: byId.get(String(medicine.providerId)).name,
          city: byId.get(String(medicine.providerId)).address?.city || "",
        }))
        .sort((first, second) => Number(second.inStock) - Number(first.inStock) || first.priceRs - second.priceRs)
        .slice(0, 50),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// The patient's own prescriptions (medicines written in visit records).
export const listMyPrescriptions = async (req, res) => {
  try {
    const records = await clinicalRecordModel
      .find({ patientId: String(req.userId), "medications.0": { $exists: true } })
      .select("appointmentId medications createdAt")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const appointments = records.length
      ? await appointmentModel
          .find({ _id: { $in: records.map((record) => record.appointmentId) }, userId: String(req.userId) })
          .select("docData.name slotDate patientProfile")
          .lean()
      : [];
    const byId = new Map(appointments.map((appointment) => [String(appointment._id), appointment]));
    res.json({
      success: true,
      prescriptions: records
        .filter((record) => byId.has(String(record.appointmentId)))
        .map((record) => {
          const appointment = byId.get(String(record.appointmentId));
          const dependent = appointment.patientProfile?.kind === "dependent";
          return {
            appointmentId: String(record.appointmentId),
            doctorName: appointment.docData?.name || "",
            slotDate: appointment.slotDate,
            issuedAt: record.createdAt,
            patientName: dependent ? appointment.patientProfile.name : "",
            dependentId: dependent ? appointment.patientProfile.dependentId : "",
            medicines: record.medications.map(({ name, strength, dosage, frequency, duration }) => ({
              name,
              strength: strength || "",
              dosage,
              frequency,
              duration,
            })),
          };
        }),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const placePharmacyOrder = async (req, res) => {
  try {
    const body = req.body;
    const pharmacy = await serviceProviderModel
      .findOne({ _id: body.providerId, type: "pharmacy", active: true })
      .select("name pharmacySettings")
      .lean();
    if (!pharmacy) return res.status(404).json({ success: false, message: "Pharmacy not found" });

    const medicines = await medicineModel
      .find({ _id: { $in: body.items.map((item) => item.medicineId) }, providerId: body.providerId, active: true })
      .select("name genericName strength form priceRs prescriptionRequired")
      .lean();
    if (medicines.length !== body.items.length) {
      return res.status(400).json({ success: false, message: "Choose medicines from this pharmacy" });
    }
    const delivery = body.fulfilmentMethod === "delivery";
    if (delivery && !pharmacy.pharmacySettings?.delivery) {
      return res.status(400).json({ success: false, message: "This pharmacy does not deliver" });
    }

    const profile = await resolvePatientProfile(req.userId, body.dependentId);
    if (profile.message) return res.status(400).json({ success: false, message: profile.message });

    const byId = new Map(medicines.map((medicine) => [String(medicine._id), medicine]));
    const items = body.items.map(({ medicineId, quantity }) => {
      const medicine = byId.get(String(medicineId));
      return {
        medicineId: String(medicineId),
        name: medicine.name,
        genericName: medicine.genericName || "",
        strength: medicine.strength || "",
        form: medicine.form || "",
        prescriptionRequired: Boolean(medicine.prescriptionRequired),
        quantity,
        priceRs: medicine.priceRs,
        lineTotalRs: medicine.priceRs * quantity,
      };
    });
    const needsPrescription = items.some((item) => item.prescriptionRequired);
    if (needsPrescription && !body.prescriptionAppointmentId) {
      return res.status(400).json({
        success: false,
        message: "Prescription medicines need a prescription from one of your doctor visits",
      });
    }

    let prescription;
    if (body.prescriptionAppointmentId) {
      const appointment = await appointmentModel
        .findOne({ _id: body.prescriptionAppointmentId, userId: String(req.userId) })
        .select("docId docData.name patientProfile")
        .lean();
      const record = appointment
        ? await clinicalRecordModel
            .findOne({ appointmentId: appointment._id })
            .select("medications createdAt")
            .lean()
        : null;
      if (!appointment || !record?.medications?.length) {
        return res.status(404).json({ success: false, message: "Prescription not found" });
      }
      // A prescription belongs to the person it was written for.
      const writtenFor = appointment.patientProfile?.kind === "dependent" ? appointment.patientProfile.dependentId : "";
      const orderFor = profile.patientProfile.kind === "dependent" ? profile.patientProfile.dependentId : "";
      if (String(writtenFor || "") !== String(orderFor || "")) {
        return res.status(400).json({ success: false, message: "This prescription is for a different person" });
      }
      prescription = {
        appointmentId: String(appointment._id),
        doctorId: String(appointment.docId),
        doctorName: appointment.docData?.name || "",
        issuedAt: record.createdAt,
        medicines: record.medications.map(({ name, strength, dosage, frequency, duration }) => ({
          name,
          strength: strength || "",
          dosage,
          frequency,
          duration,
        })),
      };
    }

    if (!(await reserveStock(body.providerId, items))) {
      return res.status(409).json({
        success: false,
        message: "Some medicines are not in stock in the quantity you chose",
      });
    }

    const status = needsPrescription ? "pending-verification" : "confirmed";
    const account = await userModel.findById(req.userId).select("name phone").lean();
    const itemsTotalRs = items.reduce((sum, item) => sum + item.lineTotalRs, 0);
    const deliveryFeeRs = delivery ? pharmacy.pharmacySettings?.deliveryFeeRs || 0 : 0;
    let order;
    try {
      order = await pharmacyOrderModel.create({
        userId: String(req.userId),
        patient: {
          kind: profile.patientProfile.kind,
          dependentId: profile.patientProfile.dependentId,
          name: profile.patientProfile.name || account?.name || "",
          accountName: account?.name || "",
          phone: typeof account?.phone === "string" ? account.phone : "",
        },
        providerId: body.providerId,
        providerName: pharmacy.name,
        items,
        itemsTotalRs,
        deliveryFeeRs,
        totalRs: itemsTotalRs + deliveryFeeRs,
        ...(prescription ? { prescription } : {}),
        verification: { status: needsPrescription ? "pending" : "not-needed" },
        fulfilment: {
          method: body.fulfilmentMethod,
          address: delivery ? body.address : { line1: "", city: "", phone: "" },
        },
        status,
        statusHistory: [{ status, at: new Date(), by: { role: "patient", id: String(req.userId) } }],
      });
    } catch (error) {
      // The order was not saved: give the reserved stock back.
      await releaseStock(body.providerId, items);
      throw error;
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "pharmacy-order.create",
      targetType: "pharmacy-order",
      targetId: order._id,
      details: { providerId: String(body.providerId), items: items.length, prescription: Boolean(prescription) },
    });
    res.status(201).json({
      success: true,
      message: needsPrescription
        ? "Order placed. A pharmacist will check your prescription."
        : "Order placed",
      order: pharmacyOrderForPatient(order),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const listMyPharmacyOrders = async (req, res) => {
  try {
    const orders = await pharmacyOrderModel
      .find({ userId: String(req.userId) })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, orders: orders.map(pharmacyOrderForPatient) });
  } catch (error) {
    serverError(res, error);
  }
};

export const cancelMyPharmacyOrder = async (req, res) => {
  try {
    const { orderId } = req.body;
    const now = new Date();
    const actor = { role: "patient", id: String(req.userId) };
    const order = await pharmacyOrderModel.findOneAndUpdate(
      // Phase 7B: an order paid online is cancelled by the pharmacy, which
      // arranges the refund.
      {
        _id: orderId,
        userId: String(req.userId),
        status: { $in: patientCancellableStatuses },
        "payment.method": { $ne: "online" },
      },
      {
        $set: { status: "cancelled", cancellation: { at: now, by: actor, reason: "" } },
        $push: { statusHistory: { status: "cancelled", at: now, by: actor } },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({
        success: false,
        message: "Only orders the pharmacy has not started preparing can be cancelled",
      });
    }
    await returnPharmacyStock(order);
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "pharmacy-order.cancel",
      targetType: "pharmacy-order",
      targetId: orderId,
    });
    res.json({ success: true, message: "Order cancelled", order: pharmacyOrderForPatient(order) });
  } catch (error) {
    serverError(res, error);
  }
};
