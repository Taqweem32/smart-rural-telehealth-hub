import { useContext, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import {
  getDoctorMatches,
  symptomOptions,
} from "../utils/doctorMatching.js";
import { useLanguage } from "../i18n.jsx";

const commonLanguages = [
  "English",
  "Pashto",
  "Punjabi",
  "Sindhi",
  "Urdu",
  "Hindi",
  "Bengali",
  "Tamil",
  "Telugu",
  "Marathi",
  "Kannada",
  "Malayalam",
  "Urdu",
];

const DoctorMatch = () => {
  const { t, language } = useLanguage();
  const { doctors, currencySymbol } = useContext(AppContext);
  const navigate = useNavigate();
  const [problem, setProblem] = useState("");
  const [urgency, setUrgency] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState("any");
  const [gender, setGender] = useState("any");
  const [useLocation, setUseLocation] = useState(true);
  const [patientLocation, setPatientLocation] = useState(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [submittedAnswers, setSubmittedAnswers] = useState(null);

  const languages = useMemo(
    () =>
      Array.from(
        new Set([
          ...commonLanguages,
          ...doctors.flatMap((doctor) =>
            Array.isArray(doctor.languages) ? doctor.languages : []
          ),
        ])
      ).sort(),
    [doctors]
  );
  const matches = useMemo(
    () =>
      submittedAnswers
        ? getDoctorMatches(doctors, submittedAnswers, patientLocation)
        : [],
    [doctors, submittedAnswers, patientLocation]
  );

  const submitQuestionnaire = async (event) => {
    event.preventDefault();
    setSubmittedAnswers(null);
    setLocationMessage("");

    if (urgency === "emergency") {
      setSubmittedAnswers({ problem, urgency, language: preferredLanguage, gender });
      return;
    }

    const answers = { problem, urgency, language: preferredLanguage, gender };
    if (!useLocation) {
      setPatientLocation(null);
      setSubmittedAnswers(answers);
      return;
    }
    if (!navigator.geolocation) {
      setLocationMessage(
        "Location is not available in this browser. Showing matches without distance ranking."
      );
      setPatientLocation(null);
      setSubmittedAnswers(answers);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPatientLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        setSubmittedAnswers(answers);
      },
      () => {
        setLocationMessage(
          "We could not access your location. Showing matches without distance ranking."
        );
        setPatientLocation(null);
        setSubmittedAnswers(answers);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const resetQuestionnaire = () => {
    setSubmittedAnswers(null);
    setPatientLocation(null);
    setLocationMessage("");
  };

  return (
    <main className="py-8">
      <div className="mx-auto max-w-3xl">
        <section className="mb-6 rounded-3xl bg-gradient-to-r from-primary-light to-white px-6 py-8 sm:px-9">
        <p className="hms-eyebrow">{t("A more personal way to search")}</p>
        <h1 className="hms-section-title mt-1">
          {t("Find the right doctor for you")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("Answer a few questions to see available doctors and appointment times. This tool helps with navigation and is not a medical diagnosis.")}
        </p>
        </section>

        <form
          onSubmit={submitQuestionnaire}
          className="hms-surface flex flex-col gap-5 p-5 sm:p-8"
        >
          <label className="flex flex-col gap-2 text-sm font-medium text-ink">
            {t("What problem are you experiencing?")}
            <select
              value={problem}
              onChange={(event) => setProblem(event.target.value)}
              className="hms-control"
              required
            >
              <option value="" disabled>
                {t("Choose the closest description")}
              </option>
              {symptomOptions.map((option) => (
                <option key={option.label} value={option.label}>
                  {t(option.label)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium text-ink">
            {t("How urgent is it?")}
            <select
              value={urgency}
              onChange={(event) => setUrgency(event.target.value)}
              className="hms-control"
              required
            >
              <option value="" disabled>
                {t("Select urgency")}
              </option>
              <option value="routine">{t("Routine")}</option>
              <option value="soon">{t("I need the soonest available appointment")}</option>
              <option value="emergency">{t("Emergency or life-threatening")}</option>
            </select>
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium text-ink">
            {t("Preferred language")}
            <select
              value={preferredLanguage}
              onChange={(event) => setPreferredLanguage(event.target.value)}
              className="hms-control"
            >
              <option value="any">{t("No preference")}</option>
              {languages.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium text-ink">
            {t("Doctor gender preference")}
            <select
              value={gender}
              onChange={(event) => setGender(event.target.value)}
              className="hms-control"
            >
              <option value="any">{t("No preference")}</option>
              <option value="Male">{t("Male doctor")}</option>
              <option value="Female">{t("Female doctor")}</option>
              <option value="Other">{t("Other / self-described")}</option>
            </select>
          </label>

          <label className="flex items-start gap-3 text-sm leading-6 text-slate-600">
            <input
              type="checkbox"
              checked={useLocation}
              onChange={(event) => setUseLocation(event.target.checked)}
              className="mt-1"
            />
            <span>
              {t("Use my browser location to rank nearby doctors. Your location is used only in this browser and is not saved.")}
            </span>
          </label>

          <button
            type="submit"
            className="hms-button-primary w-fit"
          >
            {t("Recommend doctors")}
          </button>
        </form>

        {submittedAnswers?.urgency === "emergency" && (
          <section
            role="alert"
            className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-rose-900"
          >
            <h2 className="font-semibold text-lg">{t("Get emergency help now")}</h2>
            <p className="mt-2">
              {t("Do not wait for an appointment recommendation. Contact your local emergency services or go to the nearest emergency department.")}
            </p>
          </section>
        )}

        {submittedAnswers && submittedAnswers.urgency !== "emergency" && (
          <section className="mt-9">
            <div className="flex items-center justify-between gap-3">
              <h2 className="hms-section-title">
                {t("Recommended doctors")}
              </h2>
              <button
                type="button"
                onClick={resetQuestionnaire}
                className="text-sm font-medium text-primary underline underline-offset-4"
              >
                {t("Change answers")}
              </button>
            </div>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              {t("Recommendations are based on the selected care area, stated preferences, availability, and distance when location data exists.")}
            </p>
            {locationMessage && (
              <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                {locationMessage}
              </p>
            )}
            {matches.length === 0 ? (
              <p className="hms-surface mt-5 p-5 text-sm leading-6 text-slate-600">
                {t("No available doctors with bookable slots match this care area right now. Try changing your preferences or check again later.")}
              </p>
            ) : (
              <div className="mt-5 grid gap-4">
                {matches.map((doctor) => (
                  <article
                    key={doctor._id}
                    className="hms-surface flex flex-col gap-5 p-4 sm:flex-row sm:p-5"
                  >
                    <img
                      src={doctor.image}
                      alt={doctor.name}
                      className="h-40 w-full rounded-2xl bg-primary-light object-cover sm:h-32 sm:w-32"
                    />
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-ink">{doctor.name}</h3>
                      <p className="text-sm text-slate-600">
                        {doctor.speciality} · {doctor.degree}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {doctor.address?.line1}
                        {doctor.address?.line2 ? `, ${doctor.address.line2}` : ""}
                      </p>
                      <p className="mt-2 text-sm font-medium text-ink">
                        {doctor.distanceKm === null
                          ? t("Distance unavailable")
                          : `${doctor.distanceKm.toFixed(1)} ${t("km away")}`}
                        {" · "}
                        {currencySymbol}
                        {doctor.fee}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t(doctor.gender || "Gender not specified")}
                      </p>
                      {doctor.languages?.length > 0 && (
                        <p className="text-sm text-gray-600 mt-1">
                          {t("Languages")}: {doctor.languages.map(t).join(", ")}
                        </p>
                      )}
                      <p className="mt-4 text-sm font-semibold text-ink">
                        {t("Available appointment times")}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        {doctor.availableSlots.slice(0, 3).map((slot) => (
                          <button
                            key={`${slot.slotDate}-${slot.time}`}
                            type="button"
                            onClick={() =>
                              navigate(
                                `/appointment/${doctor._id}?slotDate=${encodeURIComponent(slot.slotDate)}&slotTime=${encodeURIComponent(slot.time)}`
                              )
                            }
                            className="rounded-full border border-primary/25 bg-primary-light px-3 py-1.5 text-sm font-medium text-primary-dark transition hover:bg-primary hover:text-white"
                          >
                            {slot.datetime.toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", {
                              month: "short",
                              day: "numeric",
                            })}{" "}
                            · {slot.time.toLowerCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
};

export default DoctorMatch;
