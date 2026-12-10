import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const emptyFilters = { action: "", actorRole: "", outcome: "", targetId: "", from: "", to: "" };

// Read-only view of the append-only audit trail.
const AuditLog = () => {
  const { t, language, tm } = useLanguage();
  const { aToken, backendUrl } = useContext(AdminContext);
  const [filters, setFilters] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ entries: [], total: 0, limit: 50 });

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), limit: "50" });
      for (const [key, value] of Object.entries(applied)) {
        if (!value) continue;
        // Date inputs give a day; include the whole "to" day.
        if (key === "from") params.set(key, new Date(`${value}T00:00:00`).toISOString());
        else if (key === "to") params.set(key, new Date(`${value}T23:59:59`).toISOString());
        else params.set(key, value);
      }
      const { data: response } = await axios.get(`${backendUrl}/api/admin/audit-logs?${params}`, {
        headers: { aToken },
      });
      if (response.success) setData(response);
      else toast.error(tm(response));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  }, [aToken, applied, backendUrl, page, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);

  const setFilter = (key) => (event) =>
    setFilters((current) => ({ ...current, [key]: event.target.value }));
  const pages = Math.max(1, Math.ceil(data.total / data.limit));

  return (
    <main className="w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Security")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Audit log")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Sign-ins, permission denials, admin changes and access to clinical records. Entries cannot be edited or deleted.")}
        </p>
      </header>
      <form
        className="hms-surface grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setApplied(filters);
        }}
      >
        <input className="hms-control" placeholder={t("Action, e.g. auth.login")} value={filters.action} onChange={setFilter("action")} />
        <select className="hms-control" value={filters.actorRole} onChange={setFilter("actorRole")}>
          <option value="">{t("Any role")}</option>
          {["patient", "doctor", "admin", "hub-staff", "hub-patient", "anonymous", "system"].map((role) => (
            <option key={role} value={role}>{role}</option>
          ))}
        </select>
        <select className="hms-control" value={filters.outcome} onChange={setFilter("outcome")}>
          <option value="">{t("Any outcome")}</option>
          <option value="success">success</option>
          <option value="denied">denied</option>
          <option value="failure">failure</option>
        </select>
        <input className="hms-control" placeholder={t("Target id")} value={filters.targetId} onChange={setFilter("targetId")} />
        <input aria-label={t("From")} className="hms-control" type="date" value={filters.from} onChange={setFilter("from")} />
        <input aria-label={t("To")} className="hms-control" type="date" value={filters.to} onChange={setFilter("to")} />
        <div className="flex gap-2 sm:col-span-3 lg:col-span-6">
          <button className="hms-button-primary" type="submit">{t("Apply filters")}</button>
          <button
            className="hms-button-secondary"
            type="button"
            onClick={() => {
              setFilters(emptyFilters);
              setApplied(emptyFilters);
              setPage(1);
            }}
          >
            {t("Clear filters")}
          </button>
        </div>
      </form>
      <section className="hms-surface overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{t("Time")}</th>
              <th className="px-4 py-3">{t("Actor")}</th>
              <th className="px-4 py-3">{t("Action")}</th>
              <th className="px-4 py-3">{t("Outcome")}</th>
              <th className="px-4 py-3">{t("Target")}</th>
              <th className="px-4 py-3">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.entries.length === 0 && (
              <tr>
                <td className="px-4 py-5 text-slate-500" colSpan={6}>{t("No entries found.")}</td>
              </tr>
            )}
            {data.entries.map((entry) => (
              <tr key={entry._id}>
                <td className="whitespace-nowrap px-4 py-2 text-slate-600">
                  {new Date(entry.at).toLocaleString(language === "ur" ? "ur-PK" : "en-PK")}
                </td>
                <td className="px-4 py-2">
                  {entry.actorRole}
                  {entry.actorId && <span className="block text-xs text-slate-400">{entry.actorId}</span>}
                </td>
                <td className="px-4 py-2 font-mono text-xs">{entry.action}</td>
                <td className={`px-4 py-2 ${entry.outcome === "success" ? "text-emerald-700" : "text-rose-700"}`}>
                  {entry.outcome}
                </td>
                <td className="px-4 py-2 text-xs text-slate-600">
                  {entry.targetType}
                  {entry.targetId && <span className="block text-slate-400">{entry.targetId}</span>}
                </td>
                <td className="px-4 py-2 text-xs text-slate-500">{entry.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="flex items-center gap-3 text-sm">
        <button className="hms-button-secondary" disabled={page <= 1} type="button" onClick={() => setPage((value) => value - 1)}>
          {t("Previous")}
        </button>
        <span className="text-slate-500">{page} / {pages} · {data.total}</span>
        <button className="hms-button-secondary" disabled={page >= pages} type="button" onClick={() => setPage((value) => value + 1)}>
          {t("Next")}
        </button>
      </div>
    </main>
  );
};

export default AuditLog;
