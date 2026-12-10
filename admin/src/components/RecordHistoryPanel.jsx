/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Phase 8C: earlier versions of this visit's record. Every edit keeps the
// version it replaced; nothing here can be changed. Renders nothing before
// the first edit.
const RecordHistoryPanel = ({ appointmentId }) => {
  const { t, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [revisions, setRevisions] = useState([]);

  useEffect(() => {
    let active = true;
    axios
      .get(`${backendUrl}/api/doctor/clinical-record/${appointmentId}/history`, { headers: { dToken } })
      .then(({ data }) => {
        if (active && data.success) setRevisions(data.revisions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appointmentId, backendUrl, dToken]);

  if (!revisions.length) return null;

  const formatTime = (value) =>
    value
      ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" })
      : "";

  return (
    <details className="hms-surface p-5">
      <summary className="cursor-pointer text-lg font-semibold text-ink">
        {t("Earlier versions of this record")} ({revisions.length})
      </summary>
      <p className="mt-2 text-xs text-slate-500">
        {t("Kept automatically when the record is edited. They cannot be changed or removed.")}
      </p>
      <ol className="mt-3 space-y-3 text-sm">
        {revisions.map((revision) => (
          <li className="space-y-1 rounded-xl border border-slate-200 p-3" key={revision.version}>
            <p className="font-medium text-ink">
              {t("Version")} {revision.version}
              {revision.writtenAt ? ` · ${t("written")} ${formatTime(revision.writtenAt)}` : ""} ·{" "}
              {t("replaced")} {formatTime(revision.replacedAt)}
            </p>
            {revision.diagnosis && (
              <p className="text-slate-600">
                {t("Diagnosis / assessment")}: {revision.diagnosis}
              </p>
            )}
            {revision.medications?.length > 0 && (
              <p className="text-slate-600">
                {t("Medicines")}:{" "}
                {revision.medications
                  .map((item) => [item.name, item.dosage, item.frequency, item.duration].filter(Boolean).join(" "))
                  .join("; ")}
              </p>
            )}
            {revision.labTests?.length > 0 && (
              <p className="text-slate-600">
                {t("Lab referrals")}: {revision.labTests.map((item) => item.name).join(", ")}
              </p>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
};

export default RecordHistoryPanel;
