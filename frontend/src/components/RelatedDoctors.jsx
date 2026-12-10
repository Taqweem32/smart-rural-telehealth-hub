import { useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { AppContext } from "../context/AppContext.jsx";
import DoctorCard from "./DoctorCard.jsx";
import { useLanguage } from "../i18n.jsx";

const RelatedDoctors = ({ docId, speciality }) => {
  const { t } = useLanguage();
  const { doctors } = useContext(AppContext);
  const [relDoc, setRelDoc] = useState([]);
  useEffect(() => {
    if (doctors.length > 0 && speciality) {
      const doctorsData = doctors.filter(
        (doc) => doc.speciality === speciality && doc._id !== docId
      );
      setRelDoc(doctorsData);
    }
  }, [doctors, docId, speciality]);
  return (
    <section className="my-16">
      <p className="hms-eyebrow text-center">{t("More options")}</p>
      <h2 className="hms-section-title mt-1 text-center">{t("Related doctors")}</h2>
      <p className="mx-auto mt-2 max-w-lg text-center text-sm leading-6 text-slate-500">
        {t("Explore other doctors in this specialty.")}
      </p>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {relDoc.slice(0, 4).map((doctor) => (
          <DoctorCard doctor={doctor} key={doctor._id} />
        ))}
      </div>
    </section>
  );
};

RelatedDoctors.propTypes = {
  docId: PropTypes.string.isRequired,
  speciality: PropTypes.string.isRequired,
};

export default RelatedDoctors;
