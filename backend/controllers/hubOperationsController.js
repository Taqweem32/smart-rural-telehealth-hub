import appointmentModel from "../model/appointmentModel.js";
import hubModel from "../model/hubModel.js";
import hubVisitModel from "../model/hubVisitModel.js";
import hubResourceModel from "../model/hubResourceModel.js";
import hubDocumentModel from "../model/hubDocumentModel.js";
import rescheduleAppointment from "../utils/rescheduleAppointment.js";
import { summarizeHubUtilization } from "../utils/hubAnalytics.js";
import {
  detectDocumentType,
  documentLinkSeconds,
  documentStorage,
  documentStorageConfigured,
  maxDocumentBytes,
} from "../utils/documentStorage.js";
import { recordAudit } from "../utils/audit.js";
import { hubDocumentFields } from "../validation/schemas.js";

// Phase 5B: hub rescheduling, equipment, patient documents and utilization.
// Hub staff act only on their own hub (req.hub from authHubStaff); admins
// act through permissions; doctors see documents of their own hub
// appointments only.

const serverError = (res, error) => {
  console.error(error);
  return res.status(500).json({ success: false, message: "An unexpected server error occurred" });
};

const staffAudit = (req, action, targetType, targetId, details) =>
  recordAudit(req, {
    actorRole: "hub-staff",
    actorId: req.hubStaff?._id,
    action,
    targetType,
    targetId,
    details,
  });

// ---- Rescheduling ---------------------------------------------------------

export const rescheduleHubAppointment = async (req, res) => {
  try {
    const { appointmentId, slotDate, slotTime, timeZone } = req.body;
    const result = await rescheduleAppointment({
      appointmentId,
      hubId: String(req.hub._id),
      by: "hub",
      slotDate,
      slotTime,
      timeZone,
      // Once the patient is at the hub, the visit is under way.
      beforeMove: async () =>
        (await hubVisitModel.exists({ appointmentId, "checkIn.at": { $exists: true } }))
          ? "The patient is already checked in, so this visit cannot be moved"
          : null,
    });
    if (!result.success) return res.status(409).json({ success: false, message: result.message });
    staffAudit(req, "appointment.reschedule", "appointment", appointmentId, { by: "hub" });
    res.json({ success: true, message: result.message, appointment: result.appointment });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Equipment and resources ----------------------------------------------

const resourceFields = "name category quantity status note lastCheckedAt updatedBy active updatedAt";

export const listResourcesForStaff = async (req, res) => {
  try {
    const resources = await hubResourceModel
      .find({ hubId: req.hub._id, active: true })
      .select(resourceFields)
      .sort({ category: 1, name: 1 })
      .lean();
    res.json({ success: true, resources });
  } catch (error) {
    serverError(res, error);
  }
};

export const reportResourceStatus = async (req, res) => {
  try {
    const { resourceId, status, note } = req.body;
    const resource = await hubResourceModel.findOneAndUpdate(
      { _id: resourceId, hubId: req.hub._id, active: true },
      {
        status,
        note,
        lastCheckedAt: new Date(),
        updatedBy: { role: "hub-staff", id: String(req.hubStaff._id), name: req.hubStaff.name },
      },
      { new: true }
    );
    if (!resource) {
      return res.status(404).json({ success: false, message: "Equipment item not found" });
    }
    staffAudit(req, "hub-resource.status", "hub-resource", resourceId, { status });
    res.json({ success: true, message: "Equipment status updated" });
  } catch (error) {
    serverError(res, error);
  }
};

export const listResourcesForAdmin = async (req, res) => {
  try {
    const resources = await hubResourceModel
      .find({ hubId: req.validQuery.hubId })
      .select(`${resourceFields} hubId`)
      .sort({ active: -1, category: 1, name: 1 })
      .lean();
    res.json({ success: true, resources });
  } catch (error) {
    serverError(res, error);
  }
};

const adminAudit = (req, action, targetId, details) =>
  recordAudit(req, {
    actorRole: "admin",
    actorId: req.admin?.id,
    action,
    targetType: "hub-resource",
    targetId,
    details,
  });

export const saveResource = async (req, res) => {
  try {
    const { resourceId, hubId, ...fields } = req.body;
    if (!(await hubModel.exists({ _id: hubId }))) {
      return res.status(400).json({ success: false, message: "Choose an active hub" });
    }
    const update = {
      ...fields,
      lastCheckedAt: new Date(),
      updatedBy: { role: "admin", id: String(req.admin?.id || ""), name: req.admin?.name || "" },
    };
    const resource = resourceId
      ? await hubResourceModel.findOneAndUpdate({ _id: resourceId, hubId }, update, {
          new: true,
          runValidators: true,
        })
      : await hubResourceModel.create({ hubId, ...update });
    if (!resource) {
      return res.status(404).json({ success: false, message: "Equipment item not found" });
    }
    adminAudit(req, resourceId ? "hub-resource.update" : "hub-resource.create", resource._id, {
      hubId: String(hubId),
    });
    res.status(resourceId ? 200 : 201).json({
      success: true,
      message: resourceId ? "Equipment item updated" : "Equipment item added",
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const setResourceActive = async (req, res) => {
  try {
    const { resourceId, active } = req.body;
    const resource = await hubResourceModel.findByIdAndUpdate(resourceId, { active }, { new: true });
    if (!resource) {
      return res.status(404).json({ success: false, message: "Equipment item not found" });
    }
    adminAudit(req, "hub-resource.set-active", resourceId, { active });
    res.json({
      success: true,
      message: active ? "Equipment item restored" : "Equipment item removed from the list",
    });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Patient documents ----------------------------------------------------

const publicDocument = (document) => ({
  _id: String(document._id),
  appointmentId: document.appointmentId,
  kind: document.kind,
  title: document.title,
  contentType: document.contentType,
  sizeBytes: document.sizeBytes,
  uploadedBy: document.uploadedBy?.name || "",
  createdAt: document.createdAt,
});

const storageUnavailable = (res) =>
  res.status(503).json({
    success: false,
    message: "Document uploads are not configured on this server",
  });

const findHubAppointment = (req, appointmentId) =>
  appointmentModel
    .findOne({ _id: appointmentId, hubId: String(req.hub._id), bookingSource: "hub" })
    .select("_id cancelled")
    .lean();

export const listDocumentsForStaff = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(appointmentId)) || !(await findHubAppointment(req, appointmentId))) {
      return res.status(404).json({ success: false, message: "Active appointment for this hub was not found" });
    }
    const documents = await hubDocumentModel
      .find({ appointmentId: String(appointmentId), removedAt: { $exists: false } })
      .sort({ createdAt: 1 })
      .lean();
    res.json({
      success: true,
      uploadsEnabled: documentStorageConfigured(),
      documents: documents.map(publicDocument),
    });
  } catch (error) {
    serverError(res, error);
  }
};

export const uploadDocumentForStaff = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return storageUnavailable(res);
    const { appointmentId } = req.params;
    const fields = hubDocumentFields.safeParse(req.body ?? {});
    if (!fields.success) {
      return res.status(400).json({ success: false, message: fields.error.issues[0].message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Upload a PDF, JPG or PNG file of up to 10 MB" });
    }
    // Trust the file's first bytes, not its name or declared type.
    const type = detectDocumentType(req.file.buffer);
    if (!type || req.file.size > maxDocumentBytes) {
      return res.status(400).json({ success: false, message: "Upload a PDF, JPG or PNG file of up to 10 MB" });
    }
    if (!/^[a-f\d]{24}$/i.test(String(appointmentId))) {
      return res.status(404).json({ success: false, message: "Active appointment for this hub was not found" });
    }
    const appointment = await findHubAppointment(req, appointmentId);
    if (!appointment || appointment.cancelled) {
      return res.status(404).json({ success: false, message: "Active appointment for this hub was not found" });
    }
    const stored = await documentStorage.store(req.file.buffer, {
      folder: `hub-documents/${appointment._id}`,
      type,
    });
    const document = await hubDocumentModel.create({
      hubId: req.hub._id,
      appointmentId: String(appointment._id),
      kind: fields.data.kind,
      title: fields.data.title,
      contentType: type.contentType,
      sizeBytes: req.file.size,
      storage: {
        provider: "cloudinary",
        publicId: stored.public_id,
        resourceType: stored.resource_type,
        format: stored.format || type.format,
      },
      patientConsent: true,
      uploadedBy: { staffId: req.hubStaff._id, name: req.hubStaff.name },
    });
    staffAudit(req, "hub-document.upload", "appointment", appointment._id, {
      documentId: String(document._id),
      kind: document.kind,
    });
    res.status(201).json({ success: true, message: "Document saved", document: publicDocument(document) });
  } catch (error) {
    serverError(res, error);
  }
};

const issueLink = (document) => {
  const expiresAt = new Date(Date.now() + documentLinkSeconds * 1000);
  return { url: documentStorage.signedUrl(document.storage, expiresAt), expiresAt };
};

export const getDocumentLinkForStaff = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return storageUnavailable(res);
    const document = await hubDocumentModel
      .findOne({ _id: req.body.documentId, hubId: req.hub._id, removedAt: { $exists: false } })
      .lean();
    if (!document) return res.status(404).json({ success: false, message: "Document not found" });
    staffAudit(req, "hub-document.view", "appointment", document.appointmentId, {
      documentId: String(document._id),
    });
    res.json({ success: true, ...issueLink(document) });
  } catch (error) {
    serverError(res, error);
  }
};

export const removeDocumentForStaff = async (req, res) => {
  try {
    const document = await hubDocumentModel.findOneAndUpdate(
      { _id: req.body.documentId, hubId: req.hub._id, removedAt: { $exists: false } },
      { removedAt: new Date(), removedBy: { staffId: req.hubStaff._id, name: req.hubStaff.name } },
      { new: true }
    );
    if (!document) return res.status(404).json({ success: false, message: "Document not found" });
    staffAudit(req, "hub-document.remove", "appointment", document.appointmentId, {
      documentId: String(document._id),
    });
    res.json({ success: true, message: "Document removed from this visit" });
  } catch (error) {
    serverError(res, error);
  }
};

const doctorHubAppointment = (req, appointmentId) =>
  appointmentModel
    .findOne({ _id: appointmentId, docId: String(req.doctorId), bookingSource: "hub" })
    .select("_id")
    .lean();

export const listDocumentsForDoctor = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(appointmentId)) || !(await doctorHubAppointment(req, appointmentId))) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }
    const documents = await hubDocumentModel
      .find({ appointmentId: String(appointmentId), removedAt: { $exists: false } })
      .sort({ createdAt: 1 })
      .lean();
    res.json({ success: true, documents: documents.map(publicDocument) });
  } catch (error) {
    serverError(res, error);
  }
};

export const getDocumentLinkForDoctor = async (req, res) => {
  try {
    if (!documentStorageConfigured()) return storageUnavailable(res);
    const document = await hubDocumentModel
      .findOne({ _id: req.body.documentId, removedAt: { $exists: false } })
      .lean();
    if (!document || !(await doctorHubAppointment(req, document.appointmentId))) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }
    recordAudit(req, {
      actorRole: "doctor",
      actorId: req.doctorId,
      action: "hub-document.view",
      targetType: "appointment",
      targetId: document.appointmentId,
      details: { documentId: String(document._id) },
    });
    res.json({ success: true, ...issueLink(document) });
  } catch (error) {
    serverError(res, error);
  }
};

// ---- Utilization ----------------------------------------------------------

const maxAnalyticsAppointments = 5000;

const loadUtilization = async (hubId, { from, to, timeZone }) => {
  const appointments = await appointmentModel
    .find({ hubId: String(hubId), bookingSource: "hub", scheduledAt: { $gte: from, $lt: to } })
    .select("_id docId docData.name scheduledAt cancelled isCompleted noShow payment paymentProvider rescheduleCount attendance")
    .limit(maxAnalyticsAppointments)
    .lean();
  const ids = appointments.map(({ _id }) => String(_id));
  const [visits, resources] = await Promise.all([
    ids.length
      ? hubVisitModel
          .find({ appointmentId: { $in: ids } })
          .select("appointmentId checkIn.at vitals.measuredAt readyForDoctor.at discharge.at discharge.outcome")
          .lean()
      : [],
    hubResourceModel.find({ hubId, active: true }).select("status active").lean(),
  ]);
  return {
    range: { from, to, timeZone },
    truncated: appointments.length === maxAnalyticsAppointments,
    ...summarizeHubUtilization({ appointments, visits, resources, timeZone }),
  };
};

export const getUtilizationForStaff = async (req, res) => {
  try {
    res.json({ success: true, utilization: await loadUtilization(req.hub._id, req.validQuery) });
  } catch (error) {
    serverError(res, error);
  }
};

export const getUtilizationForAdmin = async (req, res) => {
  try {
    const { hubId } = req.validQuery;
    if (!(await hubModel.exists({ _id: hubId }))) {
      return res.status(404).json({ success: false, message: "Hub not found" });
    }
    res.json({ success: true, utilization: await loadUtilization(hubId, req.validQuery) });
  } catch (error) {
    serverError(res, error);
  }
};
