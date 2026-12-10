/* eslint react/prop-types: off */
import { useMemo, useState } from "react";
import { historyFields, identityMethods, overlayVisit, vitalFields } from "../hub/visitSync.js";

// Phase 5A: the day-of-visit workflow for one hub appointment — check-in
// with identity check, vitals measured by a nurse or health worker,
// patient-reported history, telling the doctor the patient is ready, and
// discharge. Changes go through the offline-aware queue in HubStaffContext.
// Nothing here interprets measurements or suggests a diagnosis.

const emptyVitals = () => Object.fromEntries(vitalFields.map(([key]) => [key, ""]));

const formatTime = (value, language) =>
  value
    ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";

const HubVisitPanel = ({ appointment, entries, staffRole, submitVisitOp, discardQueuedOp, t, tm, language }) => {
  const appointmentEntries = useMemo(
    () => entries.filter((entry) => entry.op.appointmentId === appointment._id),
    [entries, appointment._id]
  );
  const visit = useMemo(
    () => overlayVisit(appointment.hubVisit, appointmentEntries),
    [appointment.hubVisit, appointmentEntries]
  );
  const clinical = staffRole === "nurse" || staffRole === "health-worker";
  const [identityMethod, setIdentityMethod] = useState("");
  const [vitals, setVitals] = useState(emptyVitals);
  const [history, setHistory] = useState(null);
  const [outcome, setOutcome] = useState("");
  const [dischargeNote, setDischargeNote] = useState("");
  const [busy, setBusy] = useState(false);

  const checkedIn = Boolean(visit.checkIn?.at);
  const discharged = Boolean(visit.discharge?.at);
  const doctorJoined = Boolean(appointment.attendance?.doctorJoinedAt);
  const problems = appointmentEntries.filter((entry) => entry.status !== "pending");
  const pendingCount = appointmentEntries.length - problems.length;

  const send = async (type, data) => {
    setBusy(true);
    const saved = await submitVisitOp(appointment, type, data);
    setBusy(false);
    return saved;
  };

  const saveVitals = async (event) => {
    event.preventDefault();
    const data = { note: vitals.note || "" };
    for (const [key] of vitalFields) {
      if (vitals[key] !== "" && vitals[key] !== undefined) data[key] = Number(vitals[key]);
    }
    if (await send("vitals", data)) setVitals(emptyVitals());
  };

  const historyDraft = history || {
    reasonForVisit: visit.history?.reasonForVisit || "",
    allergies: visit.history?.allergies || "",
    knownConditions: visit.history?.knownConditions || "",
    currentMedicines: visit.history?.currentMedicines || "",
  };

  const saveHistory = async (event) => {
    event.preventDefault();
    if (await send("history", historyDraft)) setHistory(null);
  };

  const steps = [
    [checkedIn, "Checked in"],
    [Boolean(visit.vitals?.length), "Vitals recorded"],
    [Boolean(visit.readyForDoctor?.at), "Ready for the doctor"],
    [doctorJoined || appointment.isCompleted, "Doctor joined"],
    [discharged, "Discharged"],
  ];

  return (
    <section className="basis-full space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink">{t("Hub visit")}</p>
        <ol className="flex flex-wrap gap-1.5 text-xs">
          {steps.map(([done, label]) => (
            <li
              className={`rounded-full px-2.5 py-1 font-medium ${done ? "bg-emerald-50 text-emerald-700" : "bg-white text-slate-500"}`}
              key={label}
            >
              {done ? "✓ " : ""}{t(label)}
            </li>
          ))}
        </ol>
      </div>

      {pendingCount > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {t("Changes waiting to be sent")}: {pendingCount}
        </p>
      )}
      {problems.map((entry) => (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" key={entry.op.opId}>
          <span>
            {t(entry.status === "conflict" ? "Not saved — the record changed" : "Not saved")} ({t(entry.op.type)}): {tm(entry.error || {})}
          </span>
          <button className="font-semibold underline" onClick={() => discardQueuedOp(entry.op.opId)} type="button">
            {t("Dismiss")}
          </button>
        </div>
      ))}

      {!checkedIn ? (
        appointment.approvalStatus === "approved" && !appointment.cancelled ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm font-medium text-slate-600">
              {t("How was the patient's identity checked?")}
              <select className="hms-control block" onChange={(event) => setIdentityMethod(event.target.value)} value={identityMethod}>
                <option value="">{t("Choose")}</option>
                {identityMethods.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
              </select>
            </label>
            <button
              className="hms-button-primary"
              disabled={!identityMethod || busy}
              onClick={() => send("check-in", { identityMethod })}
              type="button"
            >
              {t("Check in patient")}
            </button>
            <p className="basis-full text-xs text-slate-500">{t("No ID card number is stored.")}</p>
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t("Check-in opens once the doctor approves the appointment.")}</p>
        )
      ) : (
        <p className="text-sm text-slate-600">
          {t("Checked in")} {formatTime(visit.checkIn.at, language)}
          {visit.checkIn.by?.name ? ` · ${visit.checkIn.by.name}` : ""} · {t("Identity")}: {t(identityMethods.find(([value]) => value === visit.identity?.method)?.[1] || "Not verified")}
        </p>
      )}

      {checkedIn && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink">{t("Vitals measured at the hub")}</p>
          {visit.vitals.length === 0 ? (
            <p className="text-xs text-slate-500">{t("No vitals recorded yet")}</p>
          ) : (
            <ul className="space-y-1 text-xs text-slate-600">
              {visit.vitals.map((reading, index) => (
                <li className="rounded-lg bg-white px-3 py-2" key={reading.opId || index}>
                  <span className="font-medium">{formatTime(reading.measuredAt, language)}</span>
                  {reading.recordedBy?.name ? ` · ${reading.recordedBy.name}` : ""}
                  {reading.pending ? ` · ${t("waiting to be sent")}` : ""}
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
          {clinical && !discharged && (
            <form className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5" onSubmit={saveVitals}>
              {vitalFields.map(([key, label, min, max, step]) => (
                <label className="space-y-1 text-xs font-medium text-slate-600" key={key}>
                  {t(label)}
                  <input
                    className="hms-control w-full"
                    inputMode="decimal"
                    max={max}
                    min={min}
                    onChange={(event) => setVitals((current) => ({ ...current, [key]: event.target.value }))}
                    step={step}
                    type="number"
                    value={vitals[key]}
                  />
                </label>
              ))}
              <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2 lg:col-span-4">
                {t("Note (optional)")}
                <input className="hms-control w-full" maxLength={500} onChange={(event) => setVitals((current) => ({ ...current, note: event.target.value }))} value={vitals.note || ""} />
              </label>
              <button className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark disabled:opacity-50 self-end" disabled={busy} type="submit">
                {t("Save vitals")}
              </button>
            </form>
          )}
        </div>
      )}

      {checkedIn && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink">{t("History reported by the patient")}</p>
          <p className="text-xs text-slate-500">{t("Write down what the patient or their companion says. This is not a diagnosis.")}</p>
          {clinical && !discharged ? (
            <form className="grid gap-2 sm:grid-cols-2" onSubmit={saveHistory}>
              {historyFields.map(([key, label]) => (
                <label className="space-y-1 text-xs font-medium text-slate-600" key={key}>
                  {t(label)}
                  <textarea
                    className="hms-control min-h-16 w-full"
                    maxLength={1000}
                    onChange={(event) => setHistory({ ...historyDraft, [key]: event.target.value })}
                    value={historyDraft[key]}
                  />
                </label>
              ))}
              <button className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark disabled:opacity-50 sm:justify-self-start" disabled={busy || !history} type="submit">
                {t("Save history")}
              </button>
            </form>
          ) : visit.history?.updatedAt ? (
            <dl className="grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
              {historyFields.map(([key, label]) => (
                <div key={key}><dt className="font-medium">{t(label)}</dt><dd>{visit.history[key] || "—"}</dd></div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-slate-500">{t("Not recorded yet")}</p>
          )}
          {!clinical && <p className="text-xs text-slate-500">{t("Only a nurse or health worker can record vitals and history")}</p>}
        </div>
      )}

      {checkedIn && !discharged && (
        <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-3">
          {!visit.readyForDoctor?.at ? (
            <button className="hms-button-primary" disabled={busy} onClick={() => send("ready-for-doctor", {})} type="button">
              {t("Tell the doctor the patient is ready")}
            </button>
          ) : (
            <p className="text-sm text-emerald-700">
              {t("The doctor can see that the patient is ready")} · {formatTime(visit.readyForDoctor.at, language)}
              {visit.readyForDoctor.pending ? ` · ${t("waiting to be sent")}` : ""}
            </p>
          )}
          <p className="text-sm text-slate-600">
            {t("Doctor")}: {t(appointment.isCompleted ? "Consultation completed" : doctorJoined ? "Joined the call" : "Not joined yet")}
          </p>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Visit ended")}
            <select className="hms-control block" onChange={(event) => setOutcome(event.target.value)} value={outcome}>
              <option value="">{t("Choose")}</option>
              <option disabled={!doctorJoined && !appointment.isCompleted} value="seen-by-doctor">{t("Seen by the doctor")}</option>
              <option value="left-before-consultation">{t("Left before the consultation")}</option>
            </select>
          </label>
          <input className="hms-control min-w-[180px] flex-1" maxLength={500} onChange={(event) => setDischargeNote(event.target.value)} placeholder={t("Note (optional)")} value={dischargeNote} />
          <button
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
            disabled={!outcome || busy}
            onClick={() => send("discharge", { outcome, note: dischargeNote })}
            type="button"
          >
            {t("Discharge patient")}
          </button>
        </div>
      )}

      {discharged && (
        <p className="text-sm text-slate-600">
          {t("Discharged")} {formatTime(visit.discharge.at, language)} · {t(visit.discharge.outcome === "seen-by-doctor" ? "Seen by the doctor" : "Left before the consultation")}
          {visit.discharge.note ? ` · ${visit.discharge.note}` : ""}
        </p>
      )}
    </section>
  );
};

export default HubVisitPanel;
