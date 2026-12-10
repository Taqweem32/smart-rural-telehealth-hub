import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { PharmacyStaffContext } from "../context/PharmacyStaffContext.jsx";
import { useLanguage } from "../i18n.jsx";
import {
  fulfilmentLabels,
  medicineForms,
  pharmacyOrderStatusLabels,
  pharmacyRoles,
  pharmacyStatusClass,
} from "../pharmacy/labels.js";

// Phase 6B: pharmacy portal. Managers keep medicines, prices, stock and
// settings; only pharmacists check prescriptions; everyone prepares orders.

const emptyMedicine = {
  medicineId: "",
  name: "",
  genericName: "",
  strength: "",
  form: "tablet",
  category: "",
  priceRs: "",
  prescriptionRequired: true,
  lowStockThreshold: 10,
};

const statusFilters = [
  ["open", "Open orders"],
  ["pending-verification", "Prescription check"],
  ["confirmed", "Confirmed"],
  ["preparing", "Preparing"],
  ["ready-for-pickup", "Ready for pickup"],
  ["out-for-delivery", "Out for delivery"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
  ["rejected", "Prescription not accepted"],
  ["all", "All"],
];

const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const PharmacyDesk = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, phToken } = useContext(PharmacyStaffContext);
  const headers = useMemo(() => ({ phtoken: phToken }), [phToken]);
  const [profile, setProfile] = useState(null);
  const [view, setView] = useState("orders");
  const [filter, setFilter] = useState("open");
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState({ list: [], pages: 1, total: 0 });
  const [busy, setBusy] = useState("");
  // { orderId, kind: "cancel" | "reject", text }
  const [draft, setDraft] = useState(null);
  const [medicines, setMedicines] = useState([]);
  const [medicineForm, setMedicineForm] = useState(emptyMedicine);
  const [stockChanges, setStockChanges] = useState({});
  const [settings, setSettings] = useState({ delivery: false, deliveryFeeRs: 0 });
  const [analytics, setAnalytics] = useState(null);
  const [range, setRange] = useState(() => {
    const from = new Date();
    from.setDate(from.getDate() - 29);
    return { from: isoDay(from), to: isoDay(new Date()) };
  });

  const role = profile?.staff?.pharmacyRole;
  const isManager = role === "manager";
  const isPharmacist = role === "pharmacist";

  const showError = useCallback(
    (error) => {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    },
    [tm]
  );

  const loadProfile = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/pharmacy-staff/me`, { headers });
      if (data.success) {
        setProfile(data);
        setSettings(data.pharmacy.pharmacySettings);
      }
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, showError]);

  const loadOrders = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/pharmacy-staff/orders`, { headers, params: { status: filter, page } });
      if (data.success) setOrders({ list: data.orders, pages: data.pages, total: data.total });
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, filter, headers, page, showError]);

  const loadMedicines = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/pharmacy-staff/medicines`, { headers });
      if (data.success) setMedicines(data.medicines);
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, showError]);

  const loadAnalytics = useCallback(async () => {
    try {
      const end = new Date(`${range.to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      const { data } = await axios.get(`${backendUrl}/api/pharmacy-staff/analytics`, {
        headers,
        params: { from: range.from, to: isoDay(end), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      });
      if (data.success) setAnalytics(data.analytics);
      else toast.error(tm(data));
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, range.from, range.to, showError, tm]);

  useEffect(() => {
    if (phToken) loadProfile();
  }, [phToken, loadProfile]);

  useEffect(() => {
    if (phToken && view === "orders") loadOrders();
    if (phToken && view === "medicines") loadMedicines();
    if (phToken && view === "dashboard") loadAnalytics();
  }, [phToken, view, loadOrders, loadMedicines, loadAnalytics]);

  const post = async (key, path, body, after) => {
    setBusy(key);
    try {
      const { data } = await axios.post(`${backendUrl}/api/pharmacy-staff${path}`, body, { headers });
      if (data.success) {
        toast.success(tm(data));
        await after?.(data);
      } else toast.error(tm(data));
    } catch (error) {
      showError(error);
    } finally {
      setBusy("");
    }
  };

  const changeStatus = (order, status, reason = "") =>
    post(`${order._id}-${status}`, "/orders/status", { orderId: order._id, status, reason }, async () => {
      setDraft(null);
      await loadOrders();
    });

  const verify = (order, decision, note = "") =>
    post(`${order._id}-verify`, "/orders/verify", { orderId: order._id, decision, note }, async () => {
      setDraft(null);
      await Promise.all([loadOrders(), loadProfile()]);
    });

  const saveMedicine = (event) => {
    event.preventDefault();
    const body = {
      ...medicineForm,
      priceRs: Number(medicineForm.priceRs),
      lowStockThreshold: Number(medicineForm.lowStockThreshold),
    };
    if (!body.medicineId) delete body.medicineId;
    post("medicine", "/medicines", body, async () => {
      setMedicineForm(emptyMedicine);
      await loadMedicines();
    });
  };

  const adjustStock = (medicine) => {
    const change = Number(stockChanges[medicine._id]);
    if (!Number.isInteger(change) || change === 0) {
      toast.error(t("Enter a stock change from -100000 to 100000"));
      return;
    }
    post(`stock-${medicine._id}`, "/medicines/stock", { medicineId: medicine._id, change }, async () => {
      setStockChanges((current) => ({ ...current, [medicine._id]: "" }));
      await Promise.all([loadMedicines(), loadProfile()]);
    });
  };

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;

  const tabs = [
    ["orders", "Orders"],
    ["medicines", "Medicines and stock"],
    ["dashboard", "Dashboard"],
    ...(isManager ? [["settings", "Settings"]] : []),
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-5 sm:p-8">
      <header className="hms-surface p-5">
        <p className="hms-eyebrow">{t("Pharmacy")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{profile?.pharmacy?.name || t("Pharmacy portal")}</h1>
        {profile && (
          <p className="mt-1 text-sm text-slate-500">
            {profile.staff.name} · {t(pharmacyRoles.find(([value]) => value === role)?.[1] || "Pharmacy assistant")}
            {profile.pharmacy.openingHours ? ` · ${profile.pharmacy.openingHours}` : ""}
          </p>
        )}
        {profile?.lowStockCount > 0 && (
          <button
            className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-left text-sm font-medium text-amber-900"
            onClick={() => setView("medicines")}
            type="button"
          >
            {t("Low stock")}: {profile.lowStockCount} {t("medicines at or below their low-stock level")}
          </button>
        )}
      </header>

      <nav aria-label={t("Pharmacy sections")} className="flex flex-wrap gap-2">
        {tabs.map(([value, label]) => (
          <button
            aria-pressed={view === value}
            className={`rounded-full px-4 py-2 text-sm font-medium ${view === value ? "bg-primary text-white" : "border border-slate-200 bg-white text-slate-700"}`}
            key={value}
            onClick={() => setView(value)}
            type="button"
          >
            {t(label)}
          </button>
        ))}
      </nav>

      {view === "orders" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="space-y-1 text-sm font-medium text-slate-600">
              {t("Show")}
              <select className="hms-control block" onChange={(event) => { setFilter(event.target.value); setPage(1); }} value={filter}>
                {statusFilters.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
              </select>
            </label>
            <button className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium" onClick={loadOrders} type="button">
              {t("Refresh")}
            </button>
          </div>
          {orders.list.length === 0 && <div className="hms-surface p-6 text-sm text-slate-500">{t("No orders here")}</div>}
          {orders.list.map((order) => {
            const delivery = order.fulfilment.method === "delivery";
            return (
              <article className="hms-surface space-y-3 p-5" key={order._id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-ink">
                      {order.patientName || t("Patient")}
                      {order.patientKind === "dependent" && (
                        <span className="ms-2 text-xs font-normal text-slate-500">
                          ({t("family member of")} {order.accountName})
                        </span>
                      )}
                    </h3>
                    {order.patientPhone && <p className="text-xs text-slate-500">{order.patientPhone}</p>}
                    <p className="mt-1 text-xs text-slate-500">
                      {t(fulfilmentLabels[order.fulfilment.method] || "")} · {formatTime(order.createdAt)}
                      {order.fulfilment.address && ` · ${order.fulfilment.address.line1}, ${order.fulfilment.address.city} · ${order.fulfilment.address.phone}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full px-3 py-1 font-medium ${pharmacyStatusClass[order.status]}`}>{t(pharmacyOrderStatusLabels[order.status])}</span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">
                      {rupees(order.totalRs)} · {t(order.payment.status !== "paid" ? "Unpaid" : order.payment.method === "online-test" ? "Paid (test payment)" : order.payment.method === "online" ? "Paid online" : "Paid")}
                    </span>
                  </div>
                </div>

                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr>
                      <th className="py-1 font-medium">{t("Medicine")}</th>
                      <th className="py-1 font-medium">{t("Quantity")}</th>
                      <th className="py-1 text-right font-medium">{t("Amount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item) => (
                      <tr className="border-t border-slate-100" key={item.medicineId}>
                        <td className="py-1">
                          {item.name} {item.strength}
                          {item.prescriptionRequired && (
                            <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{t("Prescription only")}</span>
                          )}
                        </td>
                        <td className="py-1">{item.quantity}</td>
                        <td className="py-1 text-right">{rupees(item.lineTotalRs)}</td>
                      </tr>
                    ))}
                    {order.deliveryFeeRs > 0 && (
                      <tr className="border-t border-slate-100">
                        <td className="py-1" colSpan={2}>{t("Delivery fee")}</td>
                        <td className="py-1 text-right">{rupees(order.deliveryFeeRs)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {order.prescription && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                    <p className="font-medium text-ink">
                      {t("Prescription by")} {order.prescription.doctorName} · {formatTime(order.prescription.issuedAt)}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                      {order.prescription.medicines.map((medicine, index) => (
                        <li key={`${medicine.name}-${index}`}>
                          {medicine.name} {medicine.strength} · {medicine.dosage} · {medicine.frequency} · {medicine.duration}
                        </li>
                      ))}
                    </ul>
                    {order.prescription.otherOrders > 0 && (
                      <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-medium text-amber-900">
                        {t("This prescription is also used in other orders")}: {order.prescription.otherOrders}
                      </p>
                    )}
                  </div>
                )}
                {order.verification.status === "approved" && (
                  <p className="text-xs text-emerald-700">
                    {t("Prescription approved by")} {order.verification.by} · {formatTime(order.verification.at)}
                  </p>
                )}
                {order.verification.status === "rejected" && (
                  <p className="text-xs text-rose-700">
                    {t("Prescription not accepted")}: {order.verification.note} ({order.verification.by})
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {order.status === "pending-verification" && isPharmacist && (
                    <>
                      <button
                        className="hms-button-primary"
                        disabled={busy === `${order._id}-verify`}
                        onClick={() => {
                          if (window.confirm(t("Have you checked that the prescription covers every prescription-only medicine in this order?"))) verify(order, "approve");
                        }}
                        type="button"
                      >
                        {t("Approve prescription")}
                      </button>
                      {draft?.orderId !== order._id && (
                        <button className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700" onClick={() => setDraft({ orderId: order._id, kind: "reject", text: "" })} type="button">
                          {t("Do not accept")}
                        </button>
                      )}
                    </>
                  )}
                  {order.status === "pending-verification" && !isPharmacist && (
                    <p className="text-xs text-amber-800">{t("Waiting for a pharmacist to check the prescription")}</p>
                  )}
                  {order.status === "confirmed" && (
                    <button className="hms-button-primary" disabled={busy === `${order._id}-preparing`} onClick={() => changeStatus(order, "preparing")} type="button">
                      {t("Start preparing")}
                    </button>
                  )}
                  {order.status === "preparing" && (
                    <button
                      className="hms-button-primary"
                      disabled={busy === `${order._id}-${delivery ? "out-for-delivery" : "ready-for-pickup"}`}
                      onClick={() => changeStatus(order, delivery ? "out-for-delivery" : "ready-for-pickup")}
                      type="button"
                    >
                      {t(delivery ? "Send for delivery" : "Ready for pickup")}
                    </button>
                  )}
                  {["ready-for-pickup", "out-for-delivery"].includes(order.status) && (
                    <button className="hms-button-primary" disabled={busy === `${order._id}-completed`} onClick={() => changeStatus(order, "completed")} type="button">
                      {t(delivery ? "Delivered" : "Collected by the patient")}
                    </button>
                  )}
                  {["preparing", "ready-for-pickup", "out-for-delivery", "completed"].includes(order.status) && order.payment.status !== "paid" && (
                    <button
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium"
                      disabled={busy === `${order._id}-pay`}
                      onClick={() => post(`${order._id}-pay`, "/orders/payment", { orderId: order._id }, loadOrders)}
                      type="button"
                    >
                      {t("Record cash received")}
                    </button>
                  )}
                  {["pending-verification", "confirmed", "preparing"].includes(order.status) && draft?.orderId !== order._id && (
                    <button className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700" onClick={() => setDraft({ orderId: order._id, kind: "cancel", text: "" })} type="button">
                      {t("Cancel order")}
                    </button>
                  )}
                </div>

                {draft?.orderId === order._id && (
                  <div className="flex flex-wrap items-end gap-2 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                    <label className="min-w-[220px] flex-1 space-y-1 text-sm font-medium text-slate-600">
                      {t(draft.kind === "reject" ? "Why the prescription is not accepted (shown to the patient)" : "Reason for cancelling (shown to the patient)")}
                      <input className="hms-control w-full" maxLength={300} onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))} value={draft.text} />
                    </label>
                    <button
                      className="rounded-xl border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50"
                      disabled={!draft.text.trim()}
                      onClick={() => (draft.kind === "reject" ? verify(order, "reject", draft.text) : changeStatus(order, "cancelled", draft.text))}
                      type="button"
                    >
                      {t(draft.kind === "reject" ? "Do not accept" : "Cancel order")}
                    </button>
                    <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm" onClick={() => setDraft(null)} type="button">
                      {t("Keep order")}
                    </button>
                  </div>
                )}

                {order.statusHistory.length > 1 && (
                  <details className="text-xs text-slate-500">
                    <summary className="cursor-pointer">{t("History")}</summary>
                    <ul className="mt-1 space-y-0.5">
                      {order.statusHistory.map((entry, index) => (
                        <li key={`${entry.status}-${index}`}>
                          {formatTime(entry.at)} · {t(pharmacyOrderStatusLabels[entry.status] || entry.status)}
                          {entry.by ? ` · ${entry.by}` : ""}
                          {entry.note ? ` · ${entry.note}` : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {order.cancellation?.reason && <p className="text-xs text-rose-700">{t("Cancelled")}: {order.cancellation.reason}</p>}
              </article>
            );
          })}
          {orders.pages > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <button className="rounded-full border border-slate-200 px-3 py-1" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} type="button">{t("Previous")}</button>
              <span>{page} / {orders.pages}</span>
              <button className="rounded-full border border-slate-200 px-3 py-1" disabled={page >= orders.pages} onClick={() => setPage((value) => value + 1)} type="button">{t("Next")}</button>
            </div>
          )}
        </section>
      )}

      {view === "medicines" && (
        <section className="hms-surface space-y-4 p-5 sm:p-7">
          <h2 className="text-xl font-semibold text-ink">{t("Medicines and stock")}</h2>
          {isManager ? (
            <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={saveMedicine}>
              <label className="space-y-1 text-sm font-medium text-slate-600 lg:col-span-2">
                {t("Medicine name")}
                <input className="hms-control w-full" maxLength={160} onChange={(event) => setMedicineForm((current) => ({ ...current, name: event.target.value }))} required value={medicineForm.name} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Generic name (optional)")}
                <input className="hms-control w-full" maxLength={160} onChange={(event) => setMedicineForm((current) => ({ ...current, genericName: event.target.value }))} value={medicineForm.genericName} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Strength (optional)")}
                <input className="hms-control w-full" maxLength={80} onChange={(event) => setMedicineForm((current) => ({ ...current, strength: event.target.value }))} value={medicineForm.strength} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Form")}
                <select className="hms-control w-full" onChange={(event) => setMedicineForm((current) => ({ ...current, form: event.target.value }))} value={medicineForm.form}>
                  {medicineForms.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Category (optional)")}
                <input className="hms-control w-full" maxLength={80} onChange={(event) => setMedicineForm((current) => ({ ...current, category: event.target.value }))} value={medicineForm.category} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Price (Rs)")}
                <input className="hms-control w-full" max={1000000} min={0} onChange={(event) => setMedicineForm((current) => ({ ...current, priceRs: event.target.value }))} required type="number" value={medicineForm.priceRs} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Low-stock level")}
                <input className="hms-control w-full" max={100000} min={0} onChange={(event) => setMedicineForm((current) => ({ ...current, lowStockThreshold: event.target.value }))} required type="number" value={medicineForm.lowStockThreshold} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2">
                <input checked={medicineForm.prescriptionRequired} onChange={(event) => setMedicineForm((current) => ({ ...current, prescriptionRequired: event.target.checked }))} type="checkbox" />
                {t("Prescription only (sold only against a doctor's prescription)")}
              </label>
              <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                <button className="hms-button-primary" disabled={busy === "medicine"} type="submit">{t(medicineForm.medicineId ? "Save changes" : "Add medicine")}</button>
                {medicineForm.medicineId && <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm" onClick={() => setMedicineForm(emptyMedicine)} type="button">{t("Cancel")}</button>}
              </div>
              <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">
                {t("New medicines start with no stock. Add received stock below.")}
              </p>
            </form>
          ) : (
            <p className="text-sm text-slate-500">{t("Only the pharmacy manager can change medicines, prices and stock.")}</p>
          )}
          {medicines.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No medicines listed yet")}</p>
          ) : (
            <ul className="space-y-2">
              {medicines.map((medicine) => (
                <li className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm ${medicine.lowStock && medicine.active ? "border-amber-300 bg-amber-50/40" : "border-slate-200"} ${medicine.active ? "" : "opacity-60"}`} key={medicine._id}>
                  <div className="min-w-0">
                    <p className="font-medium text-ink">
                      {medicine.name} {medicine.strength}
                      {medicine.prescriptionRequired && (
                        <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{t("Prescription only")}</span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {medicine.genericName ? `${medicine.genericName} · ` : ""}
                      {t(medicineForms.find(([value]) => value === medicine.form)?.[1] || "Other")} · {rupees(medicine.priceRs)} · {t("In stock")}: {medicine.stockQty}
                      {medicine.lowStock ? ` · ${t("Low stock")}` : ""}
                      {!medicine.active ? ` · ${t("Not offered")}` : ""}
                    </p>
                  </div>
                  {isManager && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label={t("Stock received (+) or removed (-)")}
                        className="hms-control w-28"
                        onChange={(event) => setStockChanges((current) => ({ ...current, [medicine._id]: event.target.value }))}
                        placeholder="+50 / -5"
                        type="number"
                        value={stockChanges[medicine._id] ?? ""}
                      />
                      <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" disabled={busy === `stock-${medicine._id}`} onClick={() => adjustStock(medicine)} type="button">
                        {t("Update stock")}
                      </button>
                      <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => setMedicineForm({ ...emptyMedicine, ...medicine, medicineId: medicine._id })} type="button">{t("Edit")}</button>
                      <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => post(`medicine-${medicine._id}`, "/medicines/active", { medicineId: medicine._id, active: !medicine.active }, loadMedicines)} type="button">
                        {t(medicine.active ? "Stop offering" : "Offer again")}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {view === "dashboard" && (
        <section className="hms-surface space-y-4 p-5 sm:p-7">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-xl font-semibold text-ink">{t("Pharmacy dashboard")}</h2>
            <div className="flex flex-wrap items-end gap-2 text-sm">
              <label className="space-y-1 font-medium text-slate-600">
                {t("From")}
                <input className="hms-control block" max={range.to} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} type="date" value={range.from} />
              </label>
              <label className="space-y-1 font-medium text-slate-600">
                {t("To")}
                <input className="hms-control block" min={range.from} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} type="date" value={range.to} />
              </label>
            </div>
          </div>
          {analytics && (
            <>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ["orders", "Orders"],
                  ["pendingVerification", "Prescription check"],
                  ["confirmed", "Confirmed"],
                  ["preparing", "Preparing"],
                  ["completed", "Completed"],
                  ["cancelled", "Cancelled"],
                  ["rejected", "Prescription not accepted"],
                  ["delivery", "Home delivery"],
                  ["withPrescription", "With a prescription"],
                  ["paid", "Paid"],
                ].map(([key, label]) => (
                  <div className="rounded-xl border border-slate-200 p-3" key={key}>
                    <dt className="text-xs text-slate-500">{t(label)}</dt>
                    <dd className="mt-1 text-2xl font-semibold text-ink">{analytics.totals[key]}</dd>
                  </div>
                ))}
                <div className="rounded-xl border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">{t("Cash recorded")}</dt>
                  <dd className="mt-1 text-xl font-semibold text-ink">{rupees(analytics.totals.paidRs)}</dd>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <dt className="text-xs text-slate-500">{t("Paid online")}</dt>
                  <dd className="mt-1 text-xl font-semibold text-ink">{rupees(analytics.totals.paidOnlineRs)}</dd>
                  {analytics.totals.testPayments > 0 && (
                    <p className="mt-1 text-[11px] text-slate-500">{t("Test payments (no money)")}: {analytics.totals.testPayments}</p>
                  )}
                </div>
              </dl>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <p className="rounded-xl bg-slate-50 p-3">
                  {t("Median time from order to prescription check")}: <strong>{analytics.medians.orderToVerifiedHours ?? "—"} {analytics.medians.orderToVerifiedHours !== null ? t("hours") : ""}</strong>
                </p>
                <p className="rounded-xl bg-slate-50 p-3">
                  {t("Median time from order to completion")}: <strong>{analytics.medians.orderToCompletedHours ?? "—"} {analytics.medians.orderToCompletedHours !== null ? t("hours") : ""}</strong>
                </p>
              </div>
              {analytics.topMedicines.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-ink">{t("Most ordered medicines")}</h3>
                  <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                    {analytics.topMedicines.map((row) => (
                      <li className="rounded-full bg-primary-light px-3 py-1 text-primary-dark" key={row.name}>{row.name}: {row.quantity}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <h3 className="text-sm font-semibold text-ink">{t("Low stock")}</h3>
                {analytics.lowStock.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-500">{t("No medicines are low on stock")}</p>
                ) : (
                  <ul className="mt-2 space-y-1 text-sm">
                    {analytics.lowStock.map((row) => (
                      <li className="rounded-lg bg-amber-50 px-3 py-1 text-amber-900" key={row._id}>
                        {row.name} {row.strength}: {row.stockQty} ({t("low-stock level")} {row.lowStockThreshold})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {analytics.truncated && <p className="text-xs text-slate-500">{t("Only the first 5000 orders are counted. Choose a shorter range.")}</p>}
            </>
          )}
        </section>
      )}

      {view === "settings" && isManager && (
        <section className="hms-surface space-y-4 p-5 sm:p-7">
          <h2 className="text-xl font-semibold text-ink">{t("Pharmacy settings")}</h2>
          <form
            className="flex flex-wrap items-end gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              post("settings", "/settings", { delivery: settings.delivery, deliveryFeeRs: Number(settings.deliveryFeeRs) }, loadProfile);
            }}
          >
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input checked={settings.delivery} onChange={(event) => setSettings((current) => ({ ...current, delivery: event.target.checked }))} type="checkbox" />
              {t("We deliver orders to patients' homes")}
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-600">
              {t("Delivery fee (Rs)")}
              <input className="hms-control block" max={100000} min={0} onChange={(event) => setSettings((current) => ({ ...current, deliveryFeeRs: event.target.value }))} type="number" value={settings.deliveryFeeRs} />
            </label>
            <button className="hms-button-primary" disabled={busy === "settings"} type="submit">{t("Save")}</button>
          </form>
          <p className="text-xs text-slate-500">{t("Name, address, phone and opening hours are kept by the platform administrator.")}</p>
        </section>
      )}
    </main>
  );
};

export default PharmacyDesk;
