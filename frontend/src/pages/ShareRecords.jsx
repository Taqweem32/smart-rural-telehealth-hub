import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { formatShareDate, shareStatusLabels } from "../utils/recordSharing.js";

// Phase 8C: the patient chooses which earlier visit records (written by other
// doctors) the doctor of this appointment may read, and for how long.

const visitDate = (item, language) =>
  item.visitDate ? formatShareDate(item.visitDate, language) : (item.slotDate || "").replaceAll("_", "/");

const ShareRecords = () => {
  const { t, tm, language } = useLanguage();
  const { appointmentId } = useParams();
  const { backendUrl, token } = useContext(AppContext);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await axios.get(`${backendUrl}/api/user/record-sharing/${appointmentId}`, {
        headers: { token },
      });
      if (!response.data.success) {
        setError(tm(response.data));
        return;
      }
      setData(response.data);
      const share = response.data.share;
      setSelected(share?.status === "active" ? share.recordIds : []);
    } catch (requestError) {
      setError(tm(requestError.response?.data || { message: requestError.message }));
    }
  }, [appointmentId, backendUrl, tm, token]);

  useEffect(() => {
    if (token) load();
  }, [load, token]);

  const toggle = (recordId) =>
    setSelected((current) =>
      current.includes(recordId) ? current.filter((item) => item !== recordId) : [...current, recordId]
    );

  const share = async () => {
    setBusy(true);
    try {
      const response = await axios.post(
        `${backendUrl}/api/user/record-sharing`,
        { appointmentId, recordIds: selected, days },
        { headers: { token } }
      );
      if (response.data.success) {
        toast.success(tm(response.data));
        await load();
      } else toast.error(tm(response.data));
    } catch (requestError) {
      toast.error(tm(requestError.response?.data || { message: requestError.message }));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!window.confirm(t("Stop sharing these records with this doctor?"))) return;
    setBusy(true);
    try {
      const response = await axios.post(
        `${backendUrl}/api/user/record-sharing/revoke`,
        { appointmentId },
        { headers: { token } }
      );
      if (response.data.success) {
        toast.success(tm(response.data));
        await load();
      } else toast.error(tm(response.data));
    } catch (requestError) {
      toast.error(tm(requestError.response?.data || { message: requestError.message }));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return <main className="py-12 text-center">{t("Please log in to continue.")}</main>;
  }
  if (error) {
    return (
      <main className="mx-auto my-10 max-w-2xl">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700" role="alert">
          {error}
        </p>
      </main>
    );
  }
  if (!data) return <main className="py-12 text-center">{t("Loading...")}</main>;

  const current = data.share;
  const active = current?.status === "active";

  return (
    <main className="mx-auto max-w-3xl space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className="text-sm font-medium text-primary hover:underline" to="/my-appointments">
          {t("Back to my appointments")}
        </Link>
        <Link className="text-sm font-medium text-primary hover:underline" to="/record-sharing">
          {t("All record sharing")}
        </Link>
      </div>

      <header>
        <h1 className="text-2xl font-semibold text-ink">
          {t("Share earlier records with")} {data.doctorName}
        </h1>
        {data.patientName && (
          <p className="mt-1 text-sm text-slate-600">
            {t("For")}: {data.patientName}
          </p>
        )}
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t(
            "Only the records you tick are shared, only with this doctor, until the date you choose. You can stop sharing at any time. Each time the doctor opens them is counted here."
          )}
        </p>
      </header>

      {current && (
        <section className="hms-surface space-y-2 p-5 text-sm">
          <p className="font-semibold text-ink">
            {t(shareStatusLabels[current.status] || "")}
            {active ? ` · ${t("until")} ${formatShareDate(current.expiresAt, language)}` : ""}
          </p>
          <p className="text-slate-600">
            {t("Records shared")}: {current.recordCount} · {t("Times opened by the doctor")}: {current.views.count}
            {current.views.lastViewedAt
              ? ` · ${t("Last opened")} ${formatShareDate(current.views.lastViewedAt, language, true)}`
              : ""}
          </p>
          {active && (
            <button
              className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              disabled={busy}
              onClick={stop}
              type="button"
            >
              {t("Stop sharing")}
            </button>
          )}
        </section>
      )}

      {!data.canShare ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          {t("Records cannot be shared for a cancelled or declined visit")}
        </p>
      ) : data.records.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          {t("There are no visit records from other doctors for this person yet.")}
        </p>
      ) : (
        <section className="hms-surface space-y-4 p-5">
          <fieldset>
            <legend className="font-semibold text-ink">{t("Choose records to share")}</legend>
            <ul className="mt-3 space-y-2">
              {data.records.map((item) => (
                <li key={item.recordId}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm hover:border-primary/40">
                    <input
                      checked={selected.includes(item.recordId)}
                      className="mt-1"
                      onChange={() => toggle(item.recordId)}
                      type="checkbox"
                    />
                    <span>
                      <span className="block font-medium text-ink">
                        {visitDate(item, language)} · {item.doctorName}
                        {item.speciality ? ` (${t(item.speciality)})` : ""}
                      </span>
                      {item.diagnosis && <span className="block text-slate-600">{item.diagnosis}</span>}
                      <span className="block text-xs text-slate-500">
                        {t("Medicines")}: {item.medicationCount} · {t("Lab referrals")}: {item.labTestCount}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">{t("Share for")}</span>
            <select
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2"
              onChange={(event) => setDays(Number(event.target.value))}
              value={days}
            >
              {data.dayChoices.map((choice) => (
                <option key={choice} value={choice}>
                  {choice} {t("days")}
                </option>
              ))}
            </select>
          </label>
          <button
            className="hms-button-primary disabled:opacity-60"
            disabled={busy || selected.length === 0 || selected.length > data.maxRecords}
            onClick={share}
            type="button"
          >
            {active ? t("Update sharing") : t("Share selected records")}
          </button>
          <p className="text-xs text-slate-500">
            {t("Lab reports are shared separately, from My lab tests.")}
          </p>
        </section>
      )}
    </main>
  );
};

export default ShareRecords;
