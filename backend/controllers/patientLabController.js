import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import labOrderModel from "../model/labOrderModel.js";
import labTestModel from "../model/labTestModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import userModel from "../model/userModel.js";
import { resolvePatientProfile } from "../utils/patientProfile.js";
import { recordAudit } from "../utils/audit.js";
import { documentStorageConfigured } from "../utils/documentStorage.js";
import {
  collectionDayAllowed,
  latestPublishedReport,
  orderForDoctor,
  orderForPatient,
} from "../utils/labOrders.js";
import { issueReportLink } from "./labController.js";

// Phase 6A: laboratories for patients (browse, book, follow, open reports)
// and for doctors (reports of their own referrals, when the patient shares).

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const isObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value));

const labPublicFields = "name phone address location openingHours website labSettings";

// Public: active labs that list at least one test.
export const listLabs = async (req, res) => {
  try {
    const labIds = await labTestModel.distinct("providerId", { active: true });
    const labs = await serviceProviderModel
      .find({ _id: { $in: labIds }, type: "lab", active: true })
      .select(labPublicFields)
      .sort({ name: 1 })
      .lean();
    res.json({
      success: true,
      labs: labs.map((lab) => ({
        ...lab,
        labSettings: {
          homeCollection: Boolean(lab.labSettings?.homeCollection),
          homeCollectionFeeRs: lab.labSettings?.homeCollectionFeeRs || 0,
        },
      })),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Public: one lab's offered tests and prices.
export const getLabCatalog = async (req, res) => {
  try {
    const { providerId } = req.params;
    if (!isObjectId(providerId)) return res.status(404).json({ success: false, message: "Laboratory not found" });
    const lab = await serviceProviderModel
      .findOne({ _id: providerId, type: "lab", active: true })
      .select(labPublicFields)
      .lean();
    if (!lab) return res.status(404).json({ success: false, message: "Laboratory not found" });
    const tests = await labTestModel
      .find({ providerId, active: true })
      .select("name code category sampleType priceRs turnaroundHours preparation homeCollection")
      .sort({ name: 1 })
      .lean();
    res.json({ success: true, lab, tests });
  } catch (error) {
    serverError(res, error);
  }
};

// The patient's own doctor referrals (lab tests written in visit records).
export const listMyLabReferrals = async (req, res) => {
  try {
    const records = await clinicalRecordModel
      .find({ patientId: String(req.userId), "labTests.0": { $exists: true } })
      .select("appointmentId labTests createdAt")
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
      referrals: records
        .filter((record) => byId.has(String(record.appointmentId)))
        .map((record) => {
          const appointment = byId.get(String(record.appointmentId));
          return {
            appointmentId: String(record.appointmentId),
            doctorName: appointment.docData?.name || "",
            slotDate: appointment.slotDate,
            patientName: appointment.patientProfile?.kind === "dependent" ? appointment.patientProfile.name : "",
            dependentId: appointment.patientProfile?.kind === "dependent" ? appointment.patientProfile.dependentId : "",
            tests: record.labTests.map(({ name, instructions }) => ({ name, instructions })),
          };
        }),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const bookLabOrder = async (req, res) => {
  try {
    const body = req.body;
    const lab = await serviceProviderModel
      .findOne({ _id: body.providerId, type: "lab", active: true })
      .select("name labSettings")
      .lean();
    if (!lab) return res.status(404).json({ success: false, message: "Laboratory not found" });

    const tests = await labTestModel
      .find({ _id: { $in: body.testIds }, providerId: body.providerId, active: true })
      .select("name code sampleType priceRs homeCollection")
      .lean();
    if (tests.length !== body.testIds.length) {
      return res.status(400).json({ success: false, message: "Choose tests from this laboratory" });
    }
    if (!collectionDayAllowed(body.collectionDate)) {
      return res.status(400).json({ success: false, message: "Choose a collection day within the next 30 days" });
    }
    const home = body.collectionMethod === "home";
    if (home && (!lab.labSettings?.homeCollection || tests.some((test) => !test.homeCollection))) {
      return res.status(400).json({
        success: false,
        message: "Home collection is not offered for these tests at this laboratory",
      });
    }

    const profile = await resolvePatientProfile(req.userId, body.dependentId);
    if (profile.message) return res.status(400).json({ success: false, message: profile.message });

    let referral;
    if (body.referralAppointmentId) {
      const appointment = await appointmentModel
        .findOne({ _id: body.referralAppointmentId, userId: String(req.userId) })
        .select("docId docData.name patientProfile")
        .lean();
      const record = appointment
        ? await clinicalRecordModel
            .findOne({ appointmentId: appointment._id })
            .select("labTests")
            .lean()
        : null;
      if (!appointment || !record?.labTests?.length) {
        return res.status(404).json({ success: false, message: "Lab referral not found" });
      }
      // A referral belongs to the person it was written for.
      const referralFor = appointment.patientProfile?.kind === "dependent" ? appointment.patientProfile.dependentId : "";
      const bookingFor = profile.patientProfile.kind === "dependent" ? profile.patientProfile.dependentId : "";
      if (String(referralFor || "") !== String(bookingFor || "")) {
        return res.status(400).json({ success: false, message: "This referral is for a different person" });
      }
      referral = {
        appointmentId: String(appointment._id),
        doctorId: String(appointment.docId),
        doctorName: appointment.docData?.name || "",
        requestedTests: record.labTests.map((test) => test.name),
      };
    }

    const account = await userModel.findById(req.userId).select("name phone").lean();
    const testsTotalRs = tests.reduce((sum, test) => sum + test.priceRs, 0);
    const homeCollectionFeeRs = home ? lab.labSettings?.homeCollectionFeeRs || 0 : 0;
    const order = await labOrderModel.create({
      userId: String(req.userId),
      patient: {
        kind: profile.patientProfile.kind,
        dependentId: profile.patientProfile.dependentId,
        name: profile.patientProfile.name || account?.name || "",
        accountName: account?.name || "",
        phone: typeof account?.phone === "string" ? account.phone : "",
      },
      providerId: body.providerId,
      providerName: lab.name,
      tests: tests.map((test) => ({
        testId: String(test._id),
        name: test.name,
        code: test.code || "",
        sampleType: test.sampleType || "",
        priceRs: test.priceRs,
      })),
      testsTotalRs,
      homeCollectionFeeRs,
      totalRs: testsTotalRs + homeCollectionFeeRs,
      ...(referral ? { referral } : {}),
      shareWithDoctor: Boolean(referral && body.shareWithDoctor),
      collection: {
        method: body.collectionMethod,
        date: body.collectionDate,
        window: body.collectionWindow,
        address: home ? body.address : { line1: "", city: "", phone: "" },
      },
      status: "booked",
      statusHistory: [{ status: "booked", at: new Date(), by: { role: "patient", id: String(req.userId) } }],
    });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "lab-order.create",
      targetType: "lab-order",
      targetId: order._id,
      details: { providerId: String(body.providerId), tests: tests.length, referral: Boolean(referral) },
    });
    res.status(201).json({ success: true, message: "Lab tests booked", order: orderForPatient(order) });
  } catch (error) {
    serverError(res, error);
  }
};

export const listMyLabOrders = async (req, res) => {
  try {
    const orders = await labOrderModel
      .find({ userId: String(req.userId) })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({
      success: true,
      orders: orders.map(orderForPatient),
      reportLinksEnabled: documentStorageConfigured(),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const cancelMyLabOrder = async (req, res) => {
  try {
    const { orderId } = req.body;
    const now = new Date();
    const order = await labOrderModel.findOneAndUpdate(
      // Phase 7B: an order paid online is cancelled by the lab, which
      // arranges the refund.
      { _id: orderId, userId: String(req.userId), status: "booked", "payment.method": { $ne: "online" } },
      {
        $set: {
          status: "cancelled",
          cancellation: { at: now, by: { role: "patient", id: String(req.userId) }, reason: "" },
        },
        $push: { statusHistory: { status: "cancelled", at: now, by: { role: "patient", id: String(req.userId) } } },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({
        success: false,
        message: "Only bookings whose sample has not been collected can be cancelled",
      });
    }
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "lab-order.cancel",
      targetType: "lab-order",
      targetId: orderId,
    });
    res.json({ success: true, message: "Lab booking cancelled", order: orderForPatient(order) });
  } catch (error) {
    serverError(res, error);
  }
};

// The patient can share with, or stop sharing with, the referring doctor.
export const setLabOrderSharing = async (req, res) => {
  try {
    const { orderId, shareWithDoctor } = req.body;
    const order = await labOrderModel.findOneAndUpdate(
      { _id: orderId, userId: String(req.userId), "referral.appointmentId": { $exists: true, $ne: "" } },
      { $set: { shareWithDoctor } },
      { new: true }
    );
    if (!order) return res.status(404).json({ success: false, message: "Lab order not found" });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "lab-order.share",
      targetType: "lab-order",
      targetId: orderId,
      details: { shareWithDoctor },
    });
    res.json({
      success: true,
      message: shareWithDoctor ? "The doctor can now see this report" : "The doctor can no longer see this report",
      order: orderForPatient(order),
    });
  } catch (error) {
    serverError(res, error);
  }
};

const reportLinkUnavailable = (res) =>
  res.status(503).json({ success: false, message: "Document uploads are not configured on this server" });

export const getMyLabReportLink = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return reportLinkUnavailable(res);
    const { orderId } = req.body;
    const order = await labOrderModel
      .findOne({ _id: orderId, userId: String(req.userId) })
      .select("reports")
      .lean();
    const report = order ? latestPublishedReport(order) : null;
    if (!report) return res.status(404).json({ success: false, message: "Report not found" });
    await labOrderModel.updateOne({ _id: orderId }, { $set: { reportSeenAt: new Date() } });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "lab-report.view",
      targetType: "lab-order",
      targetId: orderId,
      details: { version: report.version },
    });
    res.json({ success: true, ...issueReportLink(report) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Doctor ---------------------------------------------------------------------

const sharedWithDoctor = (req, extra = {}) => ({
  "referral.doctorId": String(req.doctorId),
  shareWithDoctor: true,
  ...extra,
});

export const listLabOrdersForDoctor = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    if (!isObjectId(appointmentId)) return res.status(404).json({ success: false, message: "Appointment not found" });
    const appointment = await appointmentModel
      .findOne({ _id: appointmentId, docId: String(req.doctorId) })
      .select("_id")
      .lean();
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });
    const orders = await labOrderModel
      .find(sharedWithDoctor(req, { "referral.appointmentId": String(appointmentId), status: { $ne: "cancelled" } }))
      .sort({ createdAt: 1 })
      .lean();
    res.json({ success: true, orders: orders.map(orderForDoctor), reportLinksEnabled: documentStorageConfigured() });
  } catch (error) {
    serverError(res, error);
  }
};

export const getLabReportLinkForDoctor = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return reportLinkUnavailable(res);
    const { orderId } = req.body;
    const order = await labOrderModel
      .findOne(sharedWithDoctor(req, { _id: orderId }))
      .select("reports")
      .lean();
    const report = order ? latestPublishedReport(order) : null;
    if (!report) return res.status(404).json({ success: false, message: "Report not found" });
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "lab-report.view",
      targetType: "lab-order",
      targetId: orderId,
      details: { version: report.version },
    });
    res.json({ success: true, ...issueReportLink(report) });
  } catch (error) {
    serverError(res, error);
  }
};
