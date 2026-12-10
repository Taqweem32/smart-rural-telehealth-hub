import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { UserRound, X } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";
import { shareItemLabels } from "../../utils/assistant.js";

// Phase A6: the patient chooses what this one chat may see from their
// account. Nothing is shared until they tick the box and press Share; the
// choice is sent with their next message.

const itemHints = {
  profile: "Age, gender, blood group, and the conditions, allergies and medicines you entered yourself",
  appointments: "Up to 3 upcoming visits: the doctor's speciality, the date and the type of visit",
};

const AssistantShareDialog = ({ initialItems, onClose, onShare }) => {
  const { t } = useLanguage();
  const [items, setItems] = useState(initialItems);
  const [agreed, setAgreed] = useState(false);
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (item) =>
    setItems((list) => (list.includes(item) ? list.filter((value) => value !== item) : [...list, item]));

  const submit = (event) => {
    event.preventDefault();
    if (!agreed || !items.length) return;
    onShare(Object.keys(shareItemLabels).filter((item) => items.includes(item)));
  };

  return (
    <div className="assistant-theme fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="assistant-share-title">
      <button aria-label={t("Close")} className="absolute inset-0 bg-black/30" onClick={onClose} type="button" />
      <form className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onSubmit={submit}>
        <button
          aria-label={t("Close")}
          className="absolute end-3 top-3 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
          onClick={onClose}
          ref={closeRef}
          type="button"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
        <h2 className="flex items-center gap-2 pe-8 text-lg font-semibold text-ink" id="assistant-share-title">
          <UserRound aria-hidden="true" className="h-5 w-5 text-primary" />
          {t("Use my health details in this chat")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("The assistant can give more relevant general information, and help you prepare for a visit, if it knows a little about you.")}
        </p>

        <fieldset className="mt-4 space-y-2">
          <legend className="text-sm font-medium text-ink">{t("What may this chat see?")}</legend>
          {Object.entries(shareItemLabels).map(([item, label]) => (
            <label className="flex cursor-pointer gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm" key={item}>
              <input checked={items.includes(item)} className="mt-1 h-4 w-4 accent-primary" onChange={() => toggle(item)} type="checkbox" />
              <span>
                <span className="block font-medium text-ink">{t(label)}</span>
                <span className="block text-xs leading-5 text-slate-500">{t(itemHints[item])}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="mt-4 rounded-xl border border-primary/20 bg-primary-light/60 p-3 text-sm leading-6 text-ink">
          {t(
            "For this chat only, the details you tick are read from your account each time you send a message and sent with your question to the AI service that writes the answer. Your name, phone number, address, ID numbers, family members' details and doctors' records are never included, and medicine amounts are left out. Profile details are what you entered yourself and are not checked by a doctor. You can stop sharing at any time; it also ends when you delete the chat."
          )}
        </div>

        <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-ink">
          <input checked={agreed} className="mt-1 h-4 w-4 accent-primary" onChange={(event) => setAgreed(event.target.checked)} type="checkbox" />
          {t("I agree to share these details with the assistant in this chat.")}
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <button className="rounded-xl px-4 py-2 text-sm text-slate-500 hover:bg-slate-100" onClick={onClose} type="button">
            {t("Cancel")}
          </button>
          <button className="hms-button-primary px-4 py-2" disabled={!agreed || !items.length} type="submit">
            {t("Share with this chat")}
          </button>
        </div>
      </form>
    </div>
  );
};

AssistantShareDialog.propTypes = {
  initialItems: PropTypes.arrayOf(PropTypes.string).isRequired,
  onClose: PropTypes.func.isRequired,
  onShare: PropTypes.func.isRequired,
};

export default AssistantShareDialog;
