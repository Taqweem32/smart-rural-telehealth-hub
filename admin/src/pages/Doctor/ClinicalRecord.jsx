import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import PatientSummaryPanel from "../../components/PatientSummaryPanel.jsx";
import SharedRecordsPanel from "../../components/SharedRecordsPanel.jsx";
import RecordHistoryPanel from "../../components/RecordHistoryPanel.jsx";

const emptyMedication = {
  name: "",
  strength: "",
  dosage: "",
  frequency: "",
  duration: "",
  instructions: "",
};

const ClinicalRecord = () => {
  const { t, tm } = useLanguage();
  const { appointmentId } = useParams();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [patientName, setPatientName] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [notes, setNotes] = useState("");
  const [medications, setMedications] = useState([]);
  const [labTests, setLabTests] = useState([]);
  const [followUpDays, setFollowUpDays] = useState("");
  const [followUpNote, setFollowUpNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  const loadRecord = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/doctor/clinical-record/${appointmentId}`,
        { headers: { dToken } }
      );
      if (!data.success) {
        setError(tm(data));
        return;
      }
      setPatientName(data.appointment?.patientName || "");
      setDiagnosis(data.record?.diagnosis || "");
      setNotes(data.record?.notes || "");
      setMedications(data.record?.medications || []);
      setLabTests(data.record?.labTests || []);
      setFollowUpDays(data.record?.followUp?.inDays ? String(data.record.followUp.inDays) : "");
      setFollowUpNote(data.record?.followUp?.note || "");
      setVersion(data.record ? data.record.version || 1 : 0);
    } catch (requestError) {
      console.error(requestError);
      setError(
        t(requestError.response?.data?.message || requestError.message)
      );
    } finally {
      setLoading(false);
    }
  }, [appointmentId, backendUrl, dToken, t, tm]);

  useEffect(() => {
    if (dToken) loadRecord();
  }, [dToken, loadRecord]);

  const updateMedication = (index, field, value) =>
    setMedications((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item
      )
    );

  const updateLabTest = (index, field, value) =>
    setLabTests((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item
      )
    );

  const saveRecord = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/doctor/clinical-record/${appointmentId}`,
        {
          diagnosis,
          notes,
          medications,
          labTests,
          followUp: followUpDays ? { inDays: followUpDays, note: followUpNote } : null,
        },
        { headers: { dToken } }
      );
      if (!data.success) {
        setError(tm(data));
        return;
      }
      toast.success(tm(data));
      setDiagnosis(data.record.diagnosis);
      setNotes(data.record.notes);
      setMedications(data.record.medications);
      setLabTests(data.record.labTests);
      setFollowUpDays(data.record.followUp?.inDays ? String(data.record.followUp.inDays) : "");
      setFollowUpNote(data.record.followUp?.note || "");
      setVersion(data.record.version || 1);
    } catch (requestError) {
      console.error(requestError);
      setError(
        t(requestError.response?.data?.message || requestError.message)
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="p-6 text-sm text-slate-500">{t("Loading visit record...")}</main>
    );
  }

  return (
    <main className="w-full max-w-5xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <Link
        className="inline-flex text-sm font-medium text-primary hover:underline"
        to="/doctor/appointments"
      >
        {t("Back to appointments")}
      </Link>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          {t("Appointment clinical record")}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">
          {t("Prescription and lab referral")}
        </h1>
        {patientName && (
          <p className="mt-1 text-sm text-slate-500">
            {t("Patient")}: {patientName}
          </p>
        )}
        {version > 1 && (
          <p className="mt-1 text-xs text-slate-500">
            {t("Version")} {version} · {t("Earlier versions are kept below.")}
          </p>
        )}
      </header>
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
        {t("Enter the clinical instructions you have decided for this patient. Verify every medicine and test before saving.")}
      </p>
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </p>
      )}
      <PatientSummaryPanel appointmentId={appointmentId} />
      <SharedRecordsPanel appointmentId={appointmentId} />
      <form className="space-y-6" onSubmit={saveRecord}>
        <section className="hms-surface space-y-4 p-5">
          <h2 className="text-lg font-semibold text-ink">{t("Visit summary")}</h2>
          <label className="block space-y-1.5 text-sm font-medium text-slate-700">
            {t("Diagnosis / assessment")}
            <textarea
              className="hms-control min-h-24 w-full"
              maxLength={1000}
              onChange={(event) => setDiagnosis(event.target.value)}
              value={diagnosis}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium text-slate-700">
            {t("Care notes")}
            <textarea
              className="hms-control min-h-24 w-full"
              maxLength={3000}
              onChange={(event) => setNotes(event.target.value)}
              value={notes}
            />
          </label>
        </section>

        <section className="hms-surface space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">{t("Medicines")}</h2>
              <p className="mt-1 text-sm text-slate-500">{t("Prescription instructions")}</p>
            </div>
            <button
              className="hms-button-secondary"
              onClick={() =>
                setMedications((current) => [...current, { ...emptyMedication }])
              }
              type="button"
            >
              {t("Add medicine")}
            </button>
          </div>
          {medications.length === 0 && (
            <p className="text-sm text-slate-500">{t("No medicines added.")}</p>
          )}
          {medications.map((medication, index) => (
            <fieldset
              className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2"
              key={index}
            >
              <legend className="px-1 text-sm font-semibold text-slate-600">
                {t("Medicine")} {index + 1}
              </legend>
              {[
                ["name", "Medicine name", true],
                ["strength", "Strength (optional)", false],
                ["dosage", "Dosage", true],
                ["frequency", "Frequency", true],
                ["duration", "Duration", true],
                ["instructions", "Additional instructions (optional)", false],
              ].map(([field, label, required]) => (
                <label className="space-y-1 text-sm text-slate-600" key={field}>
                  {t(label)}
                  <input
                    className="hms-control w-full"
                    maxLength={field === "instructions" ? 500 : 160}
                    onChange={(event) =>
                      updateMedication(index, field, event.target.value)
                    }
                    required={required}
                    value={medication[field] || ""}
                  />
                </label>
              ))}
              <button
                className="justify-self-start text-sm font-medium text-rose-700 hover:underline sm:col-span-2"
                onClick={() =>
                  setMedications((current) =>
                    current.filter((_, itemIndex) => itemIndex !== index)
                  )
                }
                type="button"
              >
                {t("Remove medicine")}
              </button>
            </fieldset>
          ))}
        </section>

        <section className="hms-surface space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">{t("Lab referrals")}</h2>
              <p className="mt-1 text-sm text-slate-500">{t("Tests requested for this visit")}</p>
            </div>
            <button
              className="hms-button-secondary"
              onClick={() =>
                setLabTests((current) => [
                  ...current,
                  { name: "", instructions: "" },
                ])
              }
              type="button"
            >
              {t("Add lab test")}
            </button>
          </div>
          {labTests.length === 0 && (
            <p className="text-sm text-slate-500">{t("No lab tests added.")}</p>
          )}
          {labTests.map((labTest, index) => (
            <fieldset
              className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2"
              key={index}
            >
              <legend className="px-1 text-sm font-semibold text-slate-600">
                {t("Lab test")} {index + 1}
              </legend>
              <label className="space-y-1 text-sm text-slate-600">
                {t("Test name")}
                <input
                  className="hms-control w-full"
                  maxLength={160}
                  onChange={(event) =>
                    updateLabTest(index, "name", event.target.value)
                  }
                  required
                  value={labTest.name}
                />
              </label>
              <label className="space-y-1 text-sm text-slate-600">
                {t("Instructions (optional)")}
                <input
                  className="hms-control w-full"
                  maxLength={500}
                  onChange={(event) =>
                    updateLabTest(index, "instructions", event.target.value)
                  }
                  value={labTest.instructions || ""}
                />
              </label>
              <button
                className="justify-self-start text-sm font-medium text-rose-700 hover:underline sm:col-span-2"
                onClick={() =>
                  setLabTests((current) =>
                    current.filter((_, itemIndex) => itemIndex !== index)
                  )
                }
                type="button"
              >
                {t("Remove lab test")}
              </button>
            </fieldset>
          ))}
        </section>

        <section className="hms-surface space-y-4 p-5">
          <div>
            <h2 className="text-lg font-semibold text-ink">{t("Follow-up")}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t("Optional. The patient sees this advice and books the follow-up themselves.")}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <label className="space-y-1 text-sm text-slate-600">
              {t("Follow up in (days)")}
              <input
                className="hms-control w-full"
                max={365}
                min={1}
                onChange={(event) => setFollowUpDays(event.target.value)}
                type="number"
                value={followUpDays}
              />
            </label>
            <label className="space-y-1 text-sm text-slate-600">
              {t("Follow-up note (optional)")}
              <input
                className="hms-control w-full"
                disabled={!followUpDays}
                maxLength={500}
                onChange={(event) => setFollowUpNote(event.target.value)}
                value={followUpNote}
              />
            </label>
          </div>
        </section>
        <button
          className="hms-button-primary"
          disabled={saving}
          type="submit"
        >
          {saving ? t("Saving...") : t("Save visit record")}
        </button>
      </form>
      {version > 1 && <RecordHistoryPanel appointmentId={appointmentId} key={version} />}
    </main>
  );
};

export default ClinicalRecord;
