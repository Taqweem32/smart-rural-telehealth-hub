import { Link } from "react-router-dom";
import { useContext } from "react";
import PropTypes from "prop-types";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { CredentialBadge, RatingSummary } from "./DoctorTrust.jsx";

const DoctorCard = ({ doctor }) => {
  const { currencySymbol } = useContext(AppContext);
  const { t } = useLanguage();

  return (
    <Link
      aria-label={`${t("View")} ${doctor.name}, ${t(doctor.speciality)}`}
      className="group overflow-hidden rounded-2xl border border-slate-200 bg-white transition duration-200 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_14px_32px_rgba(23,59,77,0.12)] focus-visible:outline-none"
      to={`/appointment/${doctor._id}`}
      onClick={() => window.scrollTo(0, 0)}
    >
      <div className="relative overflow-hidden bg-primary-light">
        <img
          alt={doctor.name}
          className="aspect-[4/3] w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
          loading="lazy"
          src={doctor.image}
        />
        <span
          className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium shadow-sm ${
            doctor.available ? "text-emerald-700" : "text-slate-500"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              doctor.available ? "bg-emerald-500" : "bg-slate-400"
            }`}
          />
          {t(doctor.available ? "Available" : "Unavailable")}
        </span>
      </div>
      <div className="p-4">
        <p className="truncate text-base font-semibold text-ink">
          {doctor.name}
        </p>
        <p className="mt-0.5 text-sm text-slate-500">{doctor.speciality}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CredentialBadge compact doctor={doctor} />
          <RatingSummary rating={doctor.rating} />
        </div>
        <div className="mt-4 flex items-end justify-between gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs font-medium text-slate-500">
            {doctor.experience || doctor.degree || t("Consultation")}
          </span>
          {doctor.fee != null && (
            <span className="text-sm font-semibold text-ink">
              {currencySymbol} {doctor.fee}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
};

DoctorCard.propTypes = {
  doctor: PropTypes.shape({
    _id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    speciality: PropTypes.string.isRequired,
    image: PropTypes.string,
    available: PropTypes.bool,
    experience: PropTypes.string,
    degree: PropTypes.string,
    fee: PropTypes.number,
    credentialStatus: PropTypes.string,
    pmdcNumber: PropTypes.string,
    rating: PropTypes.shape({
      average: PropTypes.number,
      count: PropTypes.number,
    }),
  }).isRequired,
};

export default DoctorCard;
