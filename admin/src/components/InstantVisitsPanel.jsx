import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";

const choices = [
  { minutes: 30, label: "30 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
];

// Phase 4B: the doctor offers start-now video/audio visits for a while.
// Patients then see "See the doctor now" on the booking page.
const InstantVisitsPanel = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [instant, setInstant] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/doctor/instant`, {
        headers: { dToken },
      });
      if (data.success) setInstant(data.instant);
    } catch (error) {
      console.error(error);
    }
  }, [backendUrl, dToken]);

  useEffect(() => {
    if (dToken) load();
  }, [dToken, load]);

  // Turns itself off on screen when the time runs out.
  useEffect(() => {
    if (!instant?.until) return undefined;
    const left = new Date(instant.until).getTime() - Date.now();
    const timer = window.setTimeout(load, Math.max(1000, left + 1000));
    return () => window.clearTimeout(timer);
  }, [instant, load]);

  const save = async (minutes) => {
    setSaving(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/doctor/instant`,
        { minutes },
        { headers: { dToken } }
      );
      if (data.success) {
        setInstant(data.instant);
        toast.success(tm(data));
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || error));
    } finally {
      setSaving(false);
    }
  };

  if (!instant) return null;
  const until = instant.until
    ? new Date(instant.until).toLocaleTimeString(language === "ur" ? "ur-PK" : "en-PK", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <section
      aria-labelledby="instant-visits-title"
      className={`mb-5 rounded-xl border p-4 ${instant.active ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="instant-visits-title" className="font-semibold text-ink">
            {t("Instant visits")}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {instant.active
              ? `${t("On until")} ${until}. ${t("Patients can book a video or audio visit that starts now. It is approved automatically; they pay before joining.")}`
              : t("Off. Turn on to let patients book a video or audio visit that starts now.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <button
              key={choice.minutes}
              type="button"
              disabled={saving}
              onClick={() => save(choice.minutes)}
              className="hms-button-secondary rounded-lg px-3 py-2 text-xs disabled:opacity-50"
            >
              {t("On for")} {t(choice.label)}
            </button>
          ))}
          {instant.active && (
            <button
              type="button"
              disabled={saving}
              onClick={() => save(0)}
              className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
            >
              {t("Turn off")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export default InstantVisitsPanel;
