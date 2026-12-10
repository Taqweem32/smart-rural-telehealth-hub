import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { assets } from "../assets/assets.js";
import RelatedDoctors from "../components/RelatedDoctors.jsx";
import { toast } from "react-toastify";
import { Loader2 } from "lucide-react";
import axios from "axios";
import {
  getAppointmentDates,
  getIsoDateFromSlotDate,
  getSlotDateKey,
  normalizeAppointmentTime,
} from "../utils/doctorMatching.js";
import { useLanguage } from "../i18n.jsx";
import { CredentialBadge, RatingSummary } from "../components/DoctorTrust.jsx";
import DoctorReviews from "../components/DoctorReviews.jsx";

const visitTypeLabels = {
  video: "Video visit",
  audio: "Audio visit",
  clinic: "In-clinic visit",
};

const Appointments = () => {
  const { t, language, tm } = useLanguage();
  const [docInfo, setDocInfo] = useState(null);
  const [isBooking, setIsBooking] = useState(false);
  const { docId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { doctors, doctorsLoading, currencySymbol, backendUrl, token, getDoctorsData, userData } =
    useContext(AppContext);
  // ?reschedule=<appointmentId> reuses this page to pick a new time.
  const rescheduleId = searchParams.get("reschedule");
  // "" = the account holder; otherwise a family member's id.
  const [dependentId, setDependentId] = useState("");
  const familyMembers = userData?.dependents || [];
  const appointmentDates = useMemo(() => getAppointmentDates(), []);
  const [selectedDate, setSelectedDate] = useState(
    appointmentDates[0].isoDate
  );
  const [slotTime, setSlotTime] = useState("");
  // Phase 4A: doctors with working hours offer fixed 30-minute slots in their
  // own time zone; doctors without hours keep the free time picker above.
  const followUpOf = rescheduleId ? null : searchParams.get("followUpOf");
  const [availability, setAvailability] = useState(null);
  const [consultationType, setConsultationType] = useState("video");
  const [scheduleDate, setScheduleDate] = useState("");
  const [slotChoice, setSlotChoice] = useState(null);
  const browserZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return "UTC";
    }
  }, []);
  const locale = language === "ur" ? "ur-PK" : "en-PK";

  const loadAvailability = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/doctor/availability/${docId}?days=${appointmentDates.length}`
      );
      setAvailability(data.success ? data : null);
    } catch (error) {
      console.error(error);
      setAvailability(null);
    }
  }, [appointmentDates.length, backendUrl, docId]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  const scheduleSet = Boolean(availability?.scheduleSet);
  const offeredTypes = useMemo(
    () => availability?.consultationTypes || docInfo?.consultationTypes || ["video"],
    [availability, docInfo]
  );
  useEffect(() => {
    if (!offeredTypes.includes(consultationType)) setConsultationType(offeredTypes[0]);
  }, [consultationType, offeredTypes]);

  const slotsByDate = useMemo(() => {
    const groups = new Map();
    for (const slot of availability?.slots || []) {
      groups.set(slot.date, [...(groups.get(slot.date) || []), slot]);
    }
    return groups;
  }, [availability]);
  useEffect(() => {
    if (!scheduleSet) return;
    const dates = [...slotsByDate.keys()];
    const requested = searchParams.get("slotDate");
    const requestedIso = requested ? getIsoDateFromSlotDate(requested) : "";
    setScheduleDate((current) =>
      slotsByDate.has(current)
        ? current
        : slotsByDate.has(requestedIso)
          ? requestedIso
          : dates[0] || ""
    );
  }, [scheduleSet, searchParams, slotsByDate]);

  const fetchDocInfo = useCallback(() => {
    const doctorInfo = doctors.find((doc) => doc._id === docId);
    setDocInfo(doctorInfo);
  }, [doctors, docId]);

  const bookAppointment = async () => {
    try {
      if (!token) {
        toast.warn(t("Login to book Appointment"));
        return navigate("/login");
      }

      if (scheduleSet ? !slotChoice : !selectedDate || !slotTime) {
        toast.warn(t("Select an appointment date and time"));
        return;
      }

      setIsBooking(true);
      // Slots are expressed in the doctor's time zone; free times in the
      // patient's own.
      const timeChoice = scheduleSet
        ? {
            slotDate: slotChoice.slotDate,
            slotTime: slotChoice.slotTime,
            timeZone: availability.timeZone,
          }
        : {
            slotDate: getSlotDateKey(selectedDate),
            slotTime,
            timeZone: browserZone,
          };
      const { data } = rescheduleId
        ? await axios.post(
            backendUrl + "/api/user/reschedule-appointment",
            { appointmentId: rescheduleId, ...timeChoice },
            { headers: { token } }
          )
        : await axios.post(
            backendUrl + "/api/user/book-appointment",
            {
              docId,
              ...timeChoice,
              consultationType,
              ...(dependentId ? { dependentId } : {}),
              ...(followUpOf ? { followUpOf } : {}),
            },
            { headers: { token } }
          );

      if (data.success) {
        toast.success(tm(data));
        getDoctorsData();
        navigate("/my-appointments");
      } else {
        toast.error(tm(data));
        setSlotChoice(null);
        loadAvailability();
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setIsBooking(false);
    }
  };

  // Phase 4B: a visit that starts now, with a doctor who has instant visits on.
  const bookInstant = async () => {
    if (!token) {
      toast.warn(t("Login to book Appointment"));
      return navigate("/login");
    }
    const onlineTypes = offeredTypes.filter((type) => type !== "clinic");
    const type = onlineTypes.includes(consultationType) ? consultationType : onlineTypes[0] || "video";
    setIsBooking(true);
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/instant-consultation",
        { docId, consultationType: type, ...(dependentId ? { dependentId } : {}) },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        navigate("/my-appointments");
      } else {
        toast.error(tm(data));
        loadAvailability();
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || error));
      loadAvailability();
    } finally {
      setIsBooking(false);
    }
  };

  useEffect(() => {
    fetchDocInfo();
  }, [fetchDocInfo]);

  useEffect(() => {
    const requestedDate = searchParams.get("slotDate");
    const requestedTime = searchParams.get("slotTime");
    if (requestedDate) {
      const isoDate = getIsoDateFromSlotDate(requestedDate);
      if (appointmentDates.some((date) => date.isoDate === isoDate)) {
        setSelectedDate(isoDate);
      }
    }
    if (requestedTime) {
      const normalizedTime = normalizeAppointmentTime(requestedTime);
      if (normalizedTime) setSlotTime(normalizedTime);
    }
  }, [appointmentDates, searchParams]);

  return (
    docInfo ? (
      <main className="pb-16">
        {/* Doctor Details */}
        <section className="grid gap-5 md:grid-cols-[minmax(220px,300px)_1fr]">
          <div className="overflow-hidden rounded-3xl bg-primary-light">
            <img
              className="h-full max-h-[360px] w-full object-cover object-top"
              src={docInfo.image}
              alt={docInfo.name}
            />
          </div>

          <div className="hms-surface p-6 sm:p-8">
            {/* DocInfo : Name, Degree, Experience */}
            <p className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {docInfo.name}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <p>
                {docInfo.degree} - {docInfo.speciality}
              </p>
              <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-medium text-primary-dark">
                {docInfo.experience}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <CredentialBadge doctor={docInfo} />
              <RatingSummary rating={docInfo.rating} />
            </div>
            {(docInfo.qualifications?.length > 0 || docInfo.subSpecialities?.length > 0) && (
              <div className="mt-4 text-sm text-slate-600">
                {docInfo.qualifications?.length > 0 && (
                  <p>
                    <span className="font-medium text-ink">{t("Qualifications")}: </span>
                    {docInfo.qualifications
                      .map((item) =>
                        [item.degree, item.institution, item.year].filter(Boolean).join(", ")
                      )
                      .join(" · ")}
                  </p>
                )}
                {docInfo.subSpecialities?.length > 0 && (
                  <p className="mt-1">
                    <span className="font-medium text-ink">{t("Special interests")}: </span>
                    {docInfo.subSpecialities.join(", ")}
                  </p>
                )}
              </div>
            )}

            {/* Docinfo About */}
            <div className="mt-6">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                {t("About this doctor")} <img className="h-4 w-4" src={assets.info_icon} alt="" />
              </p>
              <p className="mt-2 max-w-[700px] text-sm leading-6 text-slate-500">
                {docInfo.about}
              </p>
            </div>

            {/* Appointment Fees */}
            <p className="mt-6 border-t border-slate-100 pt-4 text-sm text-slate-500">
              {t("Consultation fee")}{" "}
              <span className="ml-2 text-lg font-semibold text-ink">
                {currencySymbol} {docInfo.fee}
              </span>
            </p>
          </div>
        </section>

        {/* Booking Slots */}
        <section className="hms-surface mt-6 p-5 sm:p-7">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="hms-eyebrow">
                {t(rescheduleId ? "Reschedule your appointment" : "Request an appointment")}
              </p>
              <h2 className="mt-1 text-xl font-semibold text-ink">
                {t(rescheduleId ? "Choose a new date and time" : "Choose your date and time")}
              </h2>
              {rescheduleId && (
                <p className="mt-1 text-sm text-slate-500">
                  {t("The doctor will need to approve the new time. Any payment you made stays with this appointment.")}
                </p>
              )}
            </div>
            <p className="text-sm text-slate-500">
              {scheduleSet && availability.timeZone !== browserZone
                ? `${t("Times shown in the doctor's time zone")} (${availability.timeZone})`
                : t("Times shown in your local timezone")}
            </p>
          </div>
          {followUpOf && (
            <p className="mt-4 rounded-xl border border-primary/20 bg-primary-light/60 px-4 py-3 text-sm text-primary-dark">
              {t("You are booking a follow-up visit with this doctor.")}
            </p>
          )}
          {!rescheduleId && !followUpOf && availability?.instant?.available && (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-emerald-900">
                <p className="font-semibold">{t("This doctor can see you now")}</p>
                <p className="mt-0.5">
                  {t("Book an online visit that starts in about a minute. Pay, then join the doctor.")}
                </p>
                {consultationType === "clinic" && (
                  <p className="mt-0.5 text-xs">{t("Instant visits are online, not at the clinic.")}</p>
                )}
              </div>
              <button
                type="button"
                onClick={bookInstant}
                disabled={isBooking}
                className="hms-button-primary shrink-0 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60"
              >
                {isBooking ? t("Booking...") : t("See the doctor now")}
              </button>
            </div>
          )}
          {!rescheduleId && (
            <fieldset className="mt-5">
              <legend className="text-sm font-medium text-ink">{t("Type of visit")}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {offeredTypes.map((type) => (
                  <label
                    key={type}
                    className={`cursor-pointer rounded-full border px-4 py-2 text-sm transition ${
                      consultationType === type
                        ? "border-primary bg-primary text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-primary/40"
                    }`}
                  >
                    <input
                      type="radio"
                      name="consultation-type"
                      className="sr-only"
                      value={type}
                      checked={consultationType === type}
                      onChange={() => setConsultationType(type)}
                    />
                    {t(visitTypeLabels[type])}
                  </label>
                ))}
              </div>
              {consultationType === "clinic" && docInfo.address && (
                <p className="mt-2 text-sm text-slate-500">
                  {t("Visit the clinic at")}: {[docInfo.address.line1, docInfo.address.line2].filter(Boolean).join(", ")}
                </p>
              )}
              {consultationType === "audio" && (
                <p className="mt-2 text-sm text-slate-500">
                  {t("A voice-only call. Your camera stays off.")}
                </p>
              )}
            </fieldset>
          )}
          {scheduleSet ? (
            slotsByDate.size === 0 ? (
              <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {t("No free times in the next few weeks. Please choose another doctor or check again later.")}
              </p>
            ) : (
              <>
                <div className="mt-5 flex w-full items-center gap-2.5 overflow-x-auto pb-2">
                  {[...slotsByDate.keys()].map((isoDate) => {
                    const [year, month, day] = isoDate.split("-").map(Number);
                    const date = new Date(year, month - 1, day);
                    return (
                      <button
                        type="button"
                        aria-pressed={scheduleDate === isoDate}
                        className={`min-w-[4.5rem] rounded-2xl px-3 py-3 text-center transition ${
                          scheduleDate === isoDate
                            ? "bg-primary text-white shadow-md shadow-primary/20"
                            : "border border-slate-200 bg-white text-slate-600 hover:border-primary/40"
                        }`}
                        onClick={() => {
                          setScheduleDate(isoDate);
                          setSlotChoice(null);
                        }}
                        key={isoDate}
                      >
                        <span className="block text-xs opacity-75">
                          {date.toLocaleDateString(locale, { weekday: "short" })}
                        </span>
                        <span className="mt-0.5 block text-lg font-semibold">{day}</span>
                        <span className="block text-[11px] opacity-75">
                          {date.toLocaleDateString(locale, { month: "short" })}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t("Appointment time")}>
                  {(slotsByDate.get(scheduleDate) || []).map((slot) => {
                    const chosen =
                      slotChoice?.slotDate === slot.slotDate && slotChoice?.slotTime === slot.slotTime;
                    return (
                      <button
                        type="button"
                        key={slot.slotTime}
                        aria-pressed={chosen}
                        onClick={() => setSlotChoice(slot)}
                        className={`rounded-full px-4 py-2 text-sm transition ${
                          chosen
                            ? "bg-primary text-white"
                            : "border border-slate-200 bg-white text-slate-700 hover:border-primary/40"
                        }`}
                      >
                        {slot.slotTime}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  {t("Each appointment lasts 30 minutes. Only free times inside the doctor's working hours are shown.")}
                </p>
              </>
            )
          ) : (
          <>
          <div className="mt-5 flex w-full items-center gap-2.5 overflow-x-auto pb-2">
            {appointmentDates.map(({ date, isoDate }) => (
              <button
                type="button"
                aria-pressed={selectedDate === isoDate}
                className={`min-w-[4.5rem] rounded-2xl px-3 py-3 text-center transition ${
                  selectedDate === isoDate
                    ? "bg-primary text-white shadow-md shadow-primary/20"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-primary/40"
                }`}
                onClick={() => setSelectedDate(isoDate)}
                key={isoDate}
              >
                <span className="block text-xs opacity-75">
                  {date.toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { weekday: "short" })}
                </span>
                <span className="mt-0.5 block text-lg font-semibold">
                  {date.getDate()}
                </span>
              </button>
            ))}
          </div>
          <div className="mt-5 max-w-xl">
            <label className="flex flex-col gap-2 text-sm font-medium text-ink">
              {t("Appointment time")}
              <input
                type="time"
                value={slotTime}
                onChange={(event) => setSlotTime(event.target.value)}
                min={
                  selectedDate === appointmentDates[0].isoDate
                    ? `${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`
                    : undefined
                }
                max="23:30"
                step="60"
                required
                className="hms-control max-w-xs"
              />
            </label>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              {t("Select any minute. Each appointment lasts 30 minutes, must end before midnight, and cannot overlap another booking.")}
            </p>
            {availability?.daysOff?.length > 0 && (
              <p className="mt-1 text-xs leading-5 text-amber-700">
                {t("The doctor is not available on")}: {availability.daysOff.join(", ")}
              </p>
            )}
          </div>
          </>
          )}
          {!rescheduleId && token && familyMembers.length > 0 && (
            <label className="mt-5 flex max-w-xl flex-col gap-2 text-sm font-medium text-ink">
              {t("Who is this visit for?")}
              <select
                className="hms-control max-w-xs"
                value={dependentId}
                onChange={(event) => setDependentId(event.target.value)}
              >
                <option value="">{t("Myself")}</option>
                {familyMembers.map((member) => (
                  <option key={member._id} value={member._id}>
                    {member.name} ({member.relationship})
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            onClick={bookAppointment}
            disabled={isBooking}
            className="hms-button-primary mt-6"
          >
            {isBooking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t("Booking...")}
              </>
            ) : (
              t(rescheduleId ? "Confirm new time" : "Book an Appointment")
            )}
          </button>
        </section>

        <DoctorReviews docId={docId} />

        {/* Listing Related Doctor */}
        <RelatedDoctors docId={docId} speciality={docInfo.speciality} />
      </main>
    ) : doctorsLoading ? (
      <main aria-label="Loading doctor profile" className="grid gap-5 py-8 md:grid-cols-[280px_1fr]" role="status">
        <div className="aspect-[4/3] animate-pulse rounded-3xl bg-slate-200" />
        <div className="hms-surface animate-pulse p-8">
          <div className="h-6 w-1/2 rounded bg-slate-200" />
          <div className="mt-4 h-4 w-1/3 rounded bg-slate-100" />
          <div className="mt-10 h-4 w-2/3 rounded bg-slate-100" />
          <span className="sr-only">Loading doctor profile</span>
        </div>
      </main>
    ) : (
      <main className="hms-surface my-12 px-6 py-12 text-center">
        <h1 className="hms-section-title">Doctor profile not found</h1>
        <p className="mt-2 text-sm text-slate-500">
          This doctor may no longer be listed. Browse the available profiles
          and choose another doctor.
        </p>
        <button
          className="hms-button-primary mt-5"
          onClick={() => navigate("/doctors")}
          type="button"
        >
          Browse doctors
        </button>
      </main>
    )
  );
};

export default Appointments;
