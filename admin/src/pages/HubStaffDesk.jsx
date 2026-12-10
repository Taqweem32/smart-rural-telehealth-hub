import { useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { HubStaffContext } from "../context/HubStaffContext.jsx";
import { useLanguage } from "../i18n.jsx";
import HubVisitPanel from "../components/HubVisitPanel.jsx";
import HubDocumentsPanel from "../components/HubDocumentsPanel.jsx";
import HubEquipmentPanel from "../components/HubEquipmentPanel.jsx";
import HubUsagePanel from "../components/HubUsagePanel.jsx";

const staffRoleLabels = {
  coordinator: "Coordinator",
  nurse: "Nurse",
  "health-worker": "Health worker",
};

const formatSlotDate = (isoDate) => {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day}_${month}_${year}`;
};

const formatAppointmentDate = (appointment, language) =>
  appointment.scheduledAt
    ? new Date(appointment.scheduledAt).toLocaleString(
        language === "ur" ? "ur-PK" : "en-PK",
        { dateStyle: "medium", timeStyle: "short" }
      )
    : `${appointment.slotDate} · ${appointment.slotTime}`;

const HubStaffDesk = () => {
  const { t, language, tm } = useLanguage();
  const {
    hToken,
    setHToken,
    hub,
    appointments,
    getDesk,
    bookAppointment,
    recordCashPayment,
    getPatientRoomToken,
    submitReview,
    backendUrl,
    staff,
    queue,
    online,
    syncing,
    deskSavedAt,
    usingCachedDesk,
    storageReady,
    submitVisitOp,
    discardQueuedOp,
    flushQueue,
    clearDeviceData,
  } = useContext(HubStaffContext);
  const myQueue = useMemo(
    () => queue.filter((entry) => entry.staffId === staff?._id),
    [queue, staff?._id]
  );
  const otherStaffQueue = queue.length - myQueue.length;
  const pendingCount = myQueue.filter((entry) => entry.status === "pending").length;
  const [doctors, setDoctors] = useState([]);
  const [loadingDoctors, setLoadingDoctors] = useState(false);
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [patientEmail, setPatientEmail] = useState("");
  const [docId, setDocId] = useState("");
  const [slotDate, setSlotDate] = useState("");
  const [slotTime, setSlotTime] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [roomLinks, setRoomLinks] = useState({});
  const [preparingRoom, setPreparingRoom] = useState("");
  const [reviewDrafts, setReviewDrafts] = useState({});
  // Phase 5B: one open "move appointment" form at a time.
  const [moveDraft, setMoveDraft] = useState(null);
  const [moving, setMoving] = useState(false);
  const [deskView, setDeskView] = useState("appointments");

  useEffect(() => {
    if (hToken) getDesk();
  }, [hToken, getDesk]);

  // Phase 5A: cache the app itself so the desk opens without a connection.
  // Production builds only (the dev server reloads modules itself).
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/hub-sw.js").catch((error) => console.error(error));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const fetchDoctors = async () => {
      setLoadingDoctors(true);
      try {
        const { data } = await axios.get(`${backendUrl}/api/doctor/list`);
        if (active && data.success) {
          setDoctors(data.doctors.filter((doctor) => doctor.available));
        } else if (active) {
          toast.error(tm(data));
        }
      } catch (error) {
        console.error(error);
        // Offline: the banner already says so; booking stays disabled.
        if (active && error.response) toast.error(t(error.response.data?.message || error.message));
      } finally {
        if (active) setLoadingDoctors(false);
      }
    };
    fetchDoctors();
    return () => {
      active = false;
    };
  }, [backendUrl, t, tm]);

  const minDate = useMemo(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  }, []);

  const submitBooking = async (event) => {
    event.preventDefault();
    if (!slotDate || !slotTime) {
      toast.error(t("Choose an appointment date and time"));
      return;
    }
    setSubmitting(true);
    const booked = await bookAppointment({
      name: patientName,
      phone: patientPhone,
      email: patientEmail,
      docId,
      slotDate: formatSlotDate(slotDate),
      slotTime,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    setSubmitting(false);
    if (booked) {
      setPatientName("");
      setPatientPhone("");
      setPatientEmail("");
      setSlotTime("");
    }
  };

  const preparePatientRoom = async (appointment) => {
    const patientAppUrl =
      import.meta.env.VITE_PATIENT_APP_URL ||
      (import.meta.env.DEV ? "http://localhost:5173" : "");
    if (!patientAppUrl) {
      toast.error(t("Set VITE_PATIENT_APP_URL to open the patient meeting screen."));
      return;
    }
    setPreparingRoom(appointment._id);
    const accessToken = await getPatientRoomToken(appointment._id);
    setPreparingRoom("");
    if (!accessToken) return;
    const base = patientAppUrl.replace(/\/+$/, "");
    setRoomLinks((current) => ({
      ...current,
      [appointment._id]: `${base}/meeting/${appointment._id}#access=${encodeURIComponent(accessToken)}`,
    }));
  };

  const updateReviewDraft = (appointmentId, field, value) => {
    setReviewDrafts((current) => ({
      ...current,
      [appointmentId]: {
        rating: "",
        comment: "",
        patientConsent: false,
        ...current[appointmentId],
        [field]: value,
      },
    }));
  };

  const saveReview = async (appointment) => {
    const draft = reviewDrafts[appointment._id] || {};
    const saved = await submitReview({
      appointmentId: appointment._id,
      rating: Number(draft.rating || 5),
      comment: draft.comment || "",
      patientConsent: draft.patientConsent === true,
    });
    if (saved) {
      setReviewDrafts((current) => {
        const next = { ...current };
        delete next[appointment._id];
        return next;
      });
    }
  };

  const moveAppointment = async (event) => {
    event.preventDefault();
    if (!moveDraft?.date || !moveDraft?.time) {
      toast.error(t("Choose an appointment date and time"));
      return;
    }
    setMoving(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/appointments/reschedule`,
        {
          appointmentId: moveDraft.appointmentId,
          slotDate: formatSlotDate(moveDraft.date),
          slotTime: moveDraft.time,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        { headers: { htoken: hToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        setMoveDraft(null);
        getDesk();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(error.response ? tm(error.response.data) : t("Booking needs a connection so the doctor's time is not double-booked."));
    } finally {
      setMoving(false);
    }
  };

  const logout = async () => {
    if (
      pendingCount > 0 &&
      !window.confirm(t("Some changes have not been sent yet and will be lost if you sign out. Sign out anyway?"))
    ) {
      return;
    }
    // Queued changes and the saved desk never outlive the sign-in.
    await clearDeviceData();
    // Revoke the server session; sign out locally even if the network fails.
    if (hToken) {
      axios
        .post(`${backendUrl}/api/hub-staff/logout`, {}, { headers: { htoken: hToken } })
        .catch(() => {});
    }
    setHToken("");
    window.location.assign("/hub-login");
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-5 sm:p-8">
      <header className="hms-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="hms-eyebrow">{t("Rural care hub")}</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">{hub?.name || t("Hub booking desk")}</h1>
          {hub && <p className="mt-1 text-sm text-slate-500">{hub.address?.line1}, {hub.address?.city} · {hub.phone}</p>}
          {staff && <p className="mt-1 text-xs text-slate-500">{staff.name} · {t(staffRoleLabels[staff.staffRole] || "Coordinator")}</p>}
        </div>
        <button className="rounded-full border border-slate-200 px-4 py-2 text-sm font-medium" onClick={logout} type="button">
          {t("Log out")}
        </button>
      </header>

      <div
        aria-live="polite"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm ${online ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}
      >
        <p>
          {online ? t("Connected") : t("No connection. Visit changes are saved on this device and sent later.")}
          {usingCachedDesk && deskSavedAt && ` ${t("Showing the desk saved at")} ${formatAppointmentDate({ scheduledAt: deskSavedAt }, language)}.`}
          {pendingCount > 0 && ` ${t("Changes waiting to be sent")}: ${pendingCount}.`}
          {!storageReady && ` ${t("This browser cannot save changes offline, so visit changes need a connection.")}`}
        </p>
        {pendingCount > 0 && online && (
          <button className="rounded-full border border-current px-3 py-1 text-xs font-semibold" disabled={syncing} onClick={flushQueue} type="button">
            {t(syncing ? "Sending..." : "Send now")}
          </button>
        )}
        {otherStaffQueue > 0 && (
          <p className="basis-full text-xs">
            {t("Changes saved on this device by another staff member cannot be sent with your sign-in")}: {otherStaffQueue}
          </p>
        )}
      </div>

      <nav aria-label={t("Hub desk sections")} className="flex flex-wrap gap-2">
        {[
          ["appointments", "Appointments"],
          ["equipment", "Equipment"],
          ["usage", "Usage"],
        ].map(([value, label]) => (
          <button
            aria-pressed={deskView === value}
            className={`rounded-full px-4 py-2 text-sm font-medium ${deskView === value ? "bg-primary text-white" : "border border-slate-200 bg-white text-slate-700"}`}
            key={value}
            onClick={() => setDeskView(value)}
            type="button"
          >
            {t(label)}
          </button>
        ))}
      </nav>

      {deskView === "equipment" && <HubEquipmentPanel backendUrl={backendUrl} hToken={hToken} online={online} />}
      {deskView === "usage" && (
        online ? (
          <HubUsagePanel headers={{ htoken: hToken }} ready={Boolean(hToken)} url={`${backendUrl}/api/hub-staff/utilization`} />
        ) : (
          <p className="hms-surface p-5 text-sm text-amber-900">{t("Usage needs a connection")}</p>
        )
      )}

      {deskView === "appointments" && (<>
      <section className="hms-surface p-5 sm:p-7">
        <p className="hms-eyebrow">{t("Phone and walk-in bookings")}</p>
        <h2 className="mt-1 text-xl font-semibold text-ink">{t("Book an appointment for a patient")}</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
          {t("Enter the patient's contact details and choose their exact doctor and appointment time. This does not create an online patient account.")}
        </p>
        <form className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={submitBooking}>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Patient name")}
            <input className="hms-control w-full" onChange={(event) => setPatientName(event.target.value)} required value={patientName} />
          </label>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Phone number")}
            <input className="hms-control w-full" onChange={(event) => setPatientPhone(event.target.value)} required type="tel" value={patientPhone} />
          </label>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Email (optional)")}
            <input className="hms-control w-full" onChange={(event) => setPatientEmail(event.target.value)} type="email" value={patientEmail} />
          </label>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Doctor")}
            <select className="hms-control w-full" onChange={(event) => setDocId(event.target.value)} required value={docId}>
              <option value="">{t("Select a doctor")}</option>
              {doctors.map((doctor) => <option key={doctor._id} value={doctor._id}>{doctor.name} · {t(doctor.speciality)}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Appointment date")}
            <input className="hms-control w-full" min={minDate} onChange={(event) => setSlotDate(event.target.value)} required type="date" value={slotDate} />
          </label>
          <label className="space-y-1 text-sm font-medium text-ink">
            {t("Appointment time")}
            <input className="hms-control w-full" max="23:30" onChange={(event) => setSlotTime(event.target.value)} required step="60" type="time" value={slotTime} />
          </label>
          {!online && <p className="text-xs text-amber-800 sm:col-span-2 lg:col-span-3">{t("Booking needs a connection so the doctor's time is not double-booked.")}</p>}
          <button className="hms-button-primary sm:col-span-2 lg:col-span-3 lg:justify-self-start" disabled={!online || submitting || loadingDoctors || !doctors.length} type="submit">
            {t(submitting ? "Booking..." : "Book for patient")}
          </button>
        </form>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="hms-eyebrow">{t("Appointments booked through this hub")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{t("Hub appointments")}</h2>
          </div>
          <button className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium" onClick={getDesk} type="button">
            {t("Refresh")}
          </button>
        </div>
        {appointments.length === 0 ? (
          <div className="hms-surface p-6 text-sm text-slate-500">{t("No hub appointments yet")}</div>
        ) : appointments.map((appointment) => (
          <article className="hms-surface flex flex-col gap-4 p-5 md:flex-row md:flex-wrap md:items-center md:justify-between" key={appointment._id}>
            <div className="min-w-0">
              <h3 className="font-semibold text-ink">{appointment.userData?.name} · {appointment.docData?.name}</h3>
              <p className="mt-1 text-sm text-slate-600">{appointment.patientContactPhone} · {formatAppointmentDate(appointment, language)}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-primary-light px-3 py-1 font-medium text-primary-dark">{t(appointment.approvalStatus || "Pending")}</span>
                <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">{t(appointment.paymentStatus || "Unpaid")}</span>
                {appointment.isCompleted && <span className="rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700">{t("Completed")}</span>}
                {appointment.cancelled && <span className="rounded-full bg-rose-50 px-3 py-1 font-medium text-rose-700">{t("Cancelled")}</span>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {appointment.approvalStatus === "approved" && !appointment.payment && !appointment.cancelled && !appointment.isCompleted && (
                <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium disabled:opacity-50" disabled={!online} onClick={() => recordCashPayment(appointment._id)} type="button">
                  {t("Record cash received")}
                </button>
              )}
              {appointment.approvalStatus === "approved" && appointment.payment && !appointment.cancelled && !appointment.isCompleted && !appointment.hubVisit?.discharge?.at && (
                roomLinks[appointment._id] ? (
                  <a className="hms-button-primary" href={roomLinks[appointment._id]} rel="noreferrer" target="_blank">
                    {t("Open patient consultation screen")}
                  </a>
                ) : (
                  <button className="hms-button-primary" disabled={!online || preparingRoom === appointment._id} onClick={() => preparePatientRoom(appointment)} type="button">
                    {t(preparingRoom === appointment._id ? "Preparing..." : "Prepare patient consultation")}
                  </button>
                )
              )}
              {!appointment.cancelled && !appointment.isCompleted && !appointment.hubVisit?.checkIn?.at && moveDraft?.appointmentId !== appointment._id && (
                <button
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium disabled:opacity-50"
                  disabled={!online}
                  onClick={() => setMoveDraft({ appointmentId: appointment._id, date: "", time: "" })}
                  type="button"
                >
                  {t("Move appointment")}
                </button>
              )}
            </div>
            {moveDraft?.appointmentId === appointment._id && (
              <form className="flex basis-full flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4" onSubmit={moveAppointment}>
                <p className="basis-full text-xs text-slate-500">
                  {t("Choose a new time with the same doctor. The doctor approves the new time again.")}
                </p>
                <label className="space-y-1 text-sm font-medium text-slate-600">
                  {t("New date")}
                  <input className="hms-control block" min={minDate} onChange={(event) => setMoveDraft((current) => ({ ...current, date: event.target.value }))} required type="date" value={moveDraft.date} />
                </label>
                <label className="space-y-1 text-sm font-medium text-slate-600">
                  {t("New time")}
                  <input className="hms-control block" max="23:30" onChange={(event) => setMoveDraft((current) => ({ ...current, time: event.target.value }))} required step="60" type="time" value={moveDraft.time} />
                </label>
                <button className="hms-button-primary" disabled={!online || moving} type="submit">
                  {t(moving ? "Saving..." : "Move appointment")}
                </button>
                <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium" onClick={() => setMoveDraft(null)} type="button">
                  {t("Cancel")}
                </button>
              </form>
            )}
            {!appointment.cancelled && (
              <div className="basis-full rounded-xl border border-slate-200 p-4">
                {online ? (
                  <HubDocumentsPanel
                    appointmentId={appointment._id}
                    backendUrl={backendUrl}
                    canUpload={!appointment.hubVisit?.discharge?.at}
                    headers={{ htoken: hToken }}
                    online={online}
                  />
                ) : (
                  <p className="text-xs text-slate-500">{t("Documents need a connection")}</p>
                )}
              </div>
            )}
            {!appointment.cancelled && (appointment.hubVisit || (appointment.approvalStatus === "approved" && !appointment.isCompleted)) && (
              <HubVisitPanel
                appointment={appointment}
                discardQueuedOp={discardQueuedOp}
                entries={myQueue}
                language={language}
                staffRole={staff?.staffRole}
                submitVisitOp={submitVisitOp}
                t={t}
                tm={tm}
              />
            )}
            {appointment.hubReview ? (
              <p className="basis-full rounded-xl bg-primary-light p-3 text-sm text-primary-dark">
                {t("Verified patient review")}: {appointment.hubReview.rating}/5
                {appointment.hubReview.comment ? ` · ${appointment.hubReview.comment}` : ""}
              </p>
            ) : appointment.isCompleted && !appointment.cancelled ? (
              <div className="basis-full rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="font-medium text-ink">{t("Record a verified hub review")}</p>
                <p className="mt-1 text-xs text-slate-500">{t("Only submit the patient's own feedback with their permission.")}</p>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <label className="space-y-1 text-sm font-medium text-slate-600">
                    {t("Rating")}
                    <select
                      className="hms-control block"
                      onChange={(event) => updateReviewDraft(appointment._id, "rating", event.target.value)}
                      value={reviewDrafts[appointment._id]?.rating || ""}
                    >
                      <option disabled value="">{t("Select rating")}</option>
                      {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating}/5</option>)}
                    </select>
                  </label>
                  <label className="min-w-[220px] flex-1 space-y-1 text-sm font-medium text-slate-600">
                    {t("Patient feedback (optional)")}
                    <input
                      className="hms-control w-full"
                      maxLength={500}
                      onChange={(event) => updateReviewDraft(appointment._id, "comment", event.target.value)}
                      value={reviewDrafts[appointment._id]?.comment || ""}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      checked={reviewDrafts[appointment._id]?.patientConsent || false}
                      onChange={(event) => updateReviewDraft(appointment._id, "patientConsent", event.target.checked)}
                      type="checkbox"
                    />
                    {t("The patient agrees to share this review")}
                  </label>
                  <button
                    className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark disabled:opacity-50"
                    disabled={
                      !reviewDrafts[appointment._id]?.patientConsent ||
                      !reviewDrafts[appointment._id]?.rating
                    }
                    onClick={() => saveReview(appointment)}
                    type="button"
                  >
                    {t("Submit review")}
                  </button>
                </div>
              </div>
            ) : null}
          </article>
        ))}
      </section>
      </>)}
      <p className="text-xs leading-5 text-slate-500">
        {t("Only mark cash as received after the patient has actually paid at the hub. Online payment is not processed here.")}
      </p>
      <p className="text-center text-xs text-slate-400">
        <Link to="/hub-login">{t("Hub staff login")}</Link>
      </p>
    </main>
  );
};

export default HubStaffDesk;
