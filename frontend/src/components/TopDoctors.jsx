import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { AppContext } from "../context/AppContext";
import DoctorCard from "./DoctorCard.jsx";
import { useLanguage } from "../i18n.jsx";

const TopDoctors = () => {
  const { t } = useLanguage();
  const { doctors, doctorsLoading } = useContext(AppContext);
  const navigate = useNavigate();
  return (
    <section className="my-16 md:mx-4">
      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="hms-eyebrow">{t("Meet your care team")}</p>
          <h2 className="hms-section-title mt-1">{t("Doctors to get you started")}</h2>
        </div>
        <p className="max-w-md text-sm leading-6 text-slate-500">
          {t("Compare specialties and availability, then choose a doctor and time that work for you.")}
        </p>
      </div>
      {doctorsLoading ? (
        <div
          aria-label={t("Loading doctor profiles")}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          role="status"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div
              className="animate-pulse overflow-hidden rounded-2xl border border-slate-200 bg-white"
              key={index}
            >
              <div className="aspect-[4/3] bg-slate-100" />
              <div className="space-y-3 p-4">
                <div className="h-4 w-3/4 rounded bg-slate-100" />
                <div className="h-3 w-1/2 rounded bg-slate-100" />
              </div>
            </div>
          ))}
          <span className="sr-only">{t("Loading doctor profiles")}</span>
        </div>
      ) : doctors.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {doctors.slice(0, 8).map((item) => (
            <DoctorCard doctor={item} key={item._id} />
          ))}
        </div>
      ) : (
        <div className="hms-surface px-5 py-10 text-center text-sm text-slate-500">
          {t("Doctor profiles will appear here when they’re available.")}
        </div>
      )}
      <div className="mt-7 flex justify-center">
        <button
          onClick={() => {
            navigate("/doctors");
            scrollTo(0, 0);
          }}
          className="hms-button-secondary rounded-full px-8"
        >
          {t("Browse all doctors")}
        </button>
      </div>
    </section>
  );
};

export default TopDoctors;
