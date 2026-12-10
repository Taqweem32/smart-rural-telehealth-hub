import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const timeZone = "Asia/Karachi";
const isoDay = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const daysAgo = (days) => isoDay(new Date(Date.now() - days * 86400000));

const presets = [
  [7, "Last 7 days"],
  [30, "Last 30 days"],
  [90, "Last 90 days"],
  [365, "Last 12 months"],
];

const labStatusLabels = {
  booked: "Booked",
  "sample-collected": "Sample collected",
  processing: "Processing",
  "report-ready": "Report ready",
  cancelled: "Cancelled",
};
const pharmacyStatusLabels = {
  "pending-verification": "Prescription check",
  confirmed: "Confirmed",
  preparing: "Preparing",
  "ready-for-pickup": "Ready for pickup",
  "out-for-delivery": "Out for delivery",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Rejected",
};

const Tile = ({ label, value, hint }) => (
  <div className="hms-surface p-4">
    <p className="text-xs text-slate-500">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
    {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
  </div>
);

Tile.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  hint: PropTypes.string,
};

// Phase 7C. Platform-wide counts and money for a date range. Only totals:
// no patient names or clinical content. Visit fees exclude test payments
// and visits the doctor missed; lab and pharmacy money is split into cash
// recorded by staff and online payments.
const Analytics = () => {
  const { t, tm, language } = useLanguage();
  const { aToken, backendUrl } = useContext(AdminContext);
  const [range, setRange] = useState({ from: daysAgo(29), to: daysAgo(0) });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ ...range, timeZone });
      const { data: response } = await axios.get(`${backendUrl}/api/admin/analytics?${params}`, {
        headers: { aToken },
      });
      if (response.success) setData(response.analytics);
      else toast.error(tm(response));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || error));
    } finally {
      setLoading(false);
    }
  }, [aToken, backendUrl, range, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);

  const number = (value) => Number(value || 0).toLocaleString(language === "ur" ? "ur-PK" : "en-PK");
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;
  const percent = (value) => (value === null || value === undefined ? "–" : `${value}%`);
  const busiestDay = useMemo(() => Math.max(0, ...(data?.byDay || []).map((row) => row.visits)), [data]);
  const maxDayVisits = Math.max(1, busiestDay);

  const downloadCsv = () => {
    if (!data) return;
    const rows = [["day", "visits", "completed", "new_patients"], ...data.byDay.map((row) => [row.day, row.visits, row.completed, row.newPatients])];
    const blob = new Blob([rows.map((row) => row.join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `platform-analytics-${range.from}-to-${range.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const visits = data?.visits;
  const money = data?.money;

  return (
    <main className="w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Reports")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Analytics")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Counts and money across the platform. No patient names or health details are shown. Test payments move no money and are not counted as money.")}
        </p>
      </header>

      <div className="hms-surface flex flex-wrap items-end gap-3 p-4">
        <label className="text-xs text-slate-500">
          {t("From")}
          <input
            className="hms-control mt-1 block"
            max={range.to}
            onChange={(event) => event.target.value && setRange((current) => ({ ...current, from: event.target.value }))}
            type="date"
            value={range.from}
          />
        </label>
        <label className="text-xs text-slate-500">
          {t("To")}
          <input
            className="hms-control mt-1 block"
            min={range.from}
            onChange={(event) => event.target.value && setRange((current) => ({ ...current, to: event.target.value }))}
            type="date"
            value={range.to}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {presets.map(([days, label]) => (
            <button
              className="hms-button-secondary text-xs"
              key={days}
              onClick={() => setRange({ from: daysAgo(days - 1), to: daysAgo(0) })}
              type="button"
            >
              {t(label)}
            </button>
          ))}
        </div>
        <button className="hms-button-secondary ms-auto text-xs disabled:opacity-50" disabled={!data} onClick={downloadCsv} type="button">
          {t("Download daily CSV")}
        </button>
      </div>

      {loading && !data && <p className="text-sm text-slate-500">{t("Loading...")}</p>}
      {data?.truncated && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("This range has more records than one report can load. Figures are incomplete; choose a shorter range.")}
        </p>
      )}

      {data && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={t("Visits booked")} value={number(visits.total)} hint={`${t("Completed")}: ${percent(data.rates.completedPercent)}`} />
            <Tile label={t("Cancelled")} value={number(visits.cancelled)} hint={percent(data.rates.cancelledPercent)} />
            <Tile
              label={t("No-shows")}
              value={number(visits.patientNoShows + visits.doctorNoShows)}
              hint={`${t("Patient")}: ${number(visits.patientNoShows)} · ${t("Doctor")}: ${number(visits.doctorNoShows)}`}
            />
            <Tile label={t("New patients")} value={number(data.patients.newRegistrations)} hint={`${t("All patients")}: ${number(data.platform.patients)}`} />
            <Tile label={t("Money received")} value={rupees(money.totalRs)} hint={t("Visit fees, lab tests and medicines")} />
            <Tile label={t("Visit fees")} value={rupees(money.visitFees.receivedRs)} hint={`${t("At hubs")}: ${rupees(money.visitFees.atHubRs)} · ${t("Online")}: ${rupees(money.visitFees.onlineRs)}`} />
            <Tile label={t("Test payments")} value={number(money.testPayments)} hint={t("Not counted as money")} />
            <Tile label={t("Refunds due")} value={number(money.refundsDue)} hint={t("All dates")} />
          </section>

          <section className="hms-surface p-4">
            <h2 className="text-sm font-semibold text-ink">{t("Visits per day")}</h2>
            <div className="mt-4 flex h-40 items-end gap-px overflow-x-auto" role="img" aria-label={t("Visits per day")}>
              {data.byDay.map((row) => (
                <div
                  className="flex min-w-[6px] flex-1 flex-col justify-end"
                  key={row.day}
                  title={`${row.day}: ${row.visits} ${t("visits")}, ${row.completed} ${t("completed")}, ${row.newPatients} ${t("new patients")}`}
                >
                  <div className="rounded-t bg-primary/80" style={{ height: `${(row.visits / maxDayVisits) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-slate-500">
              <span>{data.byDay[0]?.day}</span>
              <span>{t("Most in one day")}: {number(busiestDay)}</span>
              <span>{data.byDay[data.byDay.length - 1]?.day}</span>
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-2">
            <div className="hms-surface p-4">
              <h2 className="text-sm font-semibold text-ink">{t("Visit breakdown")}</h2>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {[
                  ["Waiting for doctor approval", visits.pending],
                  ["Approved", visits.approved],
                  ["Declined", visits.rejected],
                  ["Booked online", visits.online],
                  ["Booked at a hub", visits.hub],
                  ["Video", visits.video],
                  ["Audio", visits.audio],
                  ["In clinic", visits.clinic],
                  ["Instant visits", visits.instant],
                  ["Follow-ups", visits.followUps],
                  ["Rescheduled", visits.rescheduled],
                ].map(([label, value]) => (
                  <div className="flex justify-between border-b border-slate-100 py-1" key={label}>
                    <dt className="text-slate-500">{t(label)}</dt>
                    <dd className="font-medium text-ink">{number(value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="hms-surface p-4">
              <h2 className="text-sm font-semibold text-ink">{t("Money")}</h2>
              <dl className="mt-3 grid gap-y-2 text-sm">
                {[
                  ["Visit fees", money.visitFees.receivedRs],
                  ["Lab tests, cash", money.labPaidRs],
                  ["Lab tests, online", money.labPaidOnlineRs],
                  ["Medicines, cash", money.pharmacyPaidRs],
                  ["Medicines, online", money.pharmacyPaidOnlineRs],
                ].map(([label, value]) => (
                  <div className="flex justify-between border-b border-slate-100 py-1" key={label}>
                    <dt className="text-slate-500">{t(label)}</dt>
                    <dd className="font-medium text-ink">{rupees(value)}</dd>
                  </div>
                ))}
                <div className="flex justify-between py-1">
                  <dt className="text-slate-500">{t("Online payment attempts")}</dt>
                  <dd className="font-medium text-ink">
                    {number(data.onlinePayments.attempts)} ({t("Paid")} {number(data.onlinePayments.paid)} · {t("Failed")} {number(data.onlinePayments.failed)})
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-2">
            <div className="hms-surface overflow-x-auto">
              <h2 className="px-4 pt-4 text-sm font-semibold text-ink">{t("Busiest doctors")}</h2>
              <table className="mt-2 w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2 text-start font-medium">{t("Doctor")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Visits")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Completed")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Cancelled")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topDoctors.length === 0 && (
                    <tr>
                      <td className="px-4 py-4 text-center text-slate-500" colSpan={4}>{t("No visits in this range.")}</td>
                    </tr>
                  )}
                  {data.topDoctors.map((row) => (
                    <tr className="border-t border-slate-100" key={row.docId}>
                      <td className="px-4 py-2">
                        <p className="text-ink">{row.name}</p>
                        <p className="text-xs text-slate-500">{t(row.speciality)}</p>
                      </td>
                      <td className="px-4 py-2 text-end">{number(row.visits)}</td>
                      <td className="px-4 py-2 text-end">{number(row.completed)}</td>
                      <td className="px-4 py-2 text-end">{number(row.cancelled)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="hms-surface overflow-x-auto">
              <h2 className="px-4 pt-4 text-sm font-semibold text-ink">{t("Visits by speciality")}</h2>
              <table className="mt-2 w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2 text-start font-medium">{t("Speciality")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Visits")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("Completed")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySpeciality.length === 0 && (
                    <tr>
                      <td className="px-4 py-4 text-center text-slate-500" colSpan={3}>{t("No visits in this range.")}</td>
                    </tr>
                  )}
                  {data.bySpeciality.map((row) => (
                    <tr className="border-t border-slate-100" key={row.speciality}>
                      <td className="px-4 py-2 text-ink">{t(row.speciality)}</td>
                      <td className="px-4 py-2 text-end">{number(row.visits)}</td>
                      <td className="px-4 py-2 text-end">{number(row.completed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-2">
            {[
              ["Lab orders", data.lab, labStatusLabels],
              ["Medicine orders", data.pharmacy, pharmacyStatusLabels],
            ].map(([title, orders, labels]) => (
              <div className="hms-surface p-4" key={title}>
                <h2 className="text-sm font-semibold text-ink">
                  {t(title)}: {number(orders.orders)}
                  <span className="ms-2 text-xs font-normal text-slate-500">{t("Still open")}: {number(orders.open)}</span>
                </h2>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  {Object.entries(labels).map(([status, label]) => (
                    <div className="flex justify-between border-b border-slate-100 py-1" key={status}>
                      <dt className="text-slate-500">{t(label)}</dt>
                      <dd className="font-medium text-ink">{number(orders.byStatus[status])}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </section>

          <p className="text-xs text-slate-500">
            {t("Doctors")}: {number(data.platform.doctors)} · {t("Waiting for review")}: {number(data.platform.doctorsAwaitingReview)} ·{" "}
            {t("Visits are counted by their scheduled day; patients, orders and payments by the day they were created (Pakistan time).")}
          </p>
        </>
      )}
    </main>
  );
};

export default Analytics;
