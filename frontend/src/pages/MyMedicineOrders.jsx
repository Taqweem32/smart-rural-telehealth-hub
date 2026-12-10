import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Link, useNavigate } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import OnlinePaymentDialog from "../components/OnlinePaymentDialog.jsx";
import usePaymentOptions from "../utils/usePaymentOptions.js";
import { paidLabel } from "../utils/paymentLabels.js";

// Phase 7B: paid online only after the prescription check (server rule too).
const payableStatuses = ["confirmed", "preparing", "ready-for-pickup", "out-for-delivery"];

// Phase 6B: the patient's medicine orders, with a tracking timeline.

const statusLabels = {
  "pending-verification": "Prescription check",
  confirmed: "Confirmed",
  preparing: "Preparing",
  "ready-for-pickup": "Ready for pickup",
  "out-for-delivery": "Out for delivery",
  completed: "Completed",
  cancelled: "Cancelled",
  rejected: "Prescription not accepted",
};
const statusClass = {
  "pending-verification": "bg-amber-50 text-amber-800",
  confirmed: "bg-sky-50 text-sky-800",
  preparing: "bg-indigo-50 text-indigo-800",
  "ready-for-pickup": "bg-emerald-50 text-emerald-700",
  "out-for-delivery": "bg-emerald-50 text-emerald-700",
  completed: "bg-slate-100 text-slate-700",
  cancelled: "bg-rose-50 text-rose-700",
  rejected: "bg-rose-50 text-rose-700",
};

const MyMedicineOrders = () => {
  const { t, tm, language } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [orders, setOrders] = useState(null);
  const [busy, setBusy] = useState("");
  const [paying, setPaying] = useState(null);
  const paymentOptions = usePaymentOptions(backendUrl);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/pharmacies/my/orders`, { headers: { token } });
      if (data.success) setOrders(data.orders);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, tm, token]);

  useEffect(() => {
    if (!token) navigate("/login");
    else load();
  }, [load, navigate, token]);

  const cancel = async (order) => {
    if (!window.confirm(t("Cancel this medicine order?"))) return;
    setBusy(order._id);
    try {
      const { data } = await axios.post(`${backendUrl}/api/pharmacies/my/orders/cancel`, { orderId: order._id }, { headers: { token } });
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

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;

  return (
    <main className="mb-16 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hms-eyebrow">{t("Pharmacy")}</p>
          <h1 className="hms-section-title mt-1">{t("My medicine orders")}</h1>
        </div>
        <Link className="hms-button-primary" to="/medicines">{t("Order medicines")}</Link>
      </div>
      {paying && (
        <OnlinePaymentDialog
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            load();
          }}
          purpose="pharmacy-order"
          targetId={paying._id}
          title="Medicine order payment"
        />
      )}
      {orders && orders.length === 0 &&<div className="hms-surface p-6 text-sm text-slate-500">{t("You have not ordered any medicines yet.")}</div>}
      {orders?.map((order) => (
        <article className="hms-surface space-y-3 p-5" key={order._id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-ink">{order.providerName}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {formatTime(order.createdAt)}
                {order.patientName ? ` · ${t("For")} ${order.patientName}` : ""}
                {" · "}
                {t(order.fulfilment.method === "delivery" ? "Home delivery" : "Pickup at the pharmacy")}
                {order.fulfilment.address ? ` · ${order.fulfilment.address.line1}, ${order.fulfilment.address.city}` : ""}
              </p>
              {order.prescription && <p className="mt-1 text-xs text-slate-500">{t("Prescription by")} {order.prescription.doctorName}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-3 py-1 font-medium ${statusClass[order.status]}`}>{t(statusLabels[order.status])}</span>
              <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">
                {rupees(order.totalRs)} · {t(paidLabel(order) || (order.fulfilment.method === "delivery" ? "Pay on delivery" : "Pay at the pharmacy"))}
              </span>
            </div>
          </div>
          <ul className="space-y-1 text-sm">
            {order.items.map((item) => (
              <li className="flex justify-between gap-2" key={item.medicineId}>
                <span>{item.name} {item.strength} × {item.quantity}</span>
                <span>{rupees(item.lineTotalRs)}</span>
              </li>
            ))}
            {order.deliveryFeeRs > 0 && (
              <li className="flex justify-between gap-2 text-slate-500"><span>{t("Delivery fee")}</span><span>{rupees(order.deliveryFeeRs)}</span></li>
            )}
          </ul>
          {order.status === "pending-verification" && (
            <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{t("A pharmacist is checking your prescription. The order will be prepared after that.")}</p>
          )}
          {order.status === "rejected" && (
            <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-800">
              {t("The pharmacist did not accept the prescription for this order")}: {order.verification.note}
            </p>
          )}
          {order.cancellation && (
            <p className="text-xs text-rose-700">
              {t(order.cancellation.by === "pharmacy-staff" ? "Cancelled by the pharmacy" : "Cancelled")}
              {order.cancellation.reason ? `: ${order.cancellation.reason}` : ""}
            </p>
          )}
          <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500" aria-label={t("Order progress")}>
            {order.tracking.map((step, index) => (
              <li key={`${step.status}-${index}`}>
                <span className="font-medium text-slate-700">{t(statusLabels[step.status] || step.status)}</span> · {formatTime(step.at)}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            {paymentOptions.available &&
              payableStatuses.includes(order.status) &&
              order.paymentStatus !== "paid" && (
                <button className="hms-button-primary" onClick={() => setPaying(order)} type="button">
                  {paymentOptions.provider?.isTest ? t("Pay online (test)") : t("Pay online")}
                </button>
              )}
            {["pending-verification", "confirmed"].includes(order.status) &&
              (order.paymentMethod?.startsWith("online") ? (
                <p className="text-xs text-slate-500">{t("Paid online: to cancel, contact the pharmacy, which arranges the refund.")}</p>
              ) : (
                <button
                  className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700"
                  disabled={busy === order._id}
                  onClick={() => cancel(order)}
                  type="button"
                >
                  {t("Cancel order")}
                </button>
              ))}
          </div>
        </article>
      ))}
    </main>
  );
};

export default MyMedicineOrders;
