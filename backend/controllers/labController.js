import bcrypt from "bcrypt";
import labStaffModel from "../model/labStaffModel.js";
import labTestModel from "../model/labTestModel.js";
import labOrderModel from "../model/labOrderModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import { issueSessionToken, revokeSession } from "../utils/sessions.js";
import { recordAudit } from "../utils/audit.js";
import { syncAccount } from "../utils/accounts.js";
import { notifyPatientAboutOrder } from "../utils/notifications.js";
import { markRefundDueForOrder } from "../utils/payments/paymentService.js";
import {
  detectDocumentType,
  documentLinkSeconds,
  documentStorage,
  documentStorageConfigured,
  maxDocumentBytes,
} from "../utils/documentStorage.js";
import {
  labTransitions,
  orderForLab,
  pendingReport,
  reportUploadStatuses,
  summarizeLabOrders,
} from "../utils/labOrders.js";
import { labReportFields } from "../validation/schemas.js";

// Phase 6A: the laboratory portal. Every query is limited to the signed-in
// staff member's own laboratory (req.lab from authLabStaff).

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const labAudit = (req, action, targetType, targetId, details) =>
  recordAudit(req, {
    actorRole: "lab-staff",
    actorId: req.labStaff?._id,
    action,
    targetType,
    targetId,
    details,
  });

const staffActor = (req) => ({
  role: "lab-staff",
  id: String(req.labStaff._id),
  name: req.labStaff.name,
});

// ---- Session ----------------------------------------------------------------

export const loginLabStaff = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
    }
    const { email, password } = req.body;
    const staff = await labStaffModel.findOne({ email, active: true });
    const lab = staff
      ? await serviceProviderModel.exists({ _id: staff.providerId, type: "lab", active: true })
      : null;
    if (!staff || !lab || !(await bcrypt.compare(password, staff.password))) {
      recordAudit(req, {
        actorRole: "anonymous",
        action: "auth.login",
        outcome: "failure",
        targetType: "lab-staff",
        targetId: staff?._id,
      });
      return res.status(401).json({ success: false, message: "Invalid Credentials" });
    }
    const token = await issueSessionToken(req, { role: "lab-staff", subjectId: staff._id });
    recordAudit(req, {
      actorRole: "lab-staff",
      actorId: staff._id,
      action: "auth.login",
      details: { providerId: String(staff.providerId) },
    });
    await syncAccount({
      role: "lab-staff",
      subjectId: staff._id,
      email: staff.email,
      status: "active",
      signedIn: true,
    });
    res.json({
      success: true,
      token,
      mustChangePassword: Boolean(staff.mustChangePassword),
      message: "Signed in to the laboratory portal",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const logoutLabStaff = async (req, res) => {
  try {
    await revokeSession(req.sessionId, "logout");
    labAudit(req, "auth.logout");
    res.json({ success: true, message: "Signed out" });
  } catch (error) {
    serverError(res, error);
  }
};

export const getLabProfile = async (req, res) => {
  const { lab, labStaff } = req;
  res.json({
    success: true,
    staff: { _id: String(labStaff._id), name: labStaff.name, labRole: labStaff.labRole },
    lab: {
      _id: String(lab._id),
      name: lab.name,
      phone: lab.phone,
      address: lab.address,
      openingHours: lab.openingHours,
      labSettings: {
        homeCollection: Boolean(lab.labSettings?.homeCollection),
        homeCollectionFeeRs: lab.labSettings?.homeCollectionFeeRs || 0,
      },
    },
    reportUploadsEnabled: documentStorageConfigured(),
  });
};

// ---- Catalog and settings (manager) ------------------------------------------

const catalogFields =
  "name code category sampleType priceRs turnaroundHours preparation homeCollection active updatedAt";

export const listLabTests = async (req, res) => {
  try {
    const tests = await labTestModel
      .find({ providerId: req.lab._id })
      .select(catalogFields)
      .sort({ active: -1, name: 1 })
      .lean();
    res.json({ success: true, tests });
  } catch (error) {
    serverError(res, error);
  }
};

export const saveLabTest = async (req, res) => {
  try {
    const { testId, ...fields } = req.body;
    const data = { ...fields, nameKey: fields.name.toLowerCase() };
    const test = testId
      ? await labTestModel.findOneAndUpdate({ _id: testId, providerId: req.lab._id }, data, {
          new: true,
          runValidators: true,
        })
      : await labTestModel.create({ providerId: req.lab._id, ...data });
    if (!test) return res.status(404).json({ success: false, message: "Lab test not found" });
    labAudit(req, testId ? "lab-test.update" : "lab-test.create", "lab-test", test._id, {
      priceRs: fields.priceRs,
    });
    res.status(testId ? 200 : 201).json({
      success: true,
      message: testId ? "Lab test updated" : "Lab test added",
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: "This laboratory already lists a test with this name" });
    }
    serverError(res, error);
  }
};

export const setLabTestActive = async (req, res) => {
  try {
    const { testId, active } = req.body;
    const test = await labTestModel.findOneAndUpdate(
      { _id: testId, providerId: req.lab._id },
      { active },
      { new: true }
    );
    if (!test) return res.status(404).json({ success: false, message: "Lab test not found" });
    labAudit(req, "lab-test.set-active", "lab-test", testId, { active });
    res.json({
      success: true,
      message: active ? "Lab test offered again" : "Lab test no longer offered",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const saveLabSettings = async (req, res) => {
  try {
    const { homeCollection, homeCollectionFeeRs } = req.body;
    await serviceProviderModel.updateOne(
      { _id: req.lab._id, type: "lab" },
      { $set: { labSettings: { homeCollection, homeCollectionFeeRs } } }
    );
    labAudit(req, "lab.settings", "service-provider", req.lab._id, {
      homeCollection,
      homeCollectionFeeRs,
    });
    res.json({ success: true, message: "Laboratory settings saved" });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Orders -----------------------------------------------------------------

const pageSize = 30;
const openStatuses = ["booked", "sample-collected", "processing"];

export const listLabOrders = async (req, res) => {
  try {
    const { status, page } = req.validQuery;
    const filter = { providerId: req.lab._id };
    if (status === "open") filter.status = { $in: openStatuses };
    else if (status !== "all") filter.status = status;
    const [orders, total] = await Promise.all([
      labOrderModel
        .find(filter)
        .sort({ "collection.date": 1, createdAt: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      labOrderModel.countDocuments(filter),
    ]);
    res.json({
      success: true,
      orders: orders.map(orderForLab),
      page,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      total,
    });
  } catch (error) {
    serverError(res, error);
  }
};

const historyEntry = (req, status, note = "") => ({
  status,
  at: new Date(),
  by: staffActor(req),
  note,
});

// booked -> sample-collected -> processing, or cancelled with a reason.
export const updateLabOrderStatus = async (req, res) => {
  try {
    const { orderId, status, reason } = req.body;
    const now = new Date();
    const set = { status };
    if (status === "sample-collected") {
      set["collection.collectedAt"] = now;
      set["collection.collectedBy"] = staffActor(req);
    }
    if (status === "cancelled") {
      set.cancellation = { at: now, by: staffActor(req), reason };
    }
    const order = await labOrderModel.findOneAndUpdate(
      { _id: orderId, providerId: req.lab._id, status: { $in: labTransitions[status] } },
      { $set: set, $push: { statusHistory: historyEntry(req, status, status === "cancelled" ? reason : "") } },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({ success: false, message: "This order cannot move to that status now" });
    }
    labAudit(req, "lab-order.status", "lab-order", orderId, { status });
    if (status === "cancelled") {
      notifyPatientAboutOrder(order, "lab-order-cancelled", "/my-lab-tests");
      markRefundDueForOrder(order, "cancelled-by-lab");
    }
    res.json({ success: true, message: "Order updated", order: orderForLab(order) });
  } catch (error) {
    serverError(res, error);
  }
};

export const recordLabPayment = async (req, res) => {
  try {
    const { orderId } = req.body;
    const order = await labOrderModel.findOneAndUpdate(
      {
        _id: orderId,
        providerId: req.lab._id,
        status: { $ne: "cancelled" },
        "payment.status": { $ne: "paid" },
      },
      {
        $set: {
          payment: { status: "paid", method: "cash-at-lab", recordedAt: new Date(), recordedBy: staffActor(req) },
        },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({ success: false, message: "Payment is already recorded or the order is cancelled" });
    }
    labAudit(req, "lab-order.payment", "lab-order", orderId, { totalRs: order.totalRs });
    res.json({ success: true, message: "Payment recorded", order: orderForLab(order) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Reports ------------------------------------------------------------------

const storageUnavailable = (res) =>
  res.status(503).json({ success: false, message: "Document uploads are not configured on this server" });

export const uploadLabReport = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return storageUnavailable(res);
    const fields = labReportFields.safeParse(req.body ?? {});
    if (!fields.success) {
      return res.status(400).json({ success: false, message: fields.error.issues[0].message });
    }
    const type = req.file ? detectDocumentType(req.file.buffer) : null;
    if (!type || req.file.size > maxDocumentBytes) {
      return res.status(400).json({ success: false, message: "Upload a PDF, JPG or PNG file of up to 10 MB" });
    }
    const { orderId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(orderId))) {
      return res.status(404).json({ success: false, message: "Lab order not found" });
    }
    const current = await labOrderModel
      .findOne({ _id: orderId, providerId: req.lab._id })
      .select("status reports")
      .lean();
    if (!current) return res.status(404).json({ success: false, message: "Lab order not found" });
    if (!reportUploadStatuses.includes(current.status)) {
      return res.status(409).json({ success: false, message: "Collect the sample before uploading a report" });
    }
    const stored = await documentStorage.store(req.file.buffer, {
      folder: `lab-reports/${orderId}`,
      type,
    });
    const reportCount = current.reports?.length || 0;
    const report = {
      version: reportCount + 1,
      storage: {
        provider: "cloudinary",
        publicId: stored.public_id,
        resourceType: stored.resource_type,
        format: stored.format || type.format,
      },
      contentType: type.contentType,
      sizeBytes: req.file.size,
      note: fields.data.note,
      uploadedAt: new Date(),
      uploadedBy: staffActor(req),
    };
    // The report count guards against two uploads racing for one version.
    const filter = {
      _id: orderId,
      providerId: req.lab._id,
      status: { $in: reportUploadStatuses },
      reports: { $size: reportCount },
    };
    const update = { $push: { reports: report } };
    if (current.status === "sample-collected") {
      filter.status = "sample-collected";
      update.$set = { status: "processing" };
      update.$push.statusHistory = historyEntry(req, "processing");
    }
    const order = await labOrderModel.findOneAndUpdate(filter, update, { new: true });
    if (!order) {
      return res.status(409).json({ success: false, message: "The order changed while uploading. Refresh and try again." });
    }
    labAudit(req, "lab-report.upload", "lab-order", orderId, { version: report.version });
    res.status(201).json({ success: true, message: "Report uploaded. A pathologist must verify and publish it.", order: orderForLab(order) });
  } catch (error) {
    serverError(res, error);
  }
};

// Pathologists only (route guard): releases the newest unpublished version.
export const publishLabReport = async (req, res) => {
  try {
    const { orderId } = req.body;
    const current = await labOrderModel
      .findOne({ _id: orderId, providerId: req.lab._id })
      .select("status reports")
      .lean();
    const pending = current ? pendingReport(current) : null;
    if (!current || !pending || !reportUploadStatuses.includes(current.status)) {
      return res.status(409).json({ success: false, message: "There is no new report to publish" });
    }
    const now = new Date();
    const index = current.reports.length - 1;
    const order = await labOrderModel.findOneAndUpdate(
      {
        _id: orderId,
        providerId: req.lab._id,
        reports: { $size: current.reports.length },
        [`reports.${index}.publishedAt`]: { $exists: false },
      },
      {
        $set: {
          status: "report-ready",
          [`reports.${index}.publishedAt`]: now,
          [`reports.${index}.publishedBy`]: staffActor(req),
        },
        $push: {
          statusHistory: historyEntry(req, "report-ready", pending.version > 1 ? `Version ${pending.version}` : ""),
        },
      },
      { new: true }
    );
    if (!order) {
      return res.status(409).json({ success: false, message: "There is no new report to publish" });
    }
    labAudit(req, "lab-report.publish", "lab-order", orderId, { version: pending.version });
    notifyPatientAboutOrder(order, "lab-report-ready", "/my-lab-tests", `lab-report-ready:${orderId}:${pending.version}`);
    res.json({ success: true, message: "Report verified and published to the patient", order: orderForLab(order) });
  } catch (error) {
    serverError(res, error);
  }
};

export const issueReportLink = (report) => {
  const expiresAt = new Date(Date.now() + documentLinkSeconds * 1000);
  return { url: documentStorage.signedUrl(report.storage, expiresAt), expiresAt };
};

// Lab staff may open any version of their own lab's reports (to check them).
export const getLabReportLink = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return storageUnavailable(res);
    const { orderId, version } = req.body;
    const order = await labOrderModel
      .findOne({ _id: orderId, providerId: req.lab._id })
      .select("reports")
      .lean();
    const report = order?.reports?.find((item) => item.version === version);
    if (!report) return res.status(404).json({ success: false, message: "Report not found" });
    labAudit(req, "lab-report.view", "lab-order", orderId, { version });
    res.json({ success: true, ...issueReportLink(report) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Dashboard -----------------------------------------------------------------

const maxAnalyticsOrders = 5000;

export const getLabAnalytics = async (req, res) => {
  try {
    const { from, to, timeZone } = req.validQuery;
    const orders = await labOrderModel
      .find({ providerId: req.lab._id, createdAt: { $gte: from, $lt: to } })
      .select("status collection.method collection.collectedAt referral.appointmentId payment.status totalRs reports.publishedAt reports.version tests.name createdAt")
      .limit(maxAnalyticsOrders)
      .lean();
    res.json({
      success: true,
      analytics: {
        range: { from, to, timeZone },
        truncated: orders.length === maxAnalyticsOrders,
        ...summarizeLabOrders(orders, timeZone),
      },
    });
  } catch (error) {
    serverError(res, error);
  }
};
