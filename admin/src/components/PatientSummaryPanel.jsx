/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";

const List = ({ label, items }) => {
  const { t } = useLanguage();
  return (
    <div>
      <dt className="font-medium text-slate-700">{t(label)}</dt>
      <dd className="text-slate-600">{items?.length ? items.join(", ") : t("None recorded")}</dd>
    </div>
  );
};

// Patient-reported health details plus this doctor's own earlier records for
// the same patient. Loaded per appointment; every view is audited server-side.
const PatientSummaryPanel = ({ appointmentId }) => {
  const { t, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [state, setState] = useState({ loading: true, summary: null, error: "" });

  useEffect(() => {
    let active = true;
    axios
      .get(`${backendUrl}/api/doctor/patient-summary/${appointmentId}`, {
        headers: { dToken },
      })
      .then(({ data }) => {
        if (!active) return;
        setState(
          data.success
            ? { loading: false, summary: data.summary, error: "" }
            : { loading: false, summary: null, error: data.message }
        );
      })
      .catch((error) => {
        if (active) setState({ loading: false, summary: null, error: error.message });
      });
    return () => {
      active = false;
    };
  }, [appointmentId, backendUrl, dToken]);

  if (state.loading) {
    return <p className="text-sm text-slate-500">{t("Loading patient details...")}</p>;
  }
  if (!state.summary) {
    return (
      <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {t(state.error || "Appointment not found")}
      </p>
    );
  }
  const { patient, emergencyContact, history, healthProfileUpdatedAt } = state.summary;
  const formatDate = (value) =>
    value
      ? new Date(value).toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium" })
      : "";

  return (
    <section className="hms-surface space-y-4 p-5">
      <div>
        <h2 className="text-lg font-semibold text-ink">{t("Patient details")}</h2>
        <p className="mt-1 text-xs text-slate-500">
          {t("Reported by the patient or their family. Confirm during the consultation.")}
          {healthProfileUpdatedAt ? ` ${t("Last updated")}: ${formatDate(healthProfileUpdatedAt)}` : ""}
        </p>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium text-slate-700">{t("Name")}</dt>
          <dd className="text-slate-600">
            {patient.name}
            {patient.kind === "dependent" && patient.relationship
              ? ` (${t("family member")}: ${patient.relationship})`
              : ""}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-slate-700">{t("Date of birth / gender")}</dt>
          <dd className="text-slate-600">
            {[patient.dob, patient.gender].filter((item) => item && item !== "Not Selected").join(" · ") || t("None recorded")}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-slate-700">{t("Blood group")}</dt>
          <dd className="text-slate-600">{patient.bloodGroup || t("Not known")}</dd>
        </div>
        <List label="Allergies" items={patient.allergies} />
        <List label="Current medicines" items={patient.currentMedications} />
        <List label="Long-term conditions" items={patient.conditions} />
        <div>
          <dt className="font-medium text-slate-700">{t("Emergency contact")}</dt>
          <dd className="text-slate-600">
            {emergencyContact?.name
              ? `${emergencyContact.name}${emergencyContact.relationship ? ` (${emergencyContact.relationship})` : ""} · ${emergencyContact.phone || ""}`
              : t("None recorded")}
          </dd>
        </div>
      </dl>
      <div>
        <h3 className="font-semibold text-ink">{t("Your earlier visits with this patient")}</h3>
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">{t("No earlier visit records.")}</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {history.map((visit) => (
              <li key={visit.appointmentId} className="rounded-xl border border-slate-200 p-3">
                <p className="font-medium text-ink">
                  {visit.scheduledAt ? formatDate(visit.scheduledAt) : visit.slotDate.replaceAll("_", "/")}
                  {visit.diagnosis ? ` · ${visit.diagnosis}` : ""}
                </p>
                {visit.medications?.length > 0 && (
                  <p className="text-slate-600">
                    {t("Medicines")}: {visit.medications.map((item) => item.name).join(", ")}
                  </p>
                )}
                {visit.labTests?.length > 0 && (
                  <p className="text-slate-600">
                    {t("Lab referrals")}: {visit.labTests.map((item) => item.name).join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-slate-400">
          {t("Records written by other doctors are shown only when the patient shares them.")}
        </p>
      </div>
    </section>
  );
};

export default PatientSummaryPanel;
