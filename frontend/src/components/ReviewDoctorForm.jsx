/* eslint react/prop-types: off */
import { useContext, useState } from "react";
import axios from "axios";
import { Star } from "lucide-react";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Inline review form for a completed visit. One review per appointment.
const ReviewDoctorForm = ({ appointmentId, onDone }) => {
  const { t, tm } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!rating) {
      toast.warn(t("Choose a rating from 1 to 5"));
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/review-doctor",
        { appointmentId, rating, comment },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        onDone();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button className="hms-button-secondary w-full" type="button" onClick={() => setOpen(true)}>
        {t("Review this doctor")}
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-slate-200 p-3 text-sm">
      <p className="font-medium text-ink">{t("How was your visit?")}</p>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label={t("Rating")}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            aria-checked={rating === value}
            aria-label={`${value} / 5`}
            key={value}
            onClick={() => setRating(value)}
            role="radio"
            type="button"
          >
            <Star
              aria-hidden="true"
              className={`h-6 w-6 ${value <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300"}`}
            />
          </button>
        ))}
      </div>
      <textarea
        className="hms-control mt-2 w-full"
        maxLength={500}
        placeholder={t("Optional comment (do not include personal or medical details)")}
        rows={3}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
      <p className="mt-1 text-xs text-slate-400">
        {t("Your name is not shown. Reviews appear as “Verified patient”.")}
      </p>
      <div className="mt-2 flex gap-2">
        <button className="hms-button-primary" disabled={busy} type="button" onClick={submit}>
          {busy ? t("Saving...") : t("Publish review")}
        </button>
        <button className="hms-button-secondary" type="button" onClick={() => setOpen(false)}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
};

export default ReviewDoctorForm;
