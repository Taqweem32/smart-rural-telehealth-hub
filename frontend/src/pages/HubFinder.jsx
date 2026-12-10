import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { MapPin, Navigation, Phone, Search } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useContext } from "react";
import { useLanguage } from "../i18n.jsx";

const HubFinder = () => {
  const { t, tm } = useLanguage();
  const { backendUrl } = useContext(AppContext);
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState(null);
  const [hubs, setHubs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [error, setError] = useState("");

  const loadHubs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (location) {
        params.set("latitude", String(location.latitude));
        params.set("longitude", String(location.longitude));
      }
      const { data } = await axios.get(
        `${backendUrl}/api/hub/list?${params.toString()}`
      );
      if (!data.success) {
        setError(tm(data));
        return;
      }
      setHubs(data.hubs);
    } catch (requestError) {
      console.error(requestError);
      setError(
        t(requestError.response?.data?.message || requestError.message)
      );
    } finally {
      setLoading(false);
    }
  }, [backendUrl, location, search, t, tm]);

  useEffect(() => {
    loadHubs();
  }, [loadHubs]);

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage(t("This browser does not support location. Search by city or district."));
      return;
    }
    setLocationMessage(t("Requesting your location..."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        setLocationMessage(t("Showing hubs nearest to your location."));
      },
      (locationError) => {
        console.warn("Patient location was not available:", locationError.message);
        setLocationMessage(
          t("Location was not shared. Search by city or district instead.")
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const clearLocation = () => {
    setLocation(null);
    setLocationMessage(t("Search by city or district."));
  };

  return (
    <main className="pb-16">
      <section className="rounded-3xl bg-gradient-to-br from-primary-dark to-primary px-6 py-10 text-white sm:px-10 sm:py-12">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-white/75">
          {t("Local care, closer to home")}
        </p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("Find a nearby care hub")}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-white/85 sm:text-base">
          {t("Care hubs help patients without reliable internet connect with city doctors. Call a hub or visit during its opening hours. You can also book directly online without visiting a hub.")}
        </p>
      </section>

      <section className="hms-surface mt-6 space-y-4 p-5 sm:p-7">
        <label className="flex items-center gap-3 rounded-2xl border border-slate-200 px-4 py-1 focus-within:border-primary">
          <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-400" />
          <input
            className="min-h-12 w-full border-0 bg-transparent text-sm outline-none"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search by city, district or hub name")}
            type="search"
            value={search}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="hms-button-primary" onClick={requestLocation} type="button">
            <Navigation aria-hidden="true" className="h-4 w-4" />
            {t("Find nearest hubs")}
          </button>
          {location && (
            <button className="rounded-full border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600" onClick={clearLocation} type="button">
              {t("Use manual search")}
            </button>
          )}
          {locationMessage && <p aria-live="polite" className="text-sm text-slate-500">{locationMessage}</p>}
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="hms-eyebrow">{t(location ? "Sorted by distance" : "Verified local listings")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">
              {location ? t("Care hubs near you") : t("Available care hubs")}
            </h2>
          </div>
          <button className="text-sm font-semibold text-primary underline" onClick={loadHubs} type="button">
            {t("Refresh results")}
          </button>
        </div>
        {loading ? (
          <div className="hms-surface mt-4 p-6 text-sm text-slate-500">{t("Loading hubs...")}</div>
        ) : error ? (
          <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">{error}</div>
        ) : hubs.length === 0 ? (
          <div className="hms-surface mt-4 p-6 text-sm text-slate-500">{t("No active hubs found. Try another city or district.")}</div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {hubs.map((hub) => (
              <article className="hms-surface flex flex-col gap-4 p-5" key={hub._id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold text-primary-dark">{t("Care hub")}</span>
                    <h3 className="mt-3 text-lg font-semibold text-ink">{hub.name}</h3>
                    <p className="mt-1 text-sm text-slate-500">{hub.address?.city}{hub.address?.region ? `, ${hub.address.region}` : ""}</p>
                    <p className="mt-2 text-sm font-medium text-amber-700">
                      {hub.ratingCount > 0
                        ? `${hub.ratingAverage} / 5 · ${hub.ratingCount} ${t("verified visit reviews")}`
                        : t("No verified reviews yet")}
                    </p>
                  </div>
                  {Number.isFinite(hub.distanceKm) && (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      {hub.distanceKm < 1 ? `${Math.round(hub.distanceKm * 1000)} m` : `${hub.distanceKm.toFixed(1)} km`}
                    </span>
                  )}
                </div>
                <div className="space-y-2 text-sm text-slate-600">
                  <p className="flex gap-2"><MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" /><span>{hub.address?.line1}{hub.address?.line2 ? `, ${hub.address.line2}` : ""}</span></p>
                  <p><span className="font-medium text-ink">{t("Opening hours")}:</span> {hub.openingHours}</p>
                  {hub.languages?.length > 0 && <p><span className="font-medium text-ink">{t("Languages")}:</span> {hub.languages.join(", ")}</p>}
                  {hub.services?.length > 0 && <p><span className="font-medium text-ink">{t("Services")}:</span> {hub.services.join(", ")}</p>}
                  {hub.accessibility && <p><span className="font-medium text-ink">{t("Accessibility")}:</span> {hub.accessibility}</p>}
                </div>
                <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <a className="hms-button-primary" href={`tel:${hub.phone}`}>
                    <Phone aria-hidden="true" className="h-4 w-4" />
                    {t("Call hub")}
                  </a>
                  <a
                    className="rounded-full border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-primary/40"
                    href={`https://www.google.com/maps/search/?api=1&query=${hub.location.latitude},${hub.location.longitude}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {t("Directions")}
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
};

export default HubFinder;
