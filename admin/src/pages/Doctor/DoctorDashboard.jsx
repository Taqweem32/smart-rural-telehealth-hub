import { useContext, useEffect } from "react";
import { Link } from "react-router-dom";
import { DoctorContext } from "../../context/DoctorContext";
import { assets } from "../../assets/assets";
import { AppContext } from "../../context/AppContext";
import { getMeetingWindowStatus } from "../../utils/meetingWindow.js";
import { useLanguage } from "../../i18n.jsx";

const DoctorDashboard = () => {
  const { t } = useLanguage();
  const {
    getDashData,
    dashData,
    dToken,
    approveAppointment,
    approvingAppointmentId,
    completeAppointment,
    cancelAppointment,
  } = useContext(DoctorContext);
  const { slotDateFormat, currency } = useContext(AppContext);

  useEffect(() => {
    if (dToken) getDashData();
  }, [dToken, getDashData]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (dToken) getDashData();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [dToken, getDashData]);

  if (!dashData) {
    return (
      <main aria-label={t("Loading dashboard")} className="w-full p-6" role="status">
        <div className="h-8 w-52 animate-pulse rounded bg-slate-200" />
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div
              className="h-24 animate-pulse rounded-2xl bg-white"
              key={index}
            />
          ))}
          <span className="sr-only">{t("Loading dashboard")}</span>
        </div>
      </main>
    );
  }

  const metrics = [
    {
      label: t("Earnings"),
      value: `${currency} ${dashData.earnings}`,
      icon: assets.earning_icon,
    },
    {
      label: t("Appointments"),
      value: dashData.appointments,
      icon: assets.appointments_icon,
    },
    {
      label: t("Patients"),
      value: dashData.patients,
      icon: assets.patients_icon,
    },
  ];

  return (
    <main className="w-full p-4 sm:p-6 lg:p-8">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          {t("Practice")}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
          {t("Doctor dashboard")}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("A quick overview of your patient visits and practice activity.")}
        </p>
      </header>

      <section aria-label={t("Practice summary")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map(({ label, value, icon }) => (
          <div
            className="hms-surface flex items-center gap-4 p-5"
            key={label}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-light">
              <img alt="" className="h-7 w-7" src={icon} />
            </span>
            <div>
              <p className="text-xl font-semibold text-ink">{value}</p>
              <p className="mt-0.5 text-sm text-slate-500">{label}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="hms-surface mt-7 overflow-hidden">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <img alt="" src={assets.list_icon} />
          <div>
            <h2 className="font-semibold text-ink">{t("Recent appointments")}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t("Latest patient activity")}
            </p>
          </div>
        </div>
        {dashData.latestAppointments.length ? (
          <div className="divide-y divide-slate-100">
            {dashData.latestAppointments.map((item) => (
              <div
                className="flex flex-wrap items-center gap-3 px-4 py-4 transition hover:bg-slate-50 sm:px-5"
                key={item._id}
              >
                <img
                  alt=""
                  className="h-10 w-10 rounded-full object-cover"
                  src={item.userData.image}
                />
                <div className="min-w-32 flex-1 text-sm">
                  <p className="font-medium text-ink">{item.userData.name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {slotDateFormat(item.slotDate)} · {item.slotTime}
                  </p>
                </div>
                {item.cancelled ? (
                  <span className="rounded-full bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700">
                    {t("Cancelled")}
                  </span>
                ) : item.isCompleted ? (
                  <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                    {t("Completed")}
                  </span>
                ) : (item.approvalStatus || "pending") === "pending" ? (
                  <div className="flex gap-2">
                    <button
                      className="hms-button-primary rounded-lg px-3 py-2 text-xs"
                      disabled={approvingAppointmentId === item._id}
                      onClick={() => approveAppointment(item._id)}
                      type="button"
                    >
                      {approvingAppointmentId === item._id
                        ? t("Approving...")
                        : t("Approve")}
                    </button>
                    <button
                      className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      onClick={() => cancelAppointment(item._id)}
                      type="button"
                    >
                      {t("Decline")}
                    </button>
                  </div>
                ) : !item.payment ? (
                  <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                    {item.paymentStatus === "deferred"
                      ? t("Patient chose to pay later")
                      : t("Awaiting payment")}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {getMeetingWindowStatus(item) === "open" ? (
                      <Link
                        className="hms-button-primary rounded-lg px-3 py-2 text-xs"
                        to={`/doctor/meeting/${item._id}`}
                      >
                        {t("Join visit")}
                      </Link>
                    ) : item.scheduledAt &&
                      new Date(item.scheduledAt) <= Date.now() ? (
                      <button
                        className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                        onClick={() => completeAppointment(item._id)}
                        type="button"
                      >
                        {t("Complete")}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">
                        {t("Meeting opens 10 minutes before start")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="px-5 py-12 text-center">
            <p className="font-medium text-ink">{t("No appointments yet")}</p>
            <p className="mt-1 text-sm text-slate-500">
              {t("New patient requests will appear here.")}
            </p>
          </div>
        )}
      </section>
    </main>
  );
};

export default DoctorDashboard;
