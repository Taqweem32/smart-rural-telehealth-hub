/* eslint react/prop-types: off */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";
import { documentKinds } from "../hub/operations.js";

// Phase 5B: documents the patient brought to the hub (earlier prescriptions,
// lab reports...). Hub staff upload them with the patient's consent; the
// appointment's doctor can open them. Files are never public: each "Open"
// asks the server for a link that expires after 15 minutes.


const maxBytes = 10 * 1024 * 1024;

const HubDocumentsPanel = ({ appointmentId, mode = "staff", backendUrl, headers, online = true, canUpload = true }) => {
  const { t, tm, language } = useLanguage();
  const [documents, setDocuments] = useState(null);
  const [uploadsEnabled, setUploadsEnabled] = useState(false);
  const [form, setForm] = useState({ kind: "", title: "", consent: false });
  const [busy, setBusy] = useState("");
  const fileInput = useRef(null);
  const headerKey = JSON.stringify(headers);
  const base = mode === "doctor" ? `${backendUrl}/api/doctor` : `${backendUrl}/api/hub-staff`;
  const listUrl =
    mode === "doctor" ? `${base}/hub-documents/${appointmentId}` : `${base}/appointments/${appointmentId}/documents`;
  const linkUrl = mode === "doctor" ? `${base}/hub-documents/link` : `${base}/documents/link`;

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(listUrl, { headers: JSON.parse(headerKey) });
      if (data.success) {
        setDocuments(data.documents);
        setUploadsEnabled(data.uploadsEnabled === true);
      } else setDocuments((current) => current ?? null);
    } catch (error) {
      // Not a hub appointment (doctor view) or offline: show nothing new.
      if (error.response?.status !== 404) console.error(error);
    }
  }, [headerKey, listUrl]);

  useEffect(() => {
    if (online) load();
  }, [load, online]);

  const open = async (document) => {
    // Open the tab first so the browser does not block it as a pop-up.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(document._id);
    try {
      const { data } = await axios.post(linkUrl, { documentId: document._id }, { headers: JSON.parse(headerKey) });
      if (data.success) {
        if (tab) tab.location.href = data.url;
        else window.open(data.url, "_blank", "noopener,noreferrer");
      } else {
        tab?.close();
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      tab?.close();
      toast.error(error.response ? tm(error.response.data) : t("Documents need a connection"));
    } finally {
      setBusy("");
    }
  };

  const remove = async (document) => {
    if (!window.confirm(t("Remove this document from the visit?"))) return;
    setBusy(document._id);
    try {
      const { data } = await axios.post(`${base}/documents/remove`, { documentId: document._id }, { headers: JSON.parse(headerKey) });
      if (data.success) {
        toast.success(tm(data));
        load();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(error.response ? tm(error.response.data) : t("Documents need a connection"));
    } finally {
      setBusy("");
    }
  };

  const upload = async (event) => {
    event.preventDefault();
    const file = fileInput.current?.files?.[0];
    if (!file || file.size > maxBytes || !["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      toast.error(t("Upload a PDF, JPG or PNG file of up to 10 MB"));
      return;
    }
    const body = new FormData();
    body.append("kind", form.kind);
    body.append("title", form.title);
    body.append("patientConsent", form.consent ? "true" : "false");
    body.append("file", file);
    setBusy("upload");
    try {
      const { data } = await axios.post(listUrl, body, { headers: JSON.parse(headerKey) });
      if (data.success) {
        toast.success(tm(data));
        setForm({ kind: "", title: "", consent: false });
        if (fileInput.current) fileInput.current.value = "";
        load();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(error.response ? tm(error.response.data) : t("Documents need a connection"));
    } finally {
      setBusy("");
    }
  };

  if (documents === null) return null;
  if (mode === "doctor" && documents.length === 0) return null;

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const kindLabel = (kind) => t(documentKinds.find(([value]) => value === kind)?.[1] || "Other document");

  const list = (
    <ul className="space-y-2">
      {documents.map((document) => (
        <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm" key={document._id}>
          <span className="min-w-0">
            <span className="font-medium text-ink">{kindLabel(document.kind)}</span>
            {document.title ? ` · ${document.title}` : ""}
            <span className="block text-xs text-slate-500">
              {formatTime(document.createdAt)}
              {document.uploadedBy ? ` · ${document.uploadedBy}` : ""} · {Math.max(1, Math.round(document.sizeBytes / 1024))} KB
            </span>
          </span>
          <span className="flex gap-2">
            <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold disabled:opacity-50" disabled={!online || busy === document._id} onClick={() => open(document)} type="button">
              {t("Open")}
            </button>
            {mode === "staff" && canUpload && (
              <button className="rounded-lg border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700 disabled:opacity-50" disabled={!online || busy === document._id} onClick={() => remove(document)} type="button">
                {t("Remove")}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );

  if (mode === "doctor") {
    return (
      <section className="hms-surface space-y-3 p-5">
        <div>
          <h2 className="text-lg font-semibold text-ink">{t("Documents from the hub")}</h2>
          <p className="mt-1 text-xs text-slate-500">{t("Shared by the patient at the hub. Links open for 15 minutes.")}</p>
        </div>
        {list}
      </section>
    );
  }

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold text-ink">{t("Patient documents")}</h4>
      {documents.length === 0 ? <p className="text-sm text-slate-500">{t("No documents added")}</p> : list}
      {canUpload && !uploadsEnabled && (
        <p className="text-xs text-slate-500">{t("Document uploads are not configured on this server")}</p>
      )}
      {canUpload && uploadsEnabled && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={upload}>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Document type")}
            <select className="hms-control block" onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))} required value={form.kind}>
              <option disabled value="">{t("Choose the document type")}</option>
              {documentKinds.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <label className="min-w-[180px] flex-1 space-y-1 text-sm font-medium text-slate-600">
            {t("Short description (optional)")}
            <input className="hms-control w-full" maxLength={120} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} value={form.title} />
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("File (PDF, JPG or PNG, up to 10 MB)")}
            <input accept="application/pdf,image/jpeg,image/png" className="block text-sm" ref={fileInput} required type="file" />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input checked={form.consent} onChange={(event) => setForm((current) => ({ ...current, consent: event.target.checked }))} type="checkbox" />
            {t("The patient agrees to share this document with their doctor")}
          </label>
          <button className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark disabled:opacity-50" disabled={!online || !form.consent || busy === "upload"} type="submit">
            {t(busy === "upload" ? "Uploading..." : "Upload")}
          </button>
        </form>
      )}
    </div>
  );
};

export default HubDocumentsPanel;
