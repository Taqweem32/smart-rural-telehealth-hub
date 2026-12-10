import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { useLanguage } from "../../i18n.jsx";

// Monday first, as in Pakistan; values are JavaScript weekdays (0 = Sunday).
const weekdays = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
];

const typeOptions = [
  ["video", "Video", "Patients join a video call from the appointment page."],
  ["audio", "Audio", "A voice-only call, for weak connections or patient preference."],
  ["clinic", "In clinic", "The patient visits your clinic address. No online call."],
];

const timeZones = () => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["Asia/Karachi", "UTC"];
  }
};

const emptyWeek = () => Object.fromEntries(weekdays.map(([day]) => [day, []]));

const toWeek = (weeklySchedule = []) => {
  const week = emptyWeek();
  for (const period of weeklySchedule) {
    week[period.day] = [...(week[period.day] || []), { start: period.start, end: period.end }];
  }
  return week;
};

// Doctor working hours, days off and consultation types (Phase 4A).
const DoctorSchedule = () => {
  const { t, tm } = useLanguage();
  const { dToken, backendUrl } = useContext(DoctorContext);
  const [timeZone, setTimeZone] = useState("Asia/Karachi");
  const [types, setTypes] = useState(["video"]);
  const [week, setWeek] = useState(emptyWeek);
  const [daysOff, setDaysOff] = useState([]);
  const [newDayOff, setNewDayOff] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const zones = useMemo(() => {
    const list = timeZones();
    return list.includes(timeZone) ? list : [timeZone, ...list];
  }, [timeZone]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get(`${backendUrl}/api/doctor/schedule`, {
        headers: { dToken },
      });
      if (data.success) {
        setTimeZone(data.schedule.timeZone);
        setTypes(data.schedule.consultationTypes);
        setWeek(toWeek(data.schedule.weeklySchedule));
        setDaysOff(data.schedule.daysOff);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setLoading(false);
    }
  }, [backendUrl, dToken, tm]);

  useEffect(() => {
    if (dToken) load();
  }, [dToken, load]);

  const updatePeriod = (day, index, field, value) =>
    setWeek((current) => ({
      ...current,
      [day]: current[day].map((period, position) =>
        position === index ? { ...period, [field]: value } : period
      ),
    }));

  const addPeriod = (day) =>
    setWeek((current) => {
      const periods = current[day];
      const last = periods[periods.length - 1];
      // After the last period: start where it ends, one hour long (max 23:30).
      const later = (time) => {
        const [hours, minutes] = time.split(":").map(Number);
        const total = Math.min(hours * 60 + minutes + 60, 23 * 60 + 30);
        return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
      };
      const next = last ? { start: last.end, end: later(last.end) } : { start: "09:00", end: "17:00" };
      return { ...current, [day]: [...periods, next] };
    });

  const removePeriod = (day, index) =>
    setWeek((current) => ({
      ...current,
      [day]: current[day].filter((_, position) => position !== index),
    }));

  const toggleType = (type) =>
    setTypes((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type]
    );

  const addDayOff = () => {
    if (!newDayOff || daysOff.includes(newDayOff)) return;
    setDaysOff((current) => [...current, newDayOff].sort());
    setNewDayOff("");
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const weeklySchedule = weekdays.flatMap(([day]) =>
        week[day].map((period) => ({ day, start: period.start, end: period.end }))
      );
      const { data } = await axios.post(
        `${backendUrl}/api/doctor/schedule`,
        { timeZone, weeklySchedule, daysOff, consultationTypes: types },
        { headers: { dToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        load();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setSaving(false);
    }
  };

  const noHours = weekdays.every(([day]) => week[day].length === 0);

  return (
    <main className="w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Practice")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Working hours")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Set when patients can book you. Changing your hours does not move or cancel visits that are already booked.")}
        </p>
      </header>

      {loading ? (
        <p className="hms-surface p-5 text-sm text-slate-500">{t("Loading...")}</p>
      ) : (
        <form className="space-y-5" onSubmit={save}>
          <section className="hms-surface space-y-3 p-5" aria-labelledby="types-heading">
            <h2 id="types-heading" className="text-base font-semibold text-ink">
              {t("Consultation types")}
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {typeOptions.map(([type, label, description]) => (
                <label
                  key={type}
                  className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm transition ${
                    types.includes(type) ? "border-primary bg-primary-light/60" : "border-slate-200"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={types.includes(type)}
                    onChange={() => toggleType(type)}
                  />
                  <span>
                    <span className="block font-medium text-ink">{t(label)}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{t(description)}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="hms-surface space-y-4 p-5" aria-labelledby="hours-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="hours-heading" className="text-base font-semibold text-ink">
                  {t("Weekly hours")}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t("Patients book 30-minute visits inside these periods.")}
                </p>
              </div>
              <label className="text-sm" htmlFor="schedule-zone">
                <span className="block font-medium text-slate-700">{t("Time zone")}</span>
                <select
                  id="schedule-zone"
                  className="hms-control mt-1 max-w-64"
                  value={timeZone}
                  onChange={(event) => setTimeZone(event.target.value)}
                >
                  {zones.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {noHours && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {t("No working hours set. Patients can choose any future time until you add hours.")}
              </p>
            )}
            <div className="divide-y divide-slate-100">
              {weekdays.map(([day, name]) => (
                <div key={day} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                  <p className="w-28 pt-2 text-sm font-medium text-ink">{t(name)}</p>
                  <div className="flex-1 space-y-2">
                    {week[day].length === 0 && (
                      <p className="pt-2 text-sm text-slate-400">{t("Not working")}</p>
                    )}
                    {week[day].map((period, index) => (
                      <div key={index} className="flex flex-wrap items-center gap-2">
                        <input
                          type="time"
                          step={1800}
                          aria-label={`${t(name)} ${t("From")}`}
                          className="hms-control w-32"
                          value={period.start}
                          required
                          onChange={(event) => updatePeriod(day, index, "start", event.target.value)}
                        />
                        <span className="text-slate-400">–</span>
                        <input
                          type="time"
                          step={1800}
                          aria-label={`${t(name)} ${t("To")}`}
                          className="hms-control w-32"
                          value={period.end}
                          required
                          onChange={(event) => updatePeriod(day, index, "end", event.target.value)}
                        />
                        <button
                          type="button"
                          className="rounded-lg px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          onClick={() => removePeriod(day, index)}
                        >
                          {t("Remove")}
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="hms-button-secondary self-start rounded-lg px-3 py-2 text-xs"
                    onClick={() => addPeriod(day)}
                  >
                    {t("Add period")}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="hms-surface space-y-3 p-5" aria-labelledby="daysoff-heading">
            <h2 id="daysoff-heading" className="text-base font-semibold text-ink">
              {t("Days off")}
            </h2>
            <p className="text-xs text-slate-500">
              {t("No new bookings on these dates. Visits already booked stay as they are.")}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <input
                type="date"
                aria-label={t("Add day off")}
                className="hms-control"
                value={newDayOff}
                onChange={(event) => setNewDayOff(event.target.value)}
              />
              <button
                type="button"
                className="hms-button-secondary rounded-lg px-3 py-2 text-xs"
                onClick={addDayOff}
                disabled={!newDayOff}
              >
                {t("Add day off")}
              </button>
            </div>
            {daysOff.length === 0 ? (
              <p className="text-sm text-slate-400">{t("No days off planned.")}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {daysOff.map((day) => (
                  <li
                    key={day}
                    className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700"
                  >
                    {day}
                    <button
                      type="button"
                      className="text-xs font-medium text-rose-700"
                      aria-label={`${t("Remove")} ${day}`}
                      onClick={() => setDaysOff((current) => current.filter((item) => item !== day))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <button
            type="submit"
            className="hms-button-primary rounded-lg px-5 py-2.5 text-sm disabled:cursor-wait disabled:opacity-60"
            disabled={saving}
          >
            {saving ? t("Saving...") : t("Save working hours")}
          </button>
        </form>
      )}
    </main>
  );
};

export default DoctorSchedule;
