import { useContext, useEffect } from "react";
import { AdminContext } from "../../context/AdminContext.jsx";
import { assets } from "../../assets/assets.js";
import { AppContext } from "../../context/AppContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const Dashboard = () => {
  const { t } = useLanguage();
  const { aToken, getDashData, dashData, cancelAppointment } =
    useContext(AdminContext);
  const { slotDateFormat } = useContext(AppContext);

  useEffect(() => {
    if (aToken) {
      getDashData();
    }
  }, [aToken]);
  return (
    dashData && (
      <main className="w-full p-4 sm:p-6 lg:p-8">
        <header className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            {t("Administration")}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {t("Overview")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t("Monitor doctors, patients, and recent appointment activity.")}
          </p>
        </header>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="hms-surface flex items-center gap-4 p-5">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-light">
              <img className="w-7" src={assets.doctor_icon} alt="" />
            </span>
            <div>
              <p className="text-xl font-semibold text-ink">
                {dashData.doctors}
              </p>
              <p className="text-sm text-slate-500">{t("Doctors")}</p>
            </div>
          </div>
          <div className="hms-surface flex items-center gap-4 p-5">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-light">
              <img className="w-7" src={assets.appointments_icon} alt="" />
            </span>
            <div>
              <p className="text-xl font-semibold text-ink">
                {dashData.appointments}
              </p>
              <p className="text-sm text-slate-500">{t("Appointments")}</p>
            </div>
          </div>
          <div className="hms-surface flex items-center gap-4 p-5">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-light">
              <img className="w-7" src={assets.patients_icon} alt="" />
            </span>
            <div>
              <p className="text-xl font-semibold text-ink">
                {dashData.patients}
              </p>
              <p className="text-sm text-slate-500">{t("Patients")}</p>
            </div>
          </div>
        </div>

        <section className="hms-surface mt-7 overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
            <img src={assets.list_icon} alt="" />
            <div>
              <h2 className="font-semibold text-ink">{t("Recent appointments")}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{t("Latest activity")}</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {dashData.latestAppointments.length !== 0 ? (
              dashData.latestAppointments.map((item, index) => (
                <div
                  className="flex flex-wrap items-center gap-3 px-4 py-4 transition hover:bg-slate-50 sm:px-5"
                  key={item._id || index}
                >
                  <img
                    className="h-10 w-10 rounded-full object-cover"
                    src={item.docData.image}
                    alt=""
                  />
                  <div className="min-w-32 flex-1 text-sm">
                    <p className="font-medium text-ink">
                      {item.docData.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {slotDateFormat(item.slotDate)} · {item.slotTime}
                    </p>
                  </div>
                  {item.cancelled ? (
                    <p className="rounded-full bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700">
                      {t("Cancelled")}
                    </p>
                  ) : item.isCompleted ? (
                    <p className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                      {t("Completed")}
                    </p>
                  ) : item.payment ? (
                    <p className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                      {t("Paid — refund handling required")}
                    </p>
                  ) : (
                    <button
                      aria-label={`${t("Cancel appointment for")} ${item.docData.name}`}
                      className="rounded-lg p-2 transition hover:bg-rose-50"
                      onClick={() => cancelAppointment(item._id)}
                      type="button"
                    >
                      <img
                        src={assets.cancel_icon}
                        className="w-6"
                        alt=""
                      />
                    </button>
                  )}
                </div>
              ))
            ) : (
              <div className="px-5 py-12 text-center">
                <p className="font-medium text-ink">{t("No appointments yet")}</p>
                <p className="mt-1 text-sm text-slate-500">
                  {t("New bookings will appear here.")}
                </p>
              </div>
            )}
          </div>
          </section>
        </main>
    )
  );
};

export default Dashboard;
