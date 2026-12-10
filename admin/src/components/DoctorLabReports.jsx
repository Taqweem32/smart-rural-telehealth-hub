/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { labOrderStatusLabels } from "../lab/labels.js";

// Phase 6A: lab tests the patient booked from this appointment's referral
// and chose to share with this doctor. Renders nothing when there are none.
const DoctorLabReports = ({ appointmentId }) => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [orders, setOrders] = useState([]);
  const [linksEnabled, setLinksEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    axios
      .get(`${backendUrl}/api/doctor/lab-orders/${appointmentId}`, { headers: { dToken } })
      .then(({ data }) => {
        if (active && data.success) {
          setOrders(data.orders);
          setLinksEnabled(data.reportLinksEnabled);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appointmentId, backendUrl, dToken]);

  if (!orders.length) return null;

  const open = async (order) => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { data } = await axios.post(`${backendUrl}/api/doctor/lab-orders/report-link`, { orderId: order._id }, { headers: { dToken } });
      if (data.success && tab) tab.location.href = data.url;
      else {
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

  return (
    <section className="hms-surface space-y-3 p-5">
      <div>
        <h2 className="text-lg font-semibold text-ink">{t("Lab results shared by the patient")}</h2>
        <p className="mt-1 text-xs text-slate-500">{t("Reports are released by the laboratory's pathologist. Links open for 15 minutes.")}</p>
      </div>
      <ul className="space-y-2">
        {orders.map((order) => (
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm" key={order._id}>
            <span className="min-w-0">
              <span className="font-medium text-ink">{order.tests.map((test) => test.name).join(", ")}</span>
              <span className="block text-xs text-slate-500">
                {order.providerName} · {t(labOrderStatusLabels[order.status] || "")}
                {order.report?.publishedAt ? ` · ${t("Published")} ${formatTime(order.report.publishedAt)}` : ""}
                {order.amended ? ` · ${t("Corrected report")}` : ""}
              </span>
            </span>
            {order.report && linksEnabled && (
              <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => open(order)} type="button">
                {t("Open report")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export default DoctorLabReports;
