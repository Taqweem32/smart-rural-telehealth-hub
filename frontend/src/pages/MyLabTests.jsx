import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Link, useNavigate } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import OnlinePaymentDialog from "../components/OnlinePaymentDialog.jsx";
import usePaymentOptions from "../utils/usePaymentOptions.js";
import { paidLabel } from "../utils/paymentLabels.js";

// Phase 6A: the patient's lab bookings, their progress and released reports.

const statusLabels = {
  booked: "Booked",
  "sample-collected": "Sample collected",
  processing: "Processing",
  "report-ready": "Report ready",
  cancelled: "Cancelled",
};
const statusClass = {
  booked: "bg-slate-100 text-slate-700",
  "sample-collected": "bg-sky-50 text-sky-800",
  processing: "bg-amber-50 text-amber-800",
  "report-ready": "bg-emerald-50 text-emerald-700",
  cancelled: "bg-rose-50 text-rose-700",
};

const MyLabTests = () => {
  const { t, tm, language } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [orders, setOrders] = useState(null);
  const [linksEnabled, setLinksEnabled] = useState(false);
  const [busy, setBusy] = useState("");
  const [paying, setPaying] = useState(null);
  const paymentOptions = usePaymentOptions(backendUrl);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/labs/my/orders`, { headers: { token } });
      if (data.success) {
        setOrders(data.orders);
        setLinksEnabled(data.reportLinksEnabled);
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, tm, token]);

  useEffect(() => {
    if (!token) navigate("/login");
    else load();
  }, [load, navigate, token]);

  const post = async (key, path, body) => {
    setBusy(key);
    try {
      const { data } = await axios.post(`${backendUrl}/api/labs/my/orders${path}`, body, { headers: { token } });
      if (data.success) {
        toast.success(tm(data));
        await load();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setBusy("");
    }
  };

  const openReport = async (order) => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { data } = await axios.post(`${backendUrl}/api/labs/my/orders/report-link`, { orderId: order._id }, { headers: { token } });
      if (data.success && tab) {
        tab.location.href = data.url;
        setOrders((current) => current.map((item) => (item._id === order._id ? { ...item, newReport: false } : item)));
      } else {
        tab?.close();
        if (!data.success) toast.error(tm(data));
      }
    } catch (error) {
      tab?.close();
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;

  return (
    <main className="mb-16 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hms-eyebrow">{t("Laboratory tests")}</p>
          <h1 className="hms-section-title mt-1">{t("My lab tests")}</h1>
        </div>
        <Link className="hms-button-primary" to="/lab-tests">{t("Book lab tests")}</Link>
      </div>
      {paying && (
        <OnlinePaymentDialog
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            load();
          }}
          purpose="lab-order"
          targetId={paying._id}
          title="Lab test payment"
        />
      )}
      {orders && orders.length === 0 &&<div className="hms-surface p-6 text-sm text-slate-500">{t("You have not booked any lab tests yet.")}</div>}
      {orders?.map((order) => (
        <article className="hms-surface space-y-3 p-5" key={order._id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-ink">{order.tests.map((test) => test.name).join(", ")}</h2>
              <p className="mt-1 text-sm text-slate-600">
                {order.providerName}
                {order.patientName ? ` · ${t("For")} ${order.patientName}` : ""}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {t(order.collection.method === "home" ? "Home collection" : "At the laboratory")} · {order.collection.date} · {order.collection.window}
                {order.collectionAddress ? ` · ${order.collectionAddress.line1}, ${order.collectionAddress.city}` : ""}
              </p>
              {order.referral && <p className="mt-1 text-xs text-slate-500">{t("Referred by")} {order.referral.doctorName}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-3 py-1 font-medium ${statusClass[order.status]}`}>{t(statusLabels[order.status])}</span>
              {order.newReport && <span className="rounded-full bg-primary px-3 py-1 font-medium text-white">{t("New report")}</span>}
              <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">
                {rupees(order.totalRs)} · {t(paidLabel(order) || "Pay at the laboratory")}
              </span>
            </div>
          </div>
          {order.report && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50/60 p-3 text-sm">
              <span>
                {t("Report released")} {formatTime(order.report.publishedAt)}
                {order.amended ? ` · ${t("Corrected report")}` : ""}
                {order.report.note ? ` · ${order.report.note}` : ""}
              </span>
              {linksEnabled && (
                <button className="hms-button-primary" onClick={() => openReport(order)} type="button">{t("Open report")}</button>
              )}
            </div>
          )}
          {order.report && (
            <p className="text-xs text-slate-500">{t("Please discuss your results with a doctor. The laboratory report is not a diagnosis.")}</p>
          )}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {order.referral && order.status !== "cancelled" && (
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  checked={order.shareWithDoctor}
                  disabled={busy === `${order._id}-share`}
                  onChange={(event) => post(`${order._id}-share`, "/share", { orderId: order._id, shareWithDoctor: event.target.checked })}
                  type="checkbox"
                />
                {t("Share the report with")} {order.referral.doctorName}
              </label>
            )}
            {paymentOptions.available && order.status !== "cancelled" && order.paymentStatus !== "paid" && (
              <button className="hms-button-primary" onClick={() => setPaying(order)} type="button">
                {paymentOptions.provider?.isTest ? t("Pay online (test)") : t("Pay online")}
              </button>
            )}
            {order.status === "booked" && order.paymentMethod?.startsWith("online") && (
              <p className="text-xs text-slate-500">{t("Paid online: to cancel, contact the laboratory, which arranges the refund.")}</p>
            )}
            {order.status === "booked" && !order.paymentMethod?.startsWith("online") && (
              <button
                className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700"
                disabled={busy === `${order._id}-cancel`}
                onClick={() => {
                  if (window.confirm(t("Cancel this lab booking?"))) post(`${order._id}-cancel`, "/cancel", { orderId: order._id });
                }}
                type="button"
              >
                {t("Cancel booking")}
              </button>
            )}
          </div>
          {order.cancellation && (
            <p className="text-xs text-rose-700">
              {t(order.cancellation.by === "lab-staff" ? "Cancelled by the laboratory" : "Cancelled")}
              {order.cancellation.reason ? `: ${order.cancellation.reason}` : ""}
            </p>
          )}
        </article>
      ))}
    </main>
  );
};

export default MyLabTests;
