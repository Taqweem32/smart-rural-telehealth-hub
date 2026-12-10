import { useContext, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { specialityData } from "../assets/assets.js";
import DoctorCard from "../components/DoctorCard.jsx";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

const DoctorFilters = ({
  gender,
  language,
  languages,
  onGenderChange,
  onLanguageChange,
  onAvailabilityChange,
  onSortChange,
  onClear,
  availability,
  sort,
}) => {
  const { t } = useLanguage();
  return (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600">
      {t("Doctor preference")}
      <select
        className="hms-control"
        onChange={(event) => onGenderChange(event.target.value)}
        value={gender}
      >
        <option value="">{t("Any gender")}</option>
        <option value="Male">{t("Male doctor")}</option>
        <option value="Female">{t("Female doctor")}</option>
        <option value="Other">{t("Other / not specified")}</option>
      </select>
    </label>
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600">
      {t("Language")}
      <select
        className="hms-control"
        onChange={(event) => onLanguageChange(event.target.value)}
        value={language}
      >
        <option value="">{t("Any language")}</option>
        {languages.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </label>
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600">
      {t("Availability")}
      <select
        className="hms-control"
        onChange={(event) => onAvailabilityChange(event.target.value)}
        value={availability}
      >
        <option value="">{t("Any availability")}</option>
        <option value="available">{t("Available now")}</option>
        <option value="unavailable">{t("Currently unavailable")}</option>
      </select>
    </label>
    <div className="flex flex-col gap-1.5 text-xs font-medium text-slate-600">
      {t("Sort by")}
      <div className="flex gap-2">
        <select
          aria-label={t("Sort doctors")}
          className="hms-control min-w-0 flex-1"
          onChange={(event) => onSortChange(event.target.value)}
          value={sort}
        >
          <option value="recommended">{t("Recommended")}</option>
          <option value="fee-low">{t("Fee: low to high")}</option>
          <option value="fee-high">{t("Fee: high to low")}</option>
          <option value="name">{t("Name: A to Z")}</option>
          <option value="rating">{t("Highest rated")}</option>
        </select>
        <button
          className="hms-button-secondary px-3"
          onClick={onClear}
          type="button"
        >
          <X aria-hidden="true" className="h-4 w-4" />
          <span className="sr-only">{t("Clear filters")}</span>
        </button>
      </div>
    </div>
  </div>
  );
};

DoctorFilters.propTypes = {
  gender: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  languages: PropTypes.arrayOf(PropTypes.string).isRequired,
  onGenderChange: PropTypes.func.isRequired,
  onLanguageChange: PropTypes.func.isRequired,
  onAvailabilityChange: PropTypes.func.isRequired,
  onSortChange: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
  availability: PropTypes.string.isRequired,
  sort: PropTypes.string.isRequired,
};

const Doctors = () => {
  const { t } = useLanguage();
  const { speciality } = useParams();
  const { doctors, doctorsLoading } = useContext(AppContext);
  const navigate = useNavigate();
  const [showFilter, setShowFilter] = useState(false);
  const [search, setSearch] = useState("");
  const [gender, setGender] = useState("");
  const [language, setLanguage] = useState("");
  const [availability, setAvailability] = useState("");
  const [sort, setSort] = useState("recommended");
  const [checkedOnly, setCheckedOnly] = useState(false);

  const languages = useMemo(
    () =>
      [
        ...new Set(
          doctors.flatMap((doctor) =>
            Array.isArray(doctor.languages) ? doctor.languages : []
          )
        ),
      ].sort((a, b) => a.localeCompare(b)),
    [doctors]
  );

  const filteredDoctors = useMemo(() => {
    const query = search.trim().toLowerCase();
    const results = doctors.filter((doctor) => {
      const matchesSpeciality =
        !speciality || doctor.speciality === speciality;
      const matchesSearch =
        !query ||
        [
          doctor.name,
          doctor.speciality,
          doctor.degree,
          ...(doctor.languages || []),
          ...(doctor.subSpecialities || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query);
      const matchesGender = !gender || doctor.gender === gender;
      const matchesLanguage =
        !language || doctor.languages?.includes(language);
      const matchesAvailability =
        !availability ||
        (availability === "available" ? doctor.available : !doctor.available);
      const matchesChecked =
        !checkedOnly || doctor.credentialStatus === "verified";
      return (
        matchesSpeciality &&
        matchesSearch &&
        matchesGender &&
        matchesLanguage &&
        matchesAvailability &&
        matchesChecked
      );
    });

    if (sort === "fee-low") {
      results.sort((a, b) => (a.fee ?? Infinity) - (b.fee ?? Infinity));
    } else if (sort === "fee-high") {
      results.sort((a, b) => (b.fee ?? -Infinity) - (a.fee ?? -Infinity));
    } else if (sort === "name") {
      results.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === "rating") {
      results.sort(
        (a, b) =>
          (b.rating?.average ?? 0) - (a.rating?.average ?? 0) ||
          (b.rating?.count ?? 0) - (a.rating?.count ?? 0)
      );
    }
    return results;
  }, [availability, checkedOnly, doctors, gender, language, search, sort, speciality]);

  const clearFilters = () => {
    setSearch("");
    setGender("");
    setLanguage("");
    setAvailability("");
    setSort("recommended");
    setCheckedOnly(false);
    if (speciality) navigate("/doctors");
  };

  return (
    <main className="pb-16">
      <section className="mb-7 rounded-3xl bg-gradient-to-r from-primary-light to-white px-6 py-8 sm:px-9 sm:py-10">
        <p className="hms-eyebrow">{t("Find your care team")}</p>
        <div className="mt-2 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="hms-section-title">
              {speciality ? t(speciality) : t("Browse doctors")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              {t("Search by name or specialty, then narrow down your options by availability, language, and preference.")}
            </p>
          </div>
          <span className="inline-flex w-fit rounded-full border border-white bg-white/80 px-3 py-1.5 text-sm font-medium text-ink shadow-sm">
            {filteredDoctors.length}{" "}
            {filteredDoctors.length === 1 ? t("doctor") : t("doctors")}
          </span>
        </div>
      </section>

      <section aria-label={t("Doctor search and filters")} className="hms-surface p-4 sm:p-5">
        <label className="relative block">
          <Search
            aria-hidden="true"
            className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <span className="sr-only">{t("Search by doctor or specialty")}</span>
          <input
            className="hms-control w-full py-3 pl-11"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search by doctor or specialty")}
            type="search"
            value={search}
          />
        </label>

        <div className="mt-4">
          <button
            aria-expanded={showFilter}
            className="hms-button-secondary mb-3 w-full sm:hidden"
            onClick={() => setShowFilter((visible) => !visible)}
            type="button"
          >
            <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
            {t(showFilter ? "Hide filters" : "Show filters")}
          </button>
          <div className={`${showFilter ? "block" : "hidden"} sm:block`}>
            <DoctorFilters
              availability={availability}
              gender={gender}
              language={language}
              languages={languages}
              onAvailabilityChange={setAvailability}
              onClear={clearFilters}
              onGenderChange={setGender}
              onLanguageChange={setLanguage}
              onSortChange={setSort}
              sort={sort}
            />
            <label className="mt-3 inline-flex items-center gap-2 text-sm text-slate-600">
              <input
                checked={checkedOnly}
                className="h-4 w-4 accent-primary"
                onChange={(event) => setCheckedOnly(event.target.checked)}
                type="checkbox"
              />
              {t("Only doctors whose registration CarePoint has checked")}
            </label>
          </div>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          <button
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
              !speciality
                ? "bg-primary text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:border-primary/30"
            }`}
            onClick={() => navigate("/doctors")}
            type="button"
          >
            {t("All specialties")}
          </button>
          {specialityData.map((item) => (
            <button
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                speciality === item.speciality
                  ? "bg-primary text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-primary/30"
              }`}
              key={item.speciality}
              onClick={() => navigate(`/doctors/${item.speciality}`)}
              type="button"
            >
              {t(item.speciality)}
            </button>
          ))}
        </div>
      </section>

      {doctorsLoading ? (
        <section
          aria-label={t("Loading doctors")}
          className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          role="status"
        >
          {Array.from({ length: 8 }, (_, index) => (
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
          <span className="sr-only">{t("Loading doctors")}</span>
        </section>
      ) : filteredDoctors.length ? (
        <section
          aria-label={t("Doctor results")}
          className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {filteredDoctors.map((doctor) => (
            <DoctorCard doctor={doctor} key={doctor._id} />
          ))}
        </section>
      ) : (
        <section className="hms-surface mt-6 flex flex-col items-center px-5 py-14 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-light text-primary">
            <Search aria-hidden="true" className="h-6 w-6" />
          </span>
          <h2 className="text-lg font-semibold text-ink">{t("No doctors found")}</h2>
          <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
            {t("Try another search or clear the filters to see all available profiles.")}
          </p>
          <button
            className="hms-button-secondary mt-5"
            onClick={clearFilters}
            type="button"
          >
            Clear filters
          </button>
        </section>
      )}
    </main>
  );
};

export default Doctors;
