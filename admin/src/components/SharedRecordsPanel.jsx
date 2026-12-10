/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Phase 8C: earlier visit records written by other doctors that the patient
// chose to share with this doctor for this appointment. Read-only; renders
// nothing without an active consent. Each opening is counted and shown to the
// patient, and audited server-side.
const SharedRecordsPanel = ({ appointmentId }) => {
  const { t, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [state, setState] = useState(null);

  useEffect(() => {
    let active = true;
    axios
      .get(`${backendUrl}/api/doctor/shared-records/${appointmentId}`, { headers: { dToken } })
      .then(({ data }) => {
        if (active && data.success && data.shared) setState(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appointmentId, backendUrl, dToken]);

  if (!state?.records?.length) return null;

  const formatDate = (value) =>
    value ? new Date(value).toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium" }) : "";

  return (
    <section className="hms-surface space-y-3 p-5">
      <div>
        <h2 className="text-lg font-semibold text-ink">{t("Records shared by the patient")}</h2>
        <p className="mt-1 text-xs text-slate-500">
          {t("Written by other doctors. Shared by the patient with you until")} {formatDate(state.expiresAt)}.{" "}
          {t("Read-only. The patient can see when you open them.")}
        </p>
      </div>
      <ul className="space-y-3 text-sm">
        {state.records.map((record) => (
          <li className="space-y-1 rounded-xl border border-slate-200 p-3" key={record.recordId}>
            <p className="font-medium text-ink">
              {record.visitDate ? formatDate(record.visitDate) : record.slotDate.replaceAll("_", "/")} ·{" "}
              {record.writtenBy}
              {record.speciality ? ` (${t(record.speciality)})` : ""}
              {record.version > 1 ? ` · ${t("Edited by its author")}` : ""}
            </p>
            {record.diagnosis && (
              <p className="text-slate-700">
                {t("Diagnosis / assessment")}: {record.diagnosis}
              </p>
            )}
            {record.notes && (
              <p className="whitespace-pre-line text-slate-600">
                {t("Care notes")}: {record.notes}
              </p>
            )}
            {record.medications.length > 0 && (
              <div>
                <p className="font-medium text-slate-700">{t("Medicines")}</p>
                <ul className="list-disc ps-5 text-slate-600">
                  {record.medications.map((item, index) => (
                    <li key={index}>
                      {[item.name, item.strength, item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}
                      {item.instructions ? ` (${item.instructions})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {record.labTests.length > 0 && (
              <p className="text-slate-600">
                {t("Lab referrals")}: {record.labTests.map((item) => item.name).join(", ")}
              </p>
            )}
            {record.followUp?.inDays && (
              <p className="text-slate-600">
                {t("Follow up in (days)")}: {record.followUp.inDays}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

export default SharedRecordsPanel;
