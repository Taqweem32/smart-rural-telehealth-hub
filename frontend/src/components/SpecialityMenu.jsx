import { specialityData } from "../assets/assets";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n.jsx";

const SpecialityMenu = () => {
  const { t } = useLanguage();
  return (
    <section
      className="flex flex-col items-center gap-4 py-12 text-ink sm:py-16"
      id="speciality"
    >
      <p className="hms-eyebrow">{t("Explore care")}</p>
      <h2 className="hms-section-title text-center">{t("Browse by specialty")}</h2>
      <p className="max-w-xl text-center text-sm leading-6 text-slate-500">
        {t("Start with the kind of care you’re looking for and explore doctors in that specialty.")}
      </p>
      <div className="flex w-full gap-3 overflow-x-auto px-1 pb-3 pt-3 sm:justify-center sm:gap-4">
        {specialityData.map((item, index) => (
          <Link
            onClick={() => scrollTo(0, 0)}
            className="group flex min-w-28 shrink-0 flex-col items-center rounded-2xl border border-slate-200 bg-white px-3 py-4 text-center text-xs font-medium text-slate-600 shadow-sm transition hover:-translate-y-1 hover:border-primary/30 hover:shadow-md sm:min-w-32"
            to={`/doctors/${item.speciality}`}
            key={index}
          >
            <img
              className="mb-3 h-16 w-16 rounded-2xl bg-primary-light object-contain p-2 sm:h-20 sm:w-20"
              src={item.image}
              alt=""
            />
            <span>{t(item.speciality)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default SpecialityMenu;
