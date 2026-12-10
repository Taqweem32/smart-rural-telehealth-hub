/* eslint react/prop-types: off */
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";
import { resourceCategories, resourceStatuses, statusClass } from "../hub/operations.js";

// Phase 5B: hub staff report whether their hub's equipment works. Admins
// add and edit the list itself (Admin > Hub operations). Online only.


const HubEquipmentPanel = ({ backendUrl, hToken, online }) => {
  const { t, tm, language } = useLanguage();
  const [resources, setResources] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/hub-staff/resources`, { headers: { htoken: hToken } });
      if (data.success) {
        setResources(data.resources);
        setLoaded(true);
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      if (error.response) toast.error(tm(error.response.data));
    }
  }, [backendUrl, hToken, tm]);

  useEffect(() => {
    if (hToken && online) load();
  }, [hToken, load, online]);

  const draftFor = (resource) => drafts[resource._id] || { status: resource.status, note: resource.note || "" };

  const save = async (resource) => {
    const draft = draftFor(resource);
    setSaving(resource._id);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/resources/status`,
        { resourceId: resource._id, status: draft.status, note: draft.note },
        { headers: { htoken: hToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        setDrafts((current) => {
          const next = { ...current };
          delete next[resource._id];
          return next;
        });
        load();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(error.response ? tm(error.response.data) : t("Equipment updates need a connection"));
    } finally {
      setSaving("");
    }
  };

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";

  return (
    <section className="hms-surface space-y-4 p-5 sm:p-7">
      <div>
        <p className="hms-eyebrow">{t("Equipment and resources")}</p>
        <h2 className="mt-1 text-xl font-semibold text-ink">{t("Hub equipment")}</h2>
        <p className="mt-1 text-sm text-slate-500">
          {t("Report anything that is not working so the hub manager can arrange a repair. The list itself is managed by the administrator.")}
        </p>
      </div>
      {!online && <p className="text-xs text-amber-800">{t("Equipment updates need a connection")}</p>}
      {loaded && resources.length === 0 && <p className="text-sm text-slate-500">{t("No equipment has been listed for this hub yet")}</p>}
      <ul className="space-y-3">
        {resources.map((resource) => {
          const draft = draftFor(resource);
          const changed = draft.status !== resource.status || draft.note !== (resource.note || "");
          return (
            <li className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 lg:flex-row lg:items-end" key={resource._id}>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">
                  {resource.name} {resource.quantity > 1 && <span className="text-slate-500">× {resource.quantity}</span>}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{t(resourceCategories.find(([value]) => value === resource.category)?.[1] || "Other")}</span>
                  <span className={`rounded-full px-2 py-0.5 font-medium ${statusClass[resource.status] || ""}`}>
                    {t(resourceStatuses.find(([value]) => value === resource.status)?.[1] || "Working")}
                  </span>
                  {resource.lastCheckedAt && (
                    <span>
                      {t("Last checked")} {formatTime(resource.lastCheckedAt)}
                      {resource.updatedBy?.name ? ` · ${resource.updatedBy.name}` : ""}
                    </span>
                  )}
                </p>
              </div>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Status")}
                <select
                  className="hms-control block"
                  onChange={(event) => setDrafts((current) => ({ ...current, [resource._id]: { ...draft, status: event.target.value } }))}
                  value={draft.status}
                >
                  {resourceStatuses.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
              <label className="flex-1 space-y-1 text-sm font-medium text-slate-600">
                {t("Note (optional)")}
                <input
                  className="hms-control w-full"
                  maxLength={300}
                  onChange={(event) => setDrafts((current) => ({ ...current, [resource._id]: { ...draft, note: event.target.value } }))}
                  value={draft.note}
                />
              </label>
              <button
                className="rounded-xl border border-primary/30 px-3 py-2 text-sm font-semibold text-primary-dark disabled:opacity-50"
                disabled={!online || !changed || saving === resource._id}
                onClick={() => save(resource)}
                type="button"
              >
                {t(saving === resource._id ? "Saving..." : "Save")}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default HubEquipmentPanel;
