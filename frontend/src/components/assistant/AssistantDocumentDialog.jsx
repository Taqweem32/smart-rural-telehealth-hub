import { useContext, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { FileText, Loader2, Lock, X } from "lucide-react";
import { AppContext } from "../../context/AppContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import { uploadAssistantDocument } from "../../utils/assistant.js";

// Phase A5: asks for consent before one document is sent to the assistant.
// Nothing is uploaded until the patient ticks the box and presses Upload.
const kinds = [
  { value: "report", label: "Lab or test report" },
  { value: "prescription", label: "Prescription" },
  { value: "other", label: "Other medical document" },
];

const AssistantDocumentDialog = ({ file, options, onClose, onUploaded }) => {
  const { t, tm } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [kind, setKind] = useState("report");
  const [privateMode, setPrivateMode] = useState(!options.cloud);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const isPhoto = file.type !== "application/pdf";
  const photoBlocked = isPhoto && (privateMode || !options.photos);

  const submit = async (event) => {
    event.preventDefault();
    if (!agreed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const document = await uploadAssistantDocument({ backendUrl, token, file, kind, privateMode });
      onUploaded(document);
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <div className="assistant-theme fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="assistant-document-title">
      <button aria-label={t("Close")} className="absolute inset-0 bg-black/30" disabled={busy} onClick={onClose} type="button" />
      <form className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onSubmit={submit}>
        <button
          aria-label={t("Close")}
          className="absolute end-3 top-3 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
          disabled={busy}
          onClick={onClose}
          ref={closeRef}
          type="button"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
        <h2 className="pe-8 text-lg font-semibold text-ink" id="assistant-document-title">
          {t("Ask about a document")}
        </h2>
        <p className="mt-2 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
          <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="truncate" dir="auto">{file.name}</span>
        </p>

        <fieldset className="mt-4">
          <legend className="text-sm font-medium text-ink">{t("What is this document?")}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {kinds.map((item) => (
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                  kind === item.value ? "border-primary bg-primary-light text-primary-dark" : "border-slate-200 text-slate-600"
                }`}
                key={item.value}
              >
                <input checked={kind === item.value} className="accent-primary" name="kind" onChange={() => setKind(item.value)} type="radio" />
                {t(item.label)}
              </label>
            ))}
          </div>
        </fieldset>

        {options.cloud && options.private && (
          <fieldset className="mt-4">
            <legend className="text-sm font-medium text-ink">{t("Who reads it?")}</legend>
            <div className="mt-2 space-y-2">
              <label className="flex cursor-pointer gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600">
                <input checked={!privateMode} className="mt-1 accent-primary" name="reader" onChange={() => setPrivateMode(false)} type="radio" />
                {t("The AI service (better answers, reads photos and scans)")}
              </label>
              <label className="flex cursor-pointer gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600">
                <input checked={privateMode} className="mt-1 accent-primary" name="reader" onChange={() => setPrivateMode(true)} type="radio" />
                <span>
                  <Lock aria-hidden="true" className="me-1 inline h-3.5 w-3.5" />
                  {t("Private: only this website's own AI (PDFs with text only)")}
                </span>
              </label>
            </div>
          </fieldset>
        )}

        <div className="mt-4 rounded-xl border border-primary/20 bg-primary-light/60 p-3 text-sm leading-6 text-ink">
          {privateMode
            ? t(
                "Private mode: the document stays on this website. It is read on our server and explained by this website's own AI. Nothing is sent to an outside AI service."
              )
            : t(
                "The text of this document is sent to an AI service outside this website to explain it. For a photo or scanned page, the image itself is sent to Google Gemini to read the text."
              )}{" "}
          {t(
            "Names, phone numbers and ID numbers that we can find are removed from the text first, but details printed elsewhere on the page may remain. The file itself is not stored; the text read from it is kept with this chat for 30 days or until you delete the chat. The explanation is general information, not a diagnosis. Ask your doctor about your results."
          )}
        </div>
        {photoBlocked && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {tm(
              privateMode
                ? {
                    message: "In private mode only PDFs with text can be read. This file looks like a scan or photo.",
                    messageCode: "ASSISTANT_DOCUMENT_PRIVATE_SCAN",
                  }
                : {
                    message: "Photos and scanned documents cannot be read on this website yet. Upload a PDF that has text.",
                    messageCode: "ASSISTANT_DOCUMENT_NO_VISION",
                  }
            )}
          </p>
        )}

        <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-ink">
          <input checked={agreed} className="mt-1 h-4 w-4 accent-primary" onChange={(event) => setAgreed(event.target.checked)} type="checkbox" />
          {t("I agree to share this document with the assistant as described above.")}
        </label>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            {tm(error)}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button className="rounded-xl px-4 py-2 text-sm text-slate-500 hover:bg-slate-100" disabled={busy} onClick={onClose} type="button">
            {t("Cancel")}
          </button>
          <button className="hms-button-primary px-4 py-2" disabled={!agreed || busy || photoBlocked} type="submit">
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {t(busy ? "Reading the document..." : "Upload")}
          </button>
        </div>
      </form>
    </div>
  );
};

AssistantDocumentDialog.propTypes = {
  file: PropTypes.shape({ name: PropTypes.string, type: PropTypes.string }).isRequired,
  options: PropTypes.shape({ cloud: PropTypes.bool, private: PropTypes.bool, photos: PropTypes.bool }).isRequired,
  onClose: PropTypes.func.isRequired,
  onUploaded: PropTypes.func.isRequired,
};

export default AssistantDocumentDialog;
