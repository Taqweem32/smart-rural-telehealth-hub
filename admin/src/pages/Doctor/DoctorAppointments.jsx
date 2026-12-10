import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { DoctorContext } from "../../context/DoctorContext";
import InstantVisitsPanel from "../../components/InstantVisitsPanel.jsx";
import { AppContext } from "../../context/AppContext";
import { Link } from "react-router-dom";
import { getMeetingWindowStatus } from "../../utils/meetingWindow.js";
import { useLanguage } from "../../i18n.jsx";

const typeLabels = {
  video: "Video visit",
  audio: "Audio visit",
  clinic: "In-clinic visit",
};

const DoctorAppointments = () => {
  const { t } = useLanguage();
  const {
    backendUrl,
    dToken,
    appointments,
    getAppointments,
    approveAppointment,
    approvingAppointmentId,
    completeAppointment,
    cancelAppointment,
    markNoShow,
    recordClinicPayment,
  } = useContext(DoctorContext);
  const { calculateAge, slotDateFormat, currency } = useContext(AppContext);
  const [now, setNow] = useState(Date.now());

  // Matches the backend rule (utils/appointmentStatus.js noShowAllowedFrom).
  // A patient who joined the meeting room (Phase 4B join record) was there.
  const canMarkNoShow = (item) => {
    if (
      !item.scheduledAt ||
      item.meetingEndedAt ||
      item.approvalStatus !== "approved" ||
      item.attendance?.patientJoinedAt
    ) {
      return false;
    }
    const graceMinutes = item.consultationType === "clinic" ? 15 : 30;
    return now >= new Date(item.scheduledAt).getTime() + graceMinutes * 60 * 1000;
  };
  const noShowButton = (item) => (
    <button
      type="button"
      onClick={() => {
        if (window.confirm(t("Record that the patient did not attend this visit?"))) {
          markNoShow(item._id);
        }
      }}
      className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-medium text-amber-800 transition hover:bg-amber-50"
    >
      {t("Patient did not attend")}
    </button>
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    dToken && getAppointments();
  }, [dToken, getAppointments]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (dToken) getAppointments();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [dToken, getAppointments]);

  // Phase 4B: patients who are in a meeting room waiting for the doctor.
  const [waiting, setWaiting] = useState({});
  // Phase 5A: hub patients the nurse has marked ready.
  const [hubReady, setHubReady] = useState({});
  useEffect(() => {
    if (!dToken) return undefined;
    let active = true;
    const loadWaiting = async () => {
      try {
        const { data } = await axios.get(`${backendUrl}/api/doctor/waiting-room`, {
          headers: { dToken },
        });
        if (active && data.success) {
          setWaiting(Object.fromEntries(data.waiting.map((item) => [item.appointmentId, item])));
          setHubReady(Object.fromEntries((data.hubReady || []).map((item) => [item.appointmentId, item])));
        }
      } catch {
        // The badge is a convenience; the list still works without it.
      }
    };
    loadWaiting();
    const timer = window.setInterval(loadWaiting, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [backendUrl, dToken]);

  return (
    <main className="w-full max-w-7xl p-4 sm:p-6 lg:p-8">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          {t("Practice")}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
          {t("Appointments")}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Review requests, confirm visits, and meet patients online.")}
        </p>
      </header>
      <InstantVisitsPanel />
      <div className="hms-surface min-h-[50vh] overflow-x-auto">
        <div className="hidden grid-cols-[0.35fr_1.5fr_1fr_0.5fr_1.5fr_0.7fr_1.4fr] gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
          <p>#</p>
          <p>{t("Patient")}</p>
          <p>{t("Payment")}</p>
          <p>{t("Age")}</p>
          <p>{t("Date & Time")}</p>
          <p>{t("Fee")}</p>
          <p>{t("Action")}</p>
        </div>
        {[...appointments].reverse().map((item, index) => (
          <div
            key={item._id}
            className="grid gap-3 border-b border-slate-100 p-4 transition-colors last:border-0 hover:bg-slate-50/70 md:grid-cols-[0.35fr_1.5fr_1fr_0.5fr_1.5fr_0.7fr_1.4fr] md:items-center md:gap-2 md:px-5"
          >
            <p className="max-sm:hidden">{index + 1}</p>
            <div className="flex items-center gap-2">
              <img
                className="h-9 w-9 rounded-full object-cover"
                src={item.userData.image}
                alt=""
              />
              <div>
                <p>
                  {item.patientProfile?.kind === "dependent"
                    ? item.patientProfile.name
                    : item.userData.name}
                </p>
                {item.patientProfile?.kind === "dependent" && (
                  <p className="text-xs text-slate-500">
                    {t("Booked by")} {item.userData.name} ({item.patientProfile.relationship})
                  </p>
                )}
                {!item.cancelled && item.approvalStatus !== "rejected" && (
                  <Link
                    className="text-xs font-medium text-primary hover:underline"
                    to={`/doctor/appointments/${item._id}/patient`}
                  >
                    {t("Patient details")}
                  </Link>
                )}
              </div>
            </div>
            <div>
              <p className="inline-flex w-fit rounded-full bg-primary-light px-2.5 py-1 text-xs font-medium text-primary-dark">
                {item.payment
                  ? item.paymentProvider === "easypaisa-demo"
                    ? t("Easypaisa demo")
                    : item.paymentProvider === "clinic-cash"
                      ? t("Paid at clinic")
                      : item.paymentProvider === "hub-cash"
                        ? t("Paid in cash at hub")
                        : t("Paid online")
                  : item.paymentStatus === "deferred"
                    ? item.consultationType === "clinic"
                      ? t("Pay at clinic")
                      : t("Pay later")
                    : t("Unpaid")}
              </p>
            </div>
            <p className="text-xs text-slate-500 md:text-sm">
              {(() => {
                const age = calculateAge(
                  item.patientProfile?.kind === "dependent"
                    ? item.patientProfile.dob
                    : item.userData.dob
                );
                return age === null ? t("Age not given") : `${age} ${t("years")}`;
              })()}
            </p>
            <div className="text-sm text-slate-600">
              <p>
                {slotDateFormat(item.slotDate)}, {item.slotTime}
              </p>
              <p className="mt-1 flex flex-wrap gap-1 text-xs">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                  {t(typeLabels[item.consultationType] || typeLabels.video)}
                </span>
                {item.followUpOf && (
                  <span className="rounded-full bg-primary-light px-2 py-0.5 text-primary-dark">
                    {t("Follow-up")}
                  </span>
                )}
                {item.bookingSource === "hub" && (
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-700">
                    {t("Hub visit")}
                  </span>
                )}
                {hubReady[item._id] && !waiting[item._id] && (
                  <span className="rounded-full bg-sky-600 px-2 py-0.5 font-medium text-white">
                    {t("Ready at the hub")}
                  </span>
                )}
                {item.isInstant && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                    {t("Instant")}
                  </span>
                )}
              </p>
            </div>
            <p>
              <span className="text-xs text-slate-400 md:hidden">{t("Fee")} · </span>
              <span className="font-medium text-ink">{currency} {item.amount}</span>
            </p>
            {item.cancelled ? (
              <p className="text-red-400 text-sm font-medium">{t("Cancelled")}</p>
            ) : item.isCompleted ? (
              <p className="text-green-500 text-sm font-medium">{t("Completed")}</p>
            ) : item.noShow?.party ? (
              <p className="text-amber-700 text-sm font-medium">
                {item.noShow.party === "doctor"
                  ? t("Patient reported that you did not join")
                  : t("Patient did not attend")}
              </p>
            ) : (item.approvalStatus || "pending") === "pending" ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => approveAppointment(item._id)}
                  disabled={approvingAppointmentId === item._id}
                  className="hms-button-primary rounded-lg px-3 py-2 text-xs disabled:cursor-wait disabled:opacity-60"
                >
                  {approvingAppointmentId === item._id
                    ? t("Approving...")
                    : t("Approve")}
                </button>
                <button
                  type="button"
                  onClick={() => cancelAppointment(item._id)}
                  className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50"
                >
                  {t("Decline")}
                </button>
              </div>
            ) : item.approvalStatus === "rejected" ? (
              <p className="text-red-400 text-sm font-medium">{t("Declined")}</p>
            ) : item.meetingEndedAt ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-sm font-medium text-slate-600">{t("Visit ended")}</p>
                {item.scheduledAt && new Date(item.scheduledAt) <= now && (
                  <button
                    type="button"
                    onClick={() => completeAppointment(item._id)}
                    className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                  >
                    {t("Mark completed")}
                  </button>
                )}
              </div>
            ) : !item.payment ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-amber-600 text-sm font-medium">
                  {item.paymentStatus === "deferred"
                    ? item.consultationType === "clinic"
                      ? t("Patient will pay at the clinic")
                      : t("Patient chose to pay later")
                    : t("Awaiting patient payment")}
                </p>
                {item.consultationType === "clinic" && (
                  <button
                    type="button"
                    onClick={() => recordClinicPayment(item._id)}
                    className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                  >
                    {t("Record clinic payment")}
                  </button>
                )}
                {canMarkNoShow(item) && noShowButton(item)}
              </div>
            ) : item.consultationType === "clinic" ? (
              <div className="flex flex-wrap items-center gap-2">
                {item.scheduledAt && new Date(item.scheduledAt) <= now ? (
                  <>
                    <button
                      type="button"
                      onClick={() => completeAppointment(item._id)}
                      className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                    >
                      {t("Mark completed")}
                    </button>
                    {canMarkNoShow(item) && noShowButton(item)}
                  </>
                ) : (
                  <span className="text-xs leading-5 text-slate-500">{t("Visit at your clinic")}</span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {getMeetingWindowStatus(item, now) === "open" ? (
                  <>
                    <Link
                      to={`/doctor/meeting/${item._id}`}
                      className="hms-button-primary rounded-lg px-3 py-2 text-xs"
                    >
                      {item.consultationType === "audio" ? t("Join audio visit") : t("Join video visit")}
                    </Link>
                    {waiting[item._id] && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
                        {t("Patient is waiting")}
                      </span>
                    )}
                  </>
                ) : item.scheduledAt && new Date(item.scheduledAt) <= now ? (
                  <>
                    <button
                      type="button"
                      onClick={() => completeAppointment(item._id)}
                      className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                    >
                      {t("Mark completed")}
                    </button>
                    {canMarkNoShow(item) && noShowButton(item)}
                  </>
                ) : (
                  <span className="text-xs leading-5 text-slate-500">
                    {getMeetingWindowStatus(item, now) === "upcoming"
                      ? t("Meeting opens 10 minutes before start")
                      : t("Waiting for scheduled time")}
                  </span>
                )}
              </div>
            )}
            {(item.isCompleted || item.cancelled || item.meetingEndedAt) && (
              <Link
                className="hms-button-secondary mt-2 inline-flex justify-center rounded-lg px-3 py-2 text-xs"
                to={`/doctor/appointments/${item._id}/history`}
              >
                {t("View visit conversation")}
              </Link>
            )}
            {(item.isCompleted || item.meetingEndedAt) && !item.cancelled && (
              <Link
                className="hms-button-secondary mt-2 inline-flex justify-center rounded-lg px-3 py-2 text-xs"
                to={`/doctor/appointments/${item._id}/record`}
              >
                {t("Prescription / lab referral")}
              </Link>
            )}
          </div>
        ))}
      </div>
    </main>
  );
};

export default DoctorAppointments;
