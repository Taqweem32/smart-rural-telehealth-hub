import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

const CareRecord = () => {
  const { t, language, tm } = useLanguage();
  const { appointmentId } = useParams();
  const { backendUrl, token } = useContext(AppContext);
  const [record, setRecord] = useState(null);
  const [appointment, setAppointment] = useState(null);
  const [providers, setProviders] = useState([]);
  const [providerType, setProviderType] = useState("pharmacy");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [providerError, setProviderError] = useState("");

  const loadCareRecord = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/user/clinical-record/${appointmentId}`,
        { headers: { token } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      setRecord(data.record);
      if (!data.record) {
        toast.info(t("No prescription or lab referral has been added for this visit."));
      }
      const appointmentsResponse = await axios.get(
        `${backendUrl}/api/user/appointments`,
        { headers: { token } }
      );
      if (appointmentsResponse.data.success) {
        setAppointment(
          appointmentsResponse.data.appointments.find(
            (item) => item._id === appointmentId
          ) || null
        );
      }
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  }, [appointmentId, backendUrl, t, token, tm]);

  const loadProviders = useCallback(async () => {
    setProviderError("");
    try {
      const params = new URLSearchParams({ type: providerType });
      if (search.trim()) params.set("search", search.trim());
      if (location) {
        params.set("latitude", String(location.latitude));
        params.set("longitude", String(location.longitude));
      }
      const { data } = await axios.get(
        `${backendUrl}/api/service-providers/list?${params.toString()}`
      );
      if (!data.success) {
        setProviderError(tm(data));
        return;
      }
      setProviders(data.providers);
    } catch (error) {
      console.error(error);
      setProviderError(t(error.response?.data?.message || error.message));
    }
  }, [backendUrl, location, providerType, search, t, tm]);

  useEffect(() => {
    if (appointmentId && token) loadCareRecord();
    else setLoading(false);
  }, [appointmentId, loadCareRecord, token]);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const requestLocation = () => {
    if (!navigator.geolocation) {
      toast.error(t("Location is not available in this browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        setLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
        }),
      (error) => {
        console.warn("Patient location was not available:", error.message);
        toast.error(t("Location was not shared. Search by city or district instead."));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const printRecord = () => {
    if (!record) return;
    window.print();
  };

  if (loading) {
    return <main className="py-12 text-center">{t("Loading visit record...")}</main>;
  }

  const visitDate = appointment?.slotDate
    ? (() => {
        const [day, month, year] = appointment.slotDate.split("_").map(Number);
        return new Date(year, month - 1, day).toLocaleDateString(
          language === "ur" ? "ur-PK" : "en-PK",
          {
        year: "numeric",
        month: "short",
        day: "numeric",
          }
        );
      })()
    : "";
  const directionsUrl = (provider) =>
    `https://www.google.com/maps/search/?api=1&query=${provider.location.latitude},${provider.location.longitude}`;

  return (
    <main className="pb-16">
      <div className="print:hidden">
        <Link
          className="mb-5 inline-flex text-sm font-medium text-primary hover:underline"
          to="/my-appointments"
        >
          {t("Back to my appointments")}
        </Link>
      </div>
      {appointmentId && (
        <section id="care-record-print" className="hms-surface p-5 sm:p-8">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <p className="hms-eyebrow">{t("Your visit record")}</p>
              <h1 className="hms-section-title mt-1">
                {t("Prescription and lab referral")}
              </h1>
              {appointment && (
                <div className="mt-2 space-y-1 text-sm text-slate-600">
                  <p>
                    {t("Patient")}:{" "}
                    {appointment.patientProfile?.kind === "dependent"
                      ? `${appointment.patientProfile.name} (${appointment.patientProfile.relationship})`
                      : appointment.userData.name}
                  </p>
                  <p>{t("Doctor")}: {appointment.docData.name}</p>
                  <p>{t("Appointment")}: {visitDate} · {appointment.slotTime}</p>
                </div>
              )}
            </div>
            <button
              className="hms-button-primary print:hidden"
              disabled={!record}
              onClick={printRecord}
              type="button"
            >
              {t("Print / save as PDF")}
            </button>
          </header>
          {record ? (
            <div className="mt-6 space-y-6">
              {record.diagnosis && (
                <section>
                  <h2 className="font-semibold text-ink">{t("Diagnosis / assessment")}</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{record.diagnosis}</p>
                </section>
              )}
              {record.notes && (
                <section>
                  <h2 className="font-semibold text-ink">{t("Care notes")}</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{record.notes}</p>
                </section>
              )}
              {record.medications?.length > 0 && (
                <section>
                  <h2 className="font-semibold text-ink">{t("Medicines")}</h2>
                  <div className="mt-3 space-y-3">
                    {record.medications.map((medicine, index) => (
                      <article className="rounded-xl border border-slate-200 p-4" key={`${medicine.name}-${index}`}>
                        <h3 className="font-semibold text-ink">
                          {index + 1}. {medicine.name}
                          {medicine.strength ? ` · ${medicine.strength}` : ""}
                        </h3>
                        <p className="mt-1 text-sm text-slate-700">
                          {t("Dosage")}: {medicine.dosage} · {t("Frequency")}: {medicine.frequency} · {t("Duration")}: {medicine.duration}
                        </p>
                        {medicine.instructions && <p className="mt-1 text-sm text-slate-600">{medicine.instructions}</p>}
                      </article>
                    ))}
                  </div>
                  <Link
                    className="hms-button-secondary mt-3 inline-flex print:hidden"
                    to={`/medicines?prescription=${record.appointmentId}`}
                  >
                    {t("Order these medicines from a pharmacy")}
                  </Link>
                </section>
              )}
              {record.labTests?.length > 0 && (
                <section>
                  <h2 className="font-semibold text-ink">{t("Lab referrals")}</h2>
                  <ul className="mt-3 space-y-2">
                    {record.labTests.map((test, index) => (
                      <li className="rounded-xl border border-slate-200 p-4" key={`${test.name}-${index}`}>
                        <p className="font-medium text-ink">{index + 1}. {test.name}</p>
                        {test.instructions && <p className="mt-1 text-sm text-slate-600">{test.instructions}</p>}
                      </li>
                    ))}
                  </ul>
                  <Link
                    className="hms-button-secondary mt-3 inline-flex print:hidden"
                    to={`/lab-tests?referral=${record.appointmentId}`}
                  >
                    {t("Book these tests at a laboratory")}
                  </Link>
                </section>
              )}
              {record.followUp?.inDays && (
                <section className="rounded-xl border border-primary/20 bg-primary-light/40 p-4">
                  <h2 className="font-semibold text-ink">{t("Follow-up")}</h2>
                  <p className="mt-1 text-sm text-slate-700">
                    {t("Your doctor advised a follow-up visit in")} {record.followUp.inDays}{" "}
                    {t(record.followUp.inDays === 1 ? "day" : "days")}
                    {appointment?.scheduledAt
                      ? ` (${t("around")} ${new Date(
                          new Date(appointment.scheduledAt).getTime() +
                            record.followUp.inDays * 24 * 60 * 60 * 1000
                        ).toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium" })})`
                      : ""}
                    .
                  </p>
                  {record.followUp.note && (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{record.followUp.note}</p>
                  )}
                  {appointment?.docId && (
                    <Link
                      className="hms-button-primary mt-3 print:hidden"
                      // A completed visit links the new booking to this one
                      // (Phase 4A) and suggests the advised date.
                      to={`/appointment/${appointment.docId}${
                        appointment.isCompleted
                          ? `?${new URLSearchParams({
                              followUpOf: appointmentId,
                              ...(appointment.scheduledAt
                                ? (() => {
                                    const date = new Date(
                                      new Date(appointment.scheduledAt).getTime() +
                                        record.followUp.inDays * 24 * 60 * 60 * 1000
                                    );
                                    return {
                                      slotDate: `${date.getDate()}_${date.getMonth() + 1}_${date.getFullYear()}`,
                                    };
                                  })()
                                : {}),
                            })}`
                          : ""
                      }`}
                    >
                      {t("Book follow-up")}
                    </Link>
                  )}
                </section>
              )}
              <p className="border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
                {t("This record is for your care. Only share it with a provider you choose. It is not an emergency service.")}
              </p>
            </div>
          ) : (
            <p className="py-10 text-sm text-slate-500">
              {t("No prescription or lab referral has been added for this visit.")}
            </p>
          )}
        </section>
      )}

      <section className="print:hidden mt-7 space-y-5">
        <header>
          <p className="hms-eyebrow">{t("Admin-managed local listings")}</p>
          <h2 className="mt-1 text-xl font-semibold text-ink">{t("Nearby pharmacies and labs")}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
            {t("Find a provider, then call, visit, or open its website yourself. The app does not send your health record to providers.")}
          </p>
        </header>
        <div className="hms-surface space-y-4 p-5">
          <div className="flex flex-wrap gap-3">
            <label className="sr-only" htmlFor="care-provider-type">{t("Provider type")}</label>
            <select
              className="hms-control"
              id="care-provider-type"
              onChange={(event) => setProviderType(event.target.value)}
              value={providerType}
            >
              <option value="pharmacy">{t("Pharmacies")}</option>
              <option value="lab">{t("Laboratories")}</option>
            </select>
            <input
              className="hms-control min-w-56 flex-1"
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search by provider, service, city, or district")}
              type="search"
              value={search}
            />
            <button className="hms-button-secondary" onClick={requestLocation} type="button">
              {t("Find nearest")}
            </button>
            {location && (
              <button className="hms-button-secondary" onClick={() => setLocation(null)} type="button">
                {t("Clear location")}
              </button>
            )}
          </div>
          {providerError && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{providerError}</p>
          )}
          {providerError ? null : providers.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No active providers found.")}</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {providers.map((provider) => (
                <article className="rounded-xl border border-slate-200 p-4" key={provider._id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-ink">{provider.name}</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {provider.address.city}{provider.address.region ? `, ${provider.address.region}` : ""}
                      </p>
                    </div>
                    {Number.isFinite(provider.distanceKm) && (
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        {provider.distanceKm < 1 ? `${Math.round(provider.distanceKm * 1000)} m` : `${provider.distanceKm.toFixed(1)} km`}
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-sm text-slate-600">{provider.address.line1}{provider.address.line2 ? `, ${provider.address.line2}` : ""}</p>
                  <p className="mt-1 text-sm text-slate-600"><span className="font-medium text-ink">{t("Opening hours")}:</span> {provider.openingHours}</p>
                  {provider.services?.length > 0 && <p className="mt-1 text-sm text-slate-600"><span className="font-medium text-ink">{t("Services")}:</span> {provider.services.join(", ")}</p>}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    <a className="hms-button-primary" href={`tel:${provider.phone}`}>{t("Call provider")}</a>
                    <a className="hms-button-secondary" href={directionsUrl(provider)} rel="noreferrer" target="_blank">{t("Directions")}</a>
                    {provider.website && (
                      <a className="hms-button-secondary" href={provider.website} rel="noreferrer" target="_blank">{t("Open provider website")}</a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
};

export default CareRecord;
