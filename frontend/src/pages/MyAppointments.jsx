import { useCallback, useContext, useEffect, useState } from "react";
import { AppContext } from "../context/AppContext.jsx";
import { toast } from "react-toastify";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { CalendarCheck } from "lucide-react";
import { getMeetingWindowStatus } from "../utils/doctorMatching.js";
import { useLanguage } from "../i18n.jsx";
import ReviewDoctorForm from "../components/ReviewDoctorForm.jsx";
import OnlinePaymentDialog from "../components/OnlinePaymentDialog.jsx";
import usePaymentOptions from "../utils/usePaymentOptions.js";

const visitTypeLabels = {
  video: "Video visit",
  audio: "Audio visit",
  clinic: "In-clinic visit",
};

const MyAppointments = () => {
  const { t, language, tm } = useLanguage();
  const { token, backendUrl, getDoctorsData } = useContext(AppContext);
  const [appointments, setAppointments] = useState([]);
  const [reviewedIds, setReviewedIds] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [checkoutAppointment, setCheckoutAppointment] = useState(null);
  const paymentOptions = usePaymentOptions(backendUrl);
  const [cancelCutoffHours, setCancelCutoffHours] = useState(2);
  const navigate = useNavigate();
  const slotDateFormat = (slotDate) => {
    const [day, month, year] = slotDate.split("_").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(
      language === "ur" ? "ur-PK" : "en-PK",
      { day: "numeric", month: "short", year: "numeric" }
    );
  };

  const getUsersAppointments = useCallback(async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/user/appointments", {
        headers: { token },
      });
      if (data.success) {
        setAppointments(data.appointments.reverse());
        setReviewedIds(data.reviewedAppointmentIds || []);
        if (Number.isFinite(data.policy?.cancelCutoffHours)) {
          setCancelCutoffHours(data.policy.cancelCutoffHours);
        }
      }
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  }, [backendUrl, token, t]);

  const cancelAppointment = async (appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/cancel-appointment",
        { appointmentId },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        getUsersAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  // Phase 4B: a paid online visit whose time passed and whose meeting join
  // record shows the doctor never joined (the server checks the same).
  const canReportDoctorNoShow = (item) =>
    !item.cancelled &&
    !item.isCompleted &&
    !item.noShow?.party &&
    item.consultationType !== "clinic" &&
    item.approvalStatus === "approved" &&
    item.payment &&
    !item.attendance?.doctorJoinedAt &&
    item.scheduledAt &&
    now >= new Date(item.scheduledAt).getTime() + 30 * 60 * 1000;

  const reportDoctorNoShow = async (appointmentId) => {
    if (!window.confirm(t("Report that the doctor did not join this visit?"))) return;
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/report-doctor-no-show",
        { appointmentId },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        getUsersAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || error));
    }
  };

  const deferPayment = async (appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/payment/defer",
        { appointmentId },
        { headers: { token } }
      );
      if (data.success) {
        await getUsersAppointments();
        toast.success(tm(data));
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  useEffect(() => {
    if (token) {
      getUsersAppointments();
      getDoctorsData();
    }
  }, [token, getDoctorsData, getUsersAppointments]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (token) getUsersAppointments();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [token, getUsersAppointments]);
  return (
    <main className="pb-16">
      <section className="mb-6 rounded-3xl bg-gradient-to-r from-primary-light to-white px-6 py-8 sm:px-9">
        <p className="hms-eyebrow">{t("Your care, in one place")}</p>
        <h1 className="hms-section-title mt-1">{t("My appointments")}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          {t("Check your appointment status, complete payment after approval, and join your video visit when it’s time.")}
        </p>
      </section>
      {checkoutAppointment && (
        <OnlinePaymentDialog
          onClose={() => setCheckoutAppointment(null)}
          onPaid={() => {
            setCheckoutAppointment(null);
            getUsersAppointments();
          }}
          purpose="appointment"
          targetId={checkoutAppointment._id}
          title="Appointment payment"
        />
      )}
      <div>
        {appointments.length !== 0 ? (
          <div className="space-y-4">
          {appointments.map((item) => {
            // Phase 4A: visit type, no-shows and the cancellation cutoff.
            const isClinic = item.consultationType === "clinic";
            const active = !item.cancelled && !item.isCompleted && !item.noShow?.party;
            const tooLateToCancel =
              item.approvalStatus === "approved" &&
              item.scheduledAt &&
              new Date(item.scheduledAt).getTime() <= now + cancelCutoffHours * 60 * 60 * 1000;
            return (
            <div
              className="hms-surface grid gap-5 p-4 sm:grid-cols-[130px_minmax(0,1fr)_220px] sm:p-5"
              key={item._id}
            >
              <div className="overflow-hidden rounded-2xl bg-primary-light">
                <img
                  className="aspect-square w-full object-cover object-top"
                  src={item.docData.image}
                  alt={item.docData.name}
                />
              </div>
              <div className="min-w-0 text-sm text-slate-500">
                <p className="text-lg font-semibold text-ink">
                  {item.docData.name}
                </p>
                <p className="mt-0.5 text-primary-dark">{item.docData.speciality}</p>
                {item.patientProfile?.kind === "dependent" && (
                  <p className="mt-1 text-xs font-medium text-slate-600">
                    {t("For")}: {item.patientProfile.name} ({item.patientProfile.relationship})
                  </p>
                )}
                {item.rescheduleCount > 0 && (
                  <p className="mt-1 text-xs text-slate-400">
                    {t("Rescheduled")} {item.rescheduleCount}/3
                  </p>
                )}
                <p className="mt-2 flex flex-wrap gap-1 text-xs">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                    {t(visitTypeLabels[item.consultationType] || visitTypeLabels.video)}
                  </span>
                  {item.followUpOf && (
                    <span className="rounded-full bg-primary-light px-2 py-0.5 text-primary-dark">
                      {t("Follow-up")}
                    </span>
                  )}
                  {item.isInstant && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                      {t("Instant")}
                    </span>
                  )}
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      {t("Appointment")}
                    </p>
                    <p className="mt-1 font-medium text-slate-700">
                      {slotDateFormat(item.slotDate)} · {item.slotTime}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      {t("Consultation fee")}
                    </p>
                    <p className="mt-1 font-semibold text-ink">
                      PKR {item.amount}
                    </p>
                  </div>
                </div>
                {item.docData.address?.line1 && (
                  <p className="mt-3 text-xs leading-5 text-slate-500">
                    {isClinic && (
                      <span className="font-medium text-slate-700">{t("Visit the clinic at")}: </span>
                    )}
                    {item.docData.address.line1}
                    {item.docData.address.line2
                      ? `, ${item.docData.address.line2}`
                      : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-col justify-center gap-2 border-t border-slate-100 pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                {item.cancelled && !item.isCompleted && (
                  <button className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                    {item.approvalStatus === "rejected"
                      ? t("Appointment Declined")
                      : t("Appointment Cancelled")}
                  </button>
                )}
                {item.noShow?.party && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-sm font-medium text-amber-800">
                    {item.noShow.party === "doctor"
                      ? t("You reported that the doctor did not join. Refunds are not handled online yet; contact the clinic.")
                      : t("The doctor recorded that you did not attend")}
                  </p>
                )}
                {canReportDoctorNoShow(item) && (
                  <button
                    type="button"
                    onClick={() => reportDoctorNoShow(item._id)}
                    className="rounded-xl border border-amber-200 px-3 py-2 text-sm font-medium text-amber-800 transition hover:bg-amber-50"
                  >
                    {t("The doctor did not join")}
                  </button>
                )}
                {active &&
                  (item.approvalStatus || "pending") === "pending" && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-sm font-medium text-amber-800">
                      {t("Waiting for doctor approval")}
                    </div>
                  )}
                {active &&
                  (item.approvalStatus || "approved") === "approved" &&
                  item.payment && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-sm font-semibold text-emerald-800">
                    {t("Payment complete")}
                  </div>
                )}
                {active &&
                  (item.approvalStatus || "approved") === "approved" &&
                  !item.payment &&
                  (!item.scheduledAt ||
                    new Date(item.scheduledAt).getTime() > now) && (
                    <>
                      {paymentOptions.available ? (
                        <button
                          onClick={() => setCheckoutAppointment(item)}
                          className="hms-button-primary w-full"
                          type="button"
                        >
                          {paymentOptions.provider?.isTest ? t("Pay online (test)") : t("Pay online")}
                        </button>
                      ) : paymentOptions.loaded ? (
                        <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-500">
                          {t("Online payment is not available yet")}
                        </p>
                      ) : null}
                      {item.isInstant ? null : item.paymentStatus !== "deferred" ? (
                        <button
                          onClick={() => deferPayment(item._id)}
                          className="hms-button-secondary w-full"
                          type="button"
                        >
                          {isClinic ? t("Pay at the clinic") : t("Pay later")}
                        </button>
                      ) : (
                        <p className="sm:min-w-48 rounded border bg-amber-50 py-2 text-center text-sm text-amber-800">
                          {isClinic
                            ? t("You will pay at the clinic")
                            : t("Payment deferred · pay before joining")}
                        </p>
                      )}
                    </>
                  )}
                {active &&
                  item.approvalStatus === "approved" &&
                  !item.payment &&
                  !(isClinic && item.paymentStatus === "deferred") &&
                  item.scheduledAt &&
                  new Date(item.scheduledAt).getTime() <= now && (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-center text-sm text-rose-700">
                      {t("Appointment time passed; contact the clinic")}
                    </p>
                  )}
                {active &&
                  !item.payment &&
                  item.approvalStatus !== "rejected" &&
                  (tooLateToCancel ? (
                    item.scheduledAt &&
                    new Date(item.scheduledAt).getTime() > now && (
                      <p className="text-center text-xs leading-5 text-slate-500">
                        {t("Online cancellation closes")} {cancelCutoffHours}{" "}
                        {t("hours before the visit. Contact the doctor or clinic.")}
                      </p>
                    )
                  ) : (
                    <button
                      onClick={() => cancelAppointment(item._id)}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      {t("Cancel Appointment")}
                    </button>
                  ))}
                {active &&
                  !item.meetingEndedAt &&
                  item.bookingSource !== "hub" &&
                  !item.isInstant &&
                  (item.rescheduleCount || 0) < 3 &&
                  item.scheduledAt &&
                  new Date(item.scheduledAt).getTime() > now && (
                    <Link
                      className="rounded-xl border border-slate-200 px-3 py-2 text-center text-sm font-medium text-slate-600 transition hover:border-primary/40 hover:text-primary-dark"
                      to={`/appointment/${item.docId}?reschedule=${item._id}`}
                    >
                      {t("Reschedule")}
                    </Link>
                  )}
                {item.isCompleted && (
                  <button className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
                    {t("Appointment Completed")}
                  </button>
                )}
                {item.isCompleted && !item.cancelled && !reviewedIds.includes(item._id) && (
                  <ReviewDoctorForm appointmentId={item._id} onDone={getUsersAppointments} />
                )}
                {item.meetingEndedAt && !item.isCompleted && !item.cancelled && (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-medium text-slate-700">
                    {t("Visit ended")}
                  </p>
                )}
                {(item.isCompleted || item.cancelled || item.meetingEndedAt) && (
                  <Link
                    className="hms-button-secondary w-full text-center"
                    to={`/my-appointments/${item._id}/history`}
                  >
                    {t("View visit conversation")}
                  </Link>
                )}
                {(item.isCompleted || item.meetingEndedAt) && !item.cancelled && (
                  <Link
                    className="hms-button-secondary w-full text-center"
                    to={`/my-appointments/${item._id}/care-record`}
                  >
                    {t("Prescription / lab referral")}
                  </Link>
                )}
                {/* Phase A6: the assistant helps write questions; the patient chooses what it may see. */}
                {active &&
                  !item.meetingEndedAt &&
                  (item.approvalStatus || "approved") !== "rejected" &&
                  (!item.scheduledAt || new Date(item.scheduledAt).getTime() > now - 30 * 60 * 1000) && (
                    <Link
                      className="rounded-xl border border-slate-200 px-3 py-2 text-center text-sm font-medium text-slate-600 transition hover:border-primary/40 hover:text-primary-dark"
                      to="/assistant?prepare=visit"
                    >
                      {t("Prepare questions with the assistant")}
                    </Link>
                  )}
                {!item.cancelled && (item.approvalStatus || "approved") !== "rejected" && (
                  <Link
                    className="rounded-xl border border-slate-200 px-3 py-2 text-center text-sm font-medium text-slate-600 transition hover:border-primary/40 hover:text-primary-dark"
                    to={`/my-appointments/${item._id}/share-records`}
                  >
                    {t("Share earlier records")}
                  </Link>
                )}
                {active &&
                  (item.approvalStatus || "approved") === "approved" &&
                  item.payment && (
                    <div className="text-center sm:min-w-48 text-sm">
                      {isClinic ? (
                        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs leading-5 text-slate-600">
                          {t("In-clinic visit: please arrive a few minutes early.")}
                        </p>
                      ) : item.meetingEndedAt ? (
                        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs leading-5 text-slate-600">
                          {t("This visit has ended. You can no longer rejoin.")}
                        </p>
                      ) : getMeetingWindowStatus(item, now) === "open" ? (
                        <Link
                          to={`/meeting/${item._id}`}
                          className="hms-button-primary w-full"
                        >
                          {item.consultationType === "audio"
                            ? t("Join audio visit")
                            : t("Join video visit")}
                        </Link>
                      ) : (
                        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs leading-5 text-slate-600">
                          {getMeetingWindowStatus(item, now) === "upcoming"
                            ? t("Meeting opens 10 minutes before start")
                            : t("Meeting window closed")}
                        </p>
                      )}
                    </div>
                  )}
              </div>
            </div>
            );
          })}
          </div>
        ) : (
          <div className="hms-surface flex flex-col items-center px-6 py-14 text-center">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-light text-primary">
              <CalendarCheck aria-hidden="true" className="h-6 w-6" />
            </span>
            <h2 className="text-lg font-semibold text-ink">
              {t("No appointments yet")}
            </h2>
            <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
              {t("When you book a visit, its approval, payment, and meeting details will show up here.")}
            </p>
            <button
              className="hms-button-primary mt-5"
              onClick={() => navigate("/doctors")}
              type="button"
            >
              {t("Find a doctor")}
            </button>
          </div>
        )}
      </div>
    </main>
  );
};

export default MyAppointments;
