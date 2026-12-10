/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { historyFields, identityMethods, vitalFields } from "../hub/visitSync.js";

// Phase 5A: what the hub recorded before a hub visit, shown to the doctor of
// that appointment. Vitals were measured by hub staff; the history is what
// the patient reported. Nothing is interpreted or flagged here. Renders
// nothing for appointments that were not booked through a hub.
const HubIntakePanel = ({ appointmentId, refreshMs = 0 }) => {
  const { t, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [intake, setIntake] = useState(undefined);

  useEffect(() => {
    let active = true;
    const load = () =>
      axios
        .get(`${backendUrl}/api/doctor/hub-intake/${appointmentId}`, { headers: { dToken } })
        .then(({ data }) => {
          if (active) setIntake(data.success ? data.intake : null);
        })
        .catch(() => {
          if (active) setIntake((current) => (current === undefined ? null : current));
        });
    load();
    const timer = refreshMs ? window.setInterval(load, refreshMs) : null;
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [appointmentId, backendUrl, dToken, refreshMs]);

  if (!intake) return null;
  const formatTime = (value) =>
    value
      ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" })
      : "";
  const identity = identityMethods.find(([value]) => value === intake.identityMethod)?.[1];

  return (
    <section className="hms-surface space-y-3 p-5">
      <div>
        <h2 className="text-lg font-semibold text-ink">{t("Hub intake")}</h2>
        <p className="mt-1 text-xs text-slate-500">
          {intake.checkedInAt
            ? `${t("Checked in")} ${formatTime(intake.checkedInAt)}${intake.checkedInBy ? ` · ${intake.checkedInBy}` : ""} · ${t("Identity")}: ${t(identity || "Not verified")}`
            : t("The patient has not been checked in yet.")}
          {intake.readyForDoctorAt ? ` · ${t("Ready for the doctor")} ${formatTime(intake.readyForDoctorAt)}` : ""}
        </p>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-ink">{t("Vitals measured at the hub")}</h3>
        {intake.vitals.length === 0 ? (
          <p className="text-sm text-slate-500">{t("No vitals recorded yet")}</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm text-slate-600">
            {intake.vitals.map((reading, index) => (
              <li className="rounded-lg border border-slate-200 px-3 py-2" key={`${reading.measuredAt}-${index}`}>
                <span className="font-medium">{formatTime(reading.measuredAt)}</span>
                {reading.recordedBy ? ` · ${reading.recordedBy}` : ""}
                {" — "}
                {reading.systolic !== undefined && `${t("BP")} ${reading.systolic}/${reading.diastolic} · `}
                {vitalFields
                  .filter(([key]) => !["systolic", "diastolic"].includes(key) && reading[key] !== undefined && reading[key] !== null)
                  .map(([key, label]) => `${t(label)}: ${reading[key]}`)
                  .join(" · ")}
                {reading.note ? ` · ${reading.note}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="text-sm font-semibold text-ink">{t("History reported by the patient")}</h3>
        {intake.history ? (
          <dl className="mt-1 grid gap-2 text-sm sm:grid-cols-2">
            {historyFields.map(([key, label]) => (
              <div key={key}>
                <dt className="font-medium text-slate-700">{t(label)}</dt>
                <dd className="whitespace-pre-line text-slate-600">{intake.history[key] || t("None recorded")}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-slate-500">{t("Not recorded yet")}</p>
        )}
        <p className="mt-2 text-xs text-slate-400">
          {t("Reported by the patient at the hub and written down by hub staff. Confirm during the consultation.")}
        </p>
      </div>
    </section>
  );
};

export default HubIntakePanel;
