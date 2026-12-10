import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { formatShareDate, shareStatusLabels } from "../utils/recordSharing.js";

// Phase 8C: every consent the patient gave to share visit records, with how
// often each doctor opened them, and a way to stop each one.
const RecordSharing = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [shares, setShares] = useState(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/user/record-sharing`, { headers: { token } });
      if (data.success) setShares(data.shares);
      else toast.error(tm(data));
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, tm, token]);

  useEffect(() => {
    if (token) load();
  }, [load, token]);

  const stop = async (appointmentId) => {
    if (!window.confirm(t("Stop sharing these records with this doctor?"))) return;
    setBusy(appointmentId);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/user/record-sharing/revoke`,
        { appointmentId },
        { headers: { token } }
      );
      if (data.success) toast.success(tm(data));
      else toast.error(tm(data));
      await load();
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setBusy("");
    }
  };

  if (!token) return <main className="py-12 text-center">{t("Please log in to continue.")}</main>;

  return (
    <main className="mx-auto max-w-3xl space-y-5 pb-16">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{t("Record sharing")}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("Doctors you shared earlier visit records with. Start sharing from a visit in My appointments.")}
        </p>
      </header>
      {shares === null ? (
        <p className="text-sm text-slate-500">{t("Loading...")}</p>
      ) : shares.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          {t("You have not shared any records.")}
        </p>
      ) : (
        <ul className="space-y-3">
          {shares.map((share) => (
            <li className="hms-surface space-y-2 p-4 text-sm" key={share.appointmentId}>
              <p className="font-semibold text-ink">
                {share.doctorName}
                {share.patientName ? ` · ${t("For")}: ${share.patientName}` : ""}
              </p>
              <p className="text-slate-600">
                {t(shareStatusLabels[share.status] || "")}
                {share.status === "active" ? ` · ${t("until")} ${formatShareDate(share.expiresAt, language)}` : ""}
                {" · "}
                {t("Records shared")}: {share.recordCount} · {t("Times opened by the doctor")}: {share.views.count}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:border-primary/40 hover:text-primary-dark"
                  to={`/my-appointments/${share.appointmentId}/share-records`}
                >
                  {t("Manage")}
                </Link>
                {share.status === "active" && (
                  <button
                    className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                    disabled={busy === share.appointmentId}
                    onClick={() => stop(share.appointmentId)}
                    type="button"
                  >
                    {t("Stop sharing")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
};

export default RecordSharing;
