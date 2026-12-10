import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { AppContext } from "../../context/AppContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Karachi";
  } catch {
    return "Asia/Karachi";
  }
};

const methodLabels = {
  "hub-cash": "Cash at care hub",
  "clinic-cash": "Cash at clinic",
  unrecorded: "Payment method not recorded",
};

// Consultation fees for the signed-in doctor. Read-only; gross fees only.
const DoctorEarnings = () => {
  const { t, tm, language } = useLanguage();
  const { dToken, backendUrl } = useContext(DoctorContext);
  const { currency } = useContext(AppContext);
  const [range, setRange] = useState({ from: "", to: "" });
  const [applied, setApplied] = useState({ from: "", to: "" });
  const [earnings, setEarnings] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ timeZone: browserTimeZone() });
      if (applied.from) params.set("from", applied.from);
      if (applied.to) params.set("to", applied.to);
      const { data } = await axios.get(`${backendUrl}/api/doctor/earnings?${params}`, {
        headers: { dToken },
      });
      if (data.success) setEarnings(data.earnings);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setLoading(false);
    }
  }, [applied, backendUrl, dToken, tm]);

  useEffect(() => {
    if (dToken) load();
  }, [dToken, load]);

  const locale = language === "ur" ? "ur-PK" : "en-PK";
  const money = (value) => `${currency} ${Number(value || 0).toLocaleString(locale)}`;
  const monthName = (key) => {
    const [year, month] = key.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(locale, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  const shownDay = (iso, endExclusive = false) => {
    const date = new Date(iso);
    if (endExclusive) date.setTime(date.getTime() - 1);
    return date.toLocaleDateString(locale, { dateStyle: "medium" });
  };

  const totals = earnings?.totals;
  const tiles = totals
    ? [
        [t("Fees received"), money(totals.received), `${totals.receivedVisits} ${t("paid visits")}`],
        [t("Unpaid completed visits"), money(totals.outstanding), `${totals.outstandingVisits} ${t("visits")}`],
      ]
    : [];

  return (
    <main className="w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Practice")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Earnings")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Consultation fees recorded on your appointments. These are gross fees before any platform charges; payouts are not handled here yet.")}
        </p>
      </header>

      <form
        className="hms-surface flex flex-wrap items-end gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(range);
        }}
      >
        <label className="text-sm" htmlFor="earnings-from">
          <span className="block font-medium text-slate-700">{t("From")}</span>
          <input
            id="earnings-from"
            className="hms-control mt-1"
            type="date"
            value={range.from}
            onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))}
          />
        </label>
        <label className="text-sm" htmlFor="earnings-to">
          <span className="block font-medium text-slate-700">{t("To")}</span>
          <input
            id="earnings-to"
            className="hms-control mt-1"
            type="date"
            value={range.to}
            onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))}
          />
        </label>
        <button className="hms-button-primary" disabled={loading} type="submit">
          {t("Apply filters")}
        </button>
        <button
          className="hms-button-secondary"
          type="button"
          onClick={() => {
            setRange({ from: "", to: "" });
            setApplied({ from: "", to: "" });
          }}
        >
          {t("Last 12 months")}
        </button>
      </form>

      {!earnings ? (
        <p className="text-sm text-slate-500" role="status">
          {loading ? t("Loading...") : t("No earnings to show.")}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-500">
            {shownDay(earnings.from)} – {shownDay(earnings.to, true)}
          </p>
          <section aria-label={t("Earnings summary")} className="grid gap-3 sm:grid-cols-2">
            {tiles.map(([label, value, detail]) => (
              <div className="hms-surface p-5" key={label}>
                <p className="text-sm text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
                <p className="mt-1 text-xs text-slate-500">{detail}</p>
              </div>
            ))}
          </section>
          {totals.demoPaymentsExcluded > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("Demo payments not counted:")} {totals.demoPaymentsExcluded}.{" "}
              {t("No money was charged for them.")}
            </p>
          )}
          {totals.doctorNoShowsExcluded > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("Paid visits you did not join, not counted:")} {totals.doctorNoShowsExcluded}.{" "}
              {t("The patients are owed a refund.")}
            </p>
          )}

          <section className="hms-surface overflow-x-auto">
            <h2 className="border-b border-slate-100 px-5 py-4 font-semibold text-ink">{t("By month")}</h2>
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">{t("Month")}</th>
                  <th className="px-5 py-3">{t("Paid visits")}</th>
                  <th className="px-5 py-3">{t("Fees received")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {earnings.byMonth.length === 0 && (
                  <tr>
                    <td className="px-5 py-5 text-slate-500" colSpan={3}>{t("No payments in this period.")}</td>
                  </tr>
                )}
                {earnings.byMonth.map((row) => (
                  <tr key={row.month}>
                    <td className="px-5 py-3">{monthName(row.month)}</td>
                    <td className="px-5 py-3">{row.visits}</td>
                    <td className="px-5 py-3 font-medium text-ink">{money(row.received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {earnings.byPaymentMethod.length > 0 && (
            <section className="hms-surface p-5">
              <h2 className="font-semibold text-ink">{t("By payment method")}</h2>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {earnings.byPaymentMethod.map((row) => (
                  <li className="flex justify-between py-2" key={row.method}>
                    <span>{t(methodLabels[row.method] || row.method)}</span>
                    <span className="font-medium text-ink">{money(row.received)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
};

export default DoctorEarnings;
