import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { LabStaffContext } from "../context/LabStaffContext.jsx";
import { useLanguage } from "../i18n.jsx";
import {
  collectionMethodLabels,
  labOrderStatusLabels,
  labRoles,
  labStatusClass,
  sampleTypes,
} from "../lab/labels.js";

// Phase 6A: laboratory portal. Managers keep the test catalog and settings;
// everyone handles samples and uploads; only pathologists publish reports.

const emptyTest = {
  testId: "",
  name: "",
  code: "",
  category: "",
  sampleType: "blood",
  priceRs: "",
  turnaroundHours: 24,
  preparation: "",
  homeCollection: false,
};

const statusFilters = [
  ["open", "Open orders"],
  ["booked", "Booked"],
  ["sample-collected", "Sample collected"],
  ["processing", "Processing"],
  ["report-ready", "Report ready"],
  ["cancelled", "Cancelled"],
  ["all", "All"],
];

const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const LabDesk = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, lToken } = useContext(LabStaffContext);
  const headers = useMemo(() => ({ ltoken: lToken }), [lToken]);
  const [profile, setProfile] = useState(null);
  const [view, setView] = useState("orders");
  const [filter, setFilter] = useState("open");
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState({ list: [], pages: 1, total: 0 });
  const [busy, setBusy] = useState("");
  const [cancelDraft, setCancelDraft] = useState(null);
  const [reportNotes, setReportNotes] = useState({});
  const fileInputs = useRef({});
  const [tests, setTests] = useState([]);
  const [testForm, setTestForm] = useState(emptyTest);
  const [settings, setSettings] = useState({ homeCollection: false, homeCollectionFeeRs: 0 });
  const [analytics, setAnalytics] = useState(null);
  const [range, setRange] = useState(() => {
    const from = new Date();
    from.setDate(from.getDate() - 29);
    return { from: isoDay(from), to: isoDay(new Date()) };
  });

  const role = profile?.staff?.labRole;
  const isManager = role === "manager";
  const isPathologist = role === "pathologist";

  const showError = useCallback(
    (error) => {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    },
    [tm]
  );

  const loadProfile = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/lab-staff/me`, { headers });
      if (data.success) {
        setProfile(data);
        setSettings(data.lab.labSettings);
      }
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, showError]);

  const loadOrders = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/lab-staff/orders`, { headers, params: { status: filter, page } });
      if (data.success) setOrders({ list: data.orders, pages: data.pages, total: data.total });
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, filter, headers, page, showError]);

  const loadTests = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/lab-staff/tests`, { headers });
      if (data.success) setTests(data.tests);
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, showError]);

  const loadAnalytics = useCallback(async () => {
    try {
      const end = new Date(`${range.to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      const { data } = await axios.get(`${backendUrl}/api/lab-staff/analytics`, {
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
    if (lToken) loadProfile();
  }, [lToken, loadProfile]);

  useEffect(() => {
    if (lToken && view === "orders") loadOrders();
    if (lToken && view === "catalog") loadTests();
    if (lToken && view === "dashboard") loadAnalytics();
  }, [lToken, view, loadOrders, loadTests, loadAnalytics]);

  const post = async (key, path, body, after) => {
    setBusy(key);
    try {
      const { data } = await axios.post(`${backendUrl}/api/lab-staff${path}`, body, { headers });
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
      setCancelDraft(null);
      await loadOrders();
    });

  const uploadReport = async (order) => {
    const file = fileInputs.current[order._id]?.files?.[0];
    if (!file || file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      toast.error(t("Upload a PDF, JPG or PNG file of up to 10 MB"));
      return;
    }
    const body = new FormData();
    body.append("note", reportNotes[order._id] || "");
    body.append("file", file);
    await post(`${order._id}-upload`, `/orders/${order._id}/report`, body, async () => {
      if (fileInputs.current[order._id]) fileInputs.current[order._id].value = "";
      setReportNotes((current) => ({ ...current, [order._id]: "" }));
      await loadOrders();
    });
  };

  const openReport = async (order, version) => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { data } = await axios.post(`${backendUrl}/api/lab-staff/orders/report-link`, { orderId: order._id, version }, { headers });
      if (data.success && tab) tab.location.href = data.url;
      else {
        tab?.close();
        if (!data.success) toast.error(tm(data));
      }
    } catch (error) {
      tab?.close();
      showError(error);
    }
  };

  const saveTest = (event) => {
    event.preventDefault();
    const body = { ...testForm, priceRs: Number(testForm.priceRs), turnaroundHours: Number(testForm.turnaroundHours) };
    if (!body.testId) delete body.testId;
    post("test", "/tests", body, async () => {
      setTestForm(emptyTest);
      await loadTests();
    });
  };

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;

  const tabs = [
    ["orders", "Orders"],
    ["catalog", "Tests and prices"],
    ["dashboard", "Dashboard"],
    ...(isManager ? [["settings", "Settings"]] : []),
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-5 sm:p-8">
      <header className="hms-surface p-5">
        <p className="hms-eyebrow">{t("Laboratory")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{profile?.lab?.name || t("Laboratory portal")}</h1>
        {profile && (
          <p className="mt-1 text-sm text-slate-500">
            {profile.staff.name} · {t(labRoles.find(([value]) => value === role)?.[1] || "Lab technician")}
            {profile.lab.openingHours ? ` · ${profile.lab.openingHours}` : ""}
          </p>
        )}
        {profile && !profile.reportUploadsEnabled && (
          <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{t("Document uploads are not configured on this server")}</p>
        )}
      </header>

      <nav aria-label={t("Laboratory sections")} className="flex flex-wrap gap-2">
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
            const pending = order.reports.length && !order.reports[order.reports.length - 1].publishedAt;
            const canUpload = ["sample-collected", "processing", "report-ready"].includes(order.status);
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
                    <p className="mt-1 text-sm text-slate-600">{order.tests.map((test) => test.name).join(", ")}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {t(collectionMethodLabels[order.collection.method] || "")} · {order.collection.date} · {order.collection.window}
                      {order.collectionAddress && ` · ${order.collectionAddress.line1}, ${order.collectionAddress.city} · ${order.collectionAddress.phone}`}
                    </p>
                    {order.referral && (
                      <p className="mt-1 text-xs text-slate-500">
                        {t("Referred by")} {order.referral.doctorName}: {order.referral.requestedTests.join(", ")}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full px-3 py-1 font-medium ${labStatusClass[order.status]}`}>{t(labOrderStatusLabels[order.status])}</span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">
                      {rupees(order.totalRs)} · {t(order.payment.status !== "paid" ? "Unpaid" : order.payment.method === "online-test" ? "Paid (test payment)" : order.payment.method === "online" ? "Paid online" : "Paid")}
                    </span>
                    {pending ? <span className="rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800">{t("Waiting for pathologist")}</span> : null}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {order.status === "booked" && (
                    <button className="hms-button-primary" disabled={busy === `${order._id}-sample-collected`} onClick={() => changeStatus(order, "sample-collected")} type="button">
                      {t("Sample collected")}
                    </button>
                  )}
                  {order.status === "sample-collected" && (
                    <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium" disabled={busy === `${order._id}-processing`} onClick={() => changeStatus(order, "processing")} type="button">
                      {t("Start processing")}
                    </button>
                  )}
                  {order.status !== "cancelled" && order.payment.status !== "paid" && (
                    <button
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium"
                      disabled={busy === `${order._id}-pay`}
                      onClick={() => post(`${order._id}-pay`, "/orders/payment", { orderId: order._id }, loadOrders)}
                      type="button"
                    >
                      {t("Record cash received")}
                    </button>
                  )}
                  {isPathologist && pending ? (
                    <button
                      className="hms-button-primary"
                      disabled={busy === `${order._id}-publish`}
                      onClick={() => {
                        if (window.confirm(t("Have you checked this report? Publishing releases it to the patient."))) {
                          post(`${order._id}-publish`, "/orders/publish", { orderId: order._id }, loadOrders);
                        }
                      }}
                      type="button"
                    >
                      {t("Verify and publish report")}
                    </button>
                  ) : null}
                  {["booked", "sample-collected"].includes(order.status) && cancelDraft?.orderId !== order._id && (
                    <button className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700" onClick={() => setCancelDraft({ orderId: order._id, reason: "" })} type="button">
                      {t("Cancel order")}
                    </button>
                  )}
                </div>

                {cancelDraft?.orderId === order._id && (
                  <div className="flex flex-wrap items-end gap-2 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                    <label className="min-w-[220px] flex-1 space-y-1 text-sm font-medium text-slate-600">
                      {t("Reason for cancelling (shown to the patient)")}
                      <input className="hms-control w-full" maxLength={300} onChange={(event) => setCancelDraft((current) => ({ ...current, reason: event.target.value }))} value={cancelDraft.reason} />
                    </label>
                    <button className="rounded-xl border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50" disabled={!cancelDraft.reason.trim()} onClick={() => changeStatus(order, "cancelled", cancelDraft.reason)} type="button">
                      {t("Cancel order")}
                    </button>
                    <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm" onClick={() => setCancelDraft(null)} type="button">
                      {t("Keep order")}
                    </button>
                  </div>
                )}

                {canUpload && profile?.reportUploadsEnabled && (
                  <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <label className="space-y-1 text-sm font-medium text-slate-600">
                      {t(order.reports.length ? "Upload a corrected report" : "Upload report")}
                      <input accept="application/pdf,image/jpeg,image/png" className="block text-sm" ref={(element) => (fileInputs.current[order._id] = element)} type="file" />
                    </label>
                    <label className="min-w-[200px] flex-1 space-y-1 text-sm font-medium text-slate-600">
                      {t("Note from the lab (optional)")}
                      <input className="hms-control w-full" maxLength={500} onChange={(event) => setReportNotes((current) => ({ ...current, [order._id]: event.target.value }))} value={reportNotes[order._id] || ""} />
                    </label>
                    <button className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark" disabled={busy === `${order._id}-upload`} onClick={() => uploadReport(order)} type="button">
                      {t(busy === `${order._id}-upload` ? "Uploading..." : "Upload")}
                    </button>
                  </div>
                )}

                {order.reports.length > 0 && (
                  <ul className="space-y-1 text-xs text-slate-600">
                    {order.reports.map((report) => (
                      <li className="flex flex-wrap items-center gap-2" key={report.version}>
                        <span className="font-medium">{t("Version")} {report.version}</span>
                        <span>{t("Uploaded")} {formatTime(report.uploadedAt)}{report.uploadedBy ? ` · ${report.uploadedBy}` : ""}</span>
                        <span>
                          {report.publishedAt
                            ? `${t("Published")} ${formatTime(report.publishedAt)}${report.publishedBy ? ` · ${report.publishedBy}` : ""}`
                            : t("Not published")}
                        </span>
                        {report.note && <span>· {report.note}</span>}
                        {profile?.reportUploadsEnabled && (
                          <button className="rounded-lg border border-slate-200 px-2 py-0.5 font-semibold" onClick={() => openReport(order, report.version)} type="button">
                            {t("Open")}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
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

      {view === "catalog" && (
        <section className="hms-surface space-y-4 p-5 sm:p-7">
          <h2 className="text-xl font-semibold text-ink">{t("Tests and prices")}</h2>
          {isManager ? (
            <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={saveTest}>
              <label className="space-y-1 text-sm font-medium text-slate-600 lg:col-span-2">
                {t("Test name")}
                <input className="hms-control w-full" maxLength={160} onChange={(event) => setTestForm((current) => ({ ...current, name: event.target.value }))} required value={testForm.name} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Code (optional)")}
                <input className="hms-control w-full" maxLength={40} onChange={(event) => setTestForm((current) => ({ ...current, code: event.target.value }))} value={testForm.code} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Category (optional)")}
                <input className="hms-control w-full" maxLength={80} onChange={(event) => setTestForm((current) => ({ ...current, category: event.target.value }))} value={testForm.category} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Sample type")}
                <select className="hms-control w-full" onChange={(event) => setTestForm((current) => ({ ...current, sampleType: event.target.value }))} value={testForm.sampleType}>
                  {sampleTypes.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Price (Rs)")}
                <input className="hms-control w-full" max={1000000} min={0} onChange={(event) => setTestForm((current) => ({ ...current, priceRs: event.target.value }))} required type="number" value={testForm.priceRs} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Result time (hours)")}
                <input className="hms-control w-full" max={720} min={1} onChange={(event) => setTestForm((current) => ({ ...current, turnaroundHours: event.target.value }))} required type="number" value={testForm.turnaroundHours} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input checked={testForm.homeCollection} onChange={(event) => setTestForm((current) => ({ ...current, homeCollection: event.target.checked }))} type="checkbox" />
                {t("Sample can be collected at home")}
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600 sm:col-span-2 lg:col-span-4">
                {t("Preparation the patient needs (written by your lab, optional)")}
                <input className="hms-control w-full" maxLength={500} onChange={(event) => setTestForm((current) => ({ ...current, preparation: event.target.value }))} value={testForm.preparation} />
              </label>
              <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                <button className="hms-button-primary" disabled={busy === "test"} type="submit">{t(testForm.testId ? "Save changes" : "Add test")}</button>
                {testForm.testId && <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm" onClick={() => setTestForm(emptyTest)} type="button">{t("Cancel")}</button>}
              </div>
            </form>
          ) : (
            <p className="text-sm text-slate-500">{t("Only the lab manager can change tests and prices.")}</p>
          )}
          {tests.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No tests listed yet")}</p>
          ) : (
            <ul className="space-y-2">
              {tests.map((test) => (
                <li className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm ${test.active ? "" : "opacity-60"}`} key={test._id}>
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{test.name}{test.code ? ` (${test.code})` : ""}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {rupees(test.priceRs)} · {t(sampleTypes.find(([value]) => value === test.sampleType)?.[1] || "Other")} · {test.turnaroundHours} {t("hours")}
                      {test.homeCollection ? ` · ${t("Home collection")}` : ""}
                      {!test.active ? ` · ${t("Not offered")}` : ""}
                    </p>
                  </div>
                  {isManager && (
                    <div className="flex gap-2">
                      <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => setTestForm({ ...emptyTest, ...test, testId: test._id })} type="button">{t("Edit")}</button>
                      <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => post(`test-${test._id}`, "/tests/active", { testId: test._id, active: !test.active }, loadTests)} type="button">
                        {t(test.active ? "Stop offering" : "Offer again")}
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
            <h2 className="text-xl font-semibold text-ink">{t("Laboratory dashboard")}</h2>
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
                  ["booked", "Booked"],
                  ["sampleCollected", "Sample collected"],
                  ["processing", "Processing"],
                  ["reportReady", "Report ready"],
                  ["cancelled", "Cancelled"],
                  ["awaitingVerification", "Waiting for pathologist"],
                  ["homeCollection", "Home collection"],
                  ["fromDoctorReferral", "From a doctor's referral"],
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
                  {t("Median time from booking to published report")}: <strong>{analytics.medians.bookingToReportHours ?? "—"} {analytics.medians.bookingToReportHours !== null ? t("hours") : ""}</strong>
                </p>
                <p className="rounded-xl bg-slate-50 p-3">
                  {t("Median time from sample to published report")}: <strong>{analytics.medians.collectionToReportHours ?? "—"} {analytics.medians.collectionToReportHours !== null ? t("hours") : ""}</strong>
                </p>
              </div>
              {analytics.topTests.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-ink">{t("Most booked tests")}</h3>
                  <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                    {analytics.topTests.map((row) => (
                      <li className="rounded-full bg-primary-light px-3 py-1 text-primary-dark" key={row.name}>{row.name}: {row.count}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analytics.truncated && <p className="text-xs text-slate-500">{t("Only the first 5000 orders are counted. Choose a shorter range.")}</p>}
            </>
          )}
        </section>
      )}

      {view === "settings" && isManager && (
        <section className="hms-surface space-y-4 p-5 sm:p-7">
          <h2 className="text-xl font-semibold text-ink">{t("Laboratory settings")}</h2>
          <form
            className="flex flex-wrap items-end gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              post("settings", "/settings", { homeCollection: settings.homeCollection, homeCollectionFeeRs: Number(settings.homeCollectionFeeRs) }, loadProfile);
            }}
          >
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input checked={settings.homeCollection} onChange={(event) => setSettings((current) => ({ ...current, homeCollection: event.target.checked }))} type="checkbox" />
              {t("We collect samples at patients' homes")}
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-600">
              {t("Home collection fee (Rs)")}
              <input className="hms-control block" max={100000} min={0} onChange={(event) => setSettings((current) => ({ ...current, homeCollectionFeeRs: event.target.value }))} type="number" value={settings.homeCollectionFeeRs} />
            </label>
            <button className="hms-button-primary" disabled={busy === "settings"} type="submit">{t("Save")}</button>
          </form>
          <p className="text-xs text-slate-500">{t("Name, address, phone and opening hours are kept by the platform administrator.")}</p>
        </section>
      )}
    </main>
  );
};

export default LabDesk;
