/* eslint react/prop-types: off */
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useLanguage } from "../i18n.jsx";

// Phase 5B: hub utilization for hub staff and admins. Counts and times only;
// no patient names or health details are part of this summary.

const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const defaultRange = () => {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 29);
  return { from: isoDay(from), to: isoDay(to) };
};

const totalLabels = [
  ["booked", "Booked"],
  ["checkedIn", "Checked in"],
  ["withVitals", "Vitals recorded"],
  ["readyForDoctor", "Ready for the doctor"],
  ["completed", "Completed"],
  ["dischargedSeen", "Seen by the doctor"],
  ["dischargedLeftEarly", "Left before the consultation"],
  ["cancelled", "Cancelled"],
  ["patientNoShows", "Patient no-shows"],
  ["doctorNoShows", "Doctor no-shows"],
  ["rescheduled", "Rescheduled"],
  ["paidAtHub", "Paid in cash at the hub"],
];

const HubUsagePanel = ({ url, headers, params = {}, ready = true }) => {
  const { t, tm } = useLanguage();
  const [range, setRange] = useState(defaultRange);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const paramKey = JSON.stringify(params);
  const headerKey = JSON.stringify(headers);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setError("");
    try {
      // The range end is inclusive for people, exclusive for the server.
      const end = new Date(`${range.to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      const { data } = await axios.get(url, {
        headers: JSON.parse(headerKey),
        params: {
          ...JSON.parse(paramKey),
          from: range.from,
          to: isoDay(end),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
      if (data.success) setUsage(data.utilization);
      else setError(tm(data));
    } catch (requestError) {
      console.error(requestError);
      setError(requestError.response ? tm(requestError.response.data) : t("Usage needs a connection"));
    } finally {
      setLoading(false);
    }
  }, [headerKey, paramKey, range.from, range.to, ready, t, tm, url]);

  useEffect(() => {
    load();
  }, [load]);

  const minutes = (value) => (value === null || value === undefined ? "—" : `${value} ${t("min")}`);

  return (
    <section className="hms-surface space-y-4 p-5 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hms-eyebrow">{t("Hub utilization")}</p>
          <h2 className="mt-1 text-xl font-semibold text-ink">{t("How the hub is being used")}</h2>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="space-y-1 font-medium text-slate-600">
            {t("From")}
            <input className="hms-control block" max={range.to} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} type="date" value={range.from} />
          </label>
          <label className="space-y-1 font-medium text-slate-600">
            {t("To")}
            <input className="hms-control block" min={range.from} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} type="date" value={range.to} />
          </label>
          <button className="rounded-full border border-slate-200 bg-white px-4 py-2 font-medium" disabled={loading} onClick={load} type="button">
            {t(loading ? "Loading..." : "Refresh")}
          </button>
        </div>
      </div>
      {error && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
      {usage && (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {totalLabels.map(([key, label]) => (
              <div className="rounded-xl border border-slate-200 p-3" key={key}>
                <dt className="text-xs text-slate-500">{t(label)}</dt>
                <dd className="mt-1 text-2xl font-semibold text-ink">{usage.totals[key] ?? 0}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <p className="rounded-xl bg-slate-50 p-3">
              {t("Median wait from ready to doctor joining")}: <strong>{minutes(usage.medians.readyToDoctorJoinMinutes)}</strong>
            </p>
            <p className="rounded-xl bg-slate-50 p-3">
              {t("Median time from check-in to discharge")}: <strong>{minutes(usage.medians.checkInToDischargeMinutes)}</strong>
            </p>
          </div>
          {usage.byDay.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-2">{t("Day")}</th>
                    <th className="py-2">{t("Booked")}</th>
                    <th className="py-2">{t("Checked in")}</th>
                    <th className="py-2">{t("Completed")}</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.byDay.map((row) => (
                    <tr className="border-t border-slate-100" key={row.day}>
                      <td className="py-2">{row.day}</td>
                      <td className="py-2">{row.booked}</td>
                      <td className="py-2">{row.checkedIn}</td>
                      <td className="py-2">{row.completed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {usage.byDoctor.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-ink">{t("Appointments by doctor")}</h3>
              <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                {usage.byDoctor.map((row) => (
                  <li className="rounded-full bg-primary-light px-3 py-1 text-primary-dark" key={row.docId}>
                    {row.name || t("Doctor")}: {row.booked}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-slate-500">
            {t("Equipment")}: {t("Working")} {usage.resourceStatus.working} · {t("Needs repair")} {usage.resourceStatus["needs-repair"]} · {t("Out of service")} {usage.resourceStatus["out-of-service"]}
            {usage.truncated && ` · ${t("Only the first 5000 appointments are counted. Choose a shorter range.")}`}
          </p>
        </>
      )}
    </section>
  );
};

export default HubUsagePanel;
