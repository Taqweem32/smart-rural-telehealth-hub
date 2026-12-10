import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const purposeLabels = {
  appointment: "Doctor visit",
  "lab-order": "Lab tests",
  "pharmacy-order": "Medicines",
};
const statusLabels = { pending: "Started", paid: "Paid", failed: "Failed", cancelled: "Cancelled" };
const refundLabels = { none: "", due: "Refund due", refunded: "Refunded" };
const refundReasons = {
  "not-payable": "Paid after the item was already paid or cancelled",
  "cancelled-by-lab": "Cancelled by the laboratory after payment",
  "cancelled-by-pharmacy": "Cancelled by the pharmacy after payment",
};

// Phase 7B. Online payment ledger. Refunds are made outside the platform
// (no gateway is integrated); an administrator records them here.
const Payments = () => {
  const { t, tm, language } = useLanguage();
  const { aToken, backendUrl, can } = useContext(AdminContext);
  const [filters, setFilters] = useState({ status: "all", purpose: "all", refund: "all" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [refunding, setRefunding] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ ...filters, page: String(page) });
      const { data: response } = await axios.get(`${backendUrl}/api/admin/payments?${params}`, {
        headers: { aToken },
      });
      if (response.success) setData(response);
      else toast.error(tm(response));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || error));
    }
  }, [aToken, backendUrl, filters, page, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);

  const recordRefund = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data: response } = await axios.post(
        `${backendUrl}/api/admin/payments/refund`,
        { paymentId: refunding._id, note },
        { headers: { aToken } }
      );
      if (response.success) {
        toast.success(tm(response));
        setRefunding(null);
        setNote("");
        load();
      } else toast.error(tm(response));
    } catch (error) {
      toast.error(tm(error.response?.data || error));
    } finally {
      setBusy(false);
    }
  };

  const formatTime = (value) =>
    value
      ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" })
      : "";
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;
  const setFilter = (key) => (event) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: event.target.value }));
  };

  return (
    <main className="w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Finance")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Payments")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Online payments for visits, lab tests and medicines. Cash payments are recorded on the lab and pharmacy desks. Refunds are made outside the platform and recorded here.")}
        </p>
      </header>
      {data?.refundsDue > 0 && (
        <button
          className="w-full rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-start text-sm text-amber-900"
          onClick={() => {
            setPage(1);
            setFilters({ status: "all", purpose: "all", refund: "due" });
          }}
          type="button"
        >
          {t("Refunds due")}: {data.refundsDue}
        </button>
      )}
      <div className="hms-surface grid gap-3 p-4 sm:grid-cols-3">
        <select aria-label={t("Status")} className="hms-control" onChange={setFilter("status")} value={filters.status}>
          <option value="all">{t("All statuses")}</option>
          {Object.entries(statusLabels).map(([value, label]) => (
            <option key={value} value={value}>{t(label)}</option>
          ))}
        </select>
        <select aria-label={t("For")} className="hms-control" onChange={setFilter("purpose")} value={filters.purpose}>
          <option value="all">{t("Visits, lab tests and medicines")}</option>
          {Object.entries(purposeLabels).map(([value, label]) => (
            <option key={value} value={value}>{t(label)}</option>
          ))}
        </select>
        <select aria-label={t("Refund")} className="hms-control" onChange={setFilter("refund")} value={filters.refund}>
          <option value="all">{t("Any refund state")}</option>
          <option value="due">{t("Refund due")}</option>
          <option value="refunded">{t("Refunded")}</option>
          <option value="none">{t("No refund")}</option>
        </select>
      </div>
      {refunding && (
        <form className="hms-surface space-y-3 p-4" onSubmit={recordRefund}>
          <p className="text-sm text-ink">
            {t("Record a refund of")} <strong>{rupees(refunding.amountRs)}</strong> · {refunding.payeeName}
          </p>
          <p className="text-xs text-slate-500">
            {t("This only records a refund your team already made (for example by bank transfer). It does not send money.")}
          </p>
          <textarea
            className="hms-control min-h-20 w-full"
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("How and when the refund was made")}
            required
            value={note}
          />
          <div className="flex gap-2">
            <button className="hms-button-primary disabled:opacity-50" disabled={busy || note.trim().length < 3} type="submit">
              {t("Record refund")}
            </button>
            <button className="hms-button-secondary" onClick={() => setRefunding(null)} type="button">
              {t("Cancel")}
            </button>
          </div>
        </form>
      )}
      <div className="hms-surface overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-start text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t("Date")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("For")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("Amount")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("Status")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("Refund")}</th>
            </tr>
          </thead>
          <tbody>
            {data?.payments.length === 0 && (
              <tr>
                <td className="px-4 py-6 text-center text-slate-500" colSpan={5}>{t("No payments found.")}</td>
              </tr>
            )}
            {data?.payments.map((payment) => (
              <tr className="border-t border-slate-100 align-top" key={payment._id}>
                <td className="px-4 py-3 text-slate-600">{formatTime(payment.createdAt)}</td>
                <td className="px-4 py-3">
                  <p className="text-ink">{t(purposeLabels[payment.purpose])}</p>
                  <p className="text-xs text-slate-500">{payment.payeeName}</p>
                </td>
                <td className="px-4 py-3">
                  {rupees(payment.amountRs)}
                  {payment.isTest && (
                    <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">{t("Test, no money")}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <p>{t(statusLabels[payment.status])}</p>
                  {payment.paidAt && <p className="text-xs text-slate-500">{formatTime(payment.paidAt)}</p>}
                  {payment.failureReason && <p className="text-xs text-slate-500">{payment.failureReason}</p>}
                </td>
                <td className="px-4 py-3">
                  {payment.refund.status !== "none" && (
                    <p className={payment.refund.status === "due" ? "font-medium text-amber-800" : "text-emerald-700"}>
                      {t(refundLabels[payment.refund.status])}
                    </p>
                  )}
                  {payment.refund.reason && (
                    <p className="text-xs text-slate-500">{t(refundReasons[payment.refund.reason] || payment.refund.reason)}</p>
                  )}
                  {payment.refund.status === "refunded" && (
                    <p className="text-xs text-slate-500">
                      {payment.refund.recordedBy} · {formatTime(payment.refund.recordedAt)} · {payment.refund.note}
                    </p>
                  )}
                  {payment.refund.status === "due" && can("payments:refund") && (
                    <button
                      className="mt-1 text-xs font-semibold text-primary hover:underline"
                      onClick={() => {
                        setRefunding(payment);
                        setNote("");
                      }}
                      type="button"
                    >
                      {t("Record refund")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && data.pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <button className="hms-button-secondary disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)} type="button">
            {t("Previous")}
          </button>
          <span>{page} / {data.pages}</span>
          <button className="hms-button-secondary disabled:opacity-50" disabled={page >= data.pages} onClick={() => setPage(page + 1)} type="button">
            {t("Next")}
          </button>
        </div>
      )}
    </main>
  );
};

export default Payments;
