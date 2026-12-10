import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import HubUsagePanel from "../../components/HubUsagePanel.jsx";
import { resourceCategories, resourceStatuses, statusClass } from "../../hub/operations.js";

// Phase 5B: equipment lists and utilization per hub.

const emptyItem = { resourceId: "", name: "", category: "measurement-device", quantity: 1, status: "working", note: "" };

const HubOperations = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, aToken } = useContext(AdminContext);
  const [hubs, setHubs] = useState([]);
  const [hubId, setHubId] = useState("");
  const [resources, setResources] = useState([]);
  const [form, setForm] = useState(emptyItem);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!aToken) return;
    axios
      .get(`${backendUrl}/api/admin/hubs`, { headers: { aToken } })
      .then(({ data }) => {
        if (!data.success) return toast.error(tm(data));
        setHubs(data.hubs);
        setHubId((current) => current || data.hubs.find((hub) => hub.active)?._id || data.hubs[0]?._id || "");
      })
      .catch((error) => {
        console.error(error);
        toast.error(tm(error.response?.data || { message: error.message }));
      });
  }, [aToken, backendUrl, tm]);

  const loadResources = useCallback(async () => {
    if (!hubId) return;
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/hub-resources`, { headers: { aToken }, params: { hubId } });
      if (data.success) setResources(data.resources);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [aToken, backendUrl, hubId, tm]);

  useEffect(() => {
    setForm(emptyItem);
    loadResources();
  }, [loadResources]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, hubId, quantity: Number(form.quantity) };
      if (!payload.resourceId) delete payload.resourceId;
      const { data } = await axios.post(`${backendUrl}/api/admin/hub-resources`, payload, { headers: { aToken } });
      if (data.success) {
        toast.success(tm(data));
        setForm(emptyItem);
        loadResources();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setSaving(false);
    }
  };

  const setActive = async (resource, active) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hub-resources/active`,
        { resourceId: resource._id, active },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        loadResources();
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const formatTime = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium", timeStyle: "short" }) : "";
  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  return (
    <div className="m-5 w-full max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="hms-eyebrow">{t("Care hubs")}</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Hub operations")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("Equipment lists and usage for each hub.")}</p>
        </div>
        <label className="space-y-1 text-sm font-medium text-slate-600">
          {t("Hub")}
          <select className="hms-control block min-w-[240px]" onChange={(event) => setHubId(event.target.value)} value={hubId}>
            {hubs.length === 0 && <option value="">{t("No hubs yet")}</option>}
            {hubs.map((hub) => (
              <option key={hub._id} value={hub._id}>
                {hub.name}{hub.active ? "" : ` (${t("Inactive")})`}
              </option>
            ))}
          </select>
        </label>
      </header>

      {hubId && (
        <>
          <section className="hms-surface space-y-4 p-5 sm:p-7">
            <h2 className="text-xl font-semibold text-ink">{t("Hub equipment")}</h2>
            <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={save}>
              <label className="space-y-1 text-sm font-medium text-slate-600 lg:col-span-2">
                {t("Item name")}
                <input className="hms-control w-full" maxLength={120} onChange={(event) => update("name", event.target.value)} required value={form.name} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Category")}
                <select className="hms-control w-full" onChange={(event) => update("category", event.target.value)} value={form.category}>
                  {resourceCategories.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Quantity")}
                <input className="hms-control w-full" max={10000} min={0} onChange={(event) => update("quantity", event.target.value)} required type="number" value={form.quantity} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Status")}
                <select className="hms-control w-full" onChange={(event) => update("status", event.target.value)} value={form.status}>
                  {resourceStatuses.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-600">
                {t("Note (optional)")}
                <input className="hms-control w-full" maxLength={300} onChange={(event) => update("note", event.target.value)} value={form.note} />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-6">
                <button className="hms-button-primary" disabled={saving} type="submit">
                  {t(saving ? "Saving..." : form.resourceId ? "Save changes" : "Add item")}
                </button>
                {form.resourceId && (
                  <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium" onClick={() => setForm(emptyItem)} type="button">
                    {t("Cancel")}
                  </button>
                )}
              </div>
            </form>

            {resources.length === 0 ? (
              <p className="text-sm text-slate-500">{t("No equipment has been listed for this hub yet")}</p>
            ) : (
              <ul className="space-y-2">
                {resources.map((resource) => (
                  <li className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm ${resource.active ? "" : "opacity-60"}`} key={resource._id}>
                    <div className="min-w-0">
                      <p className="font-medium text-ink">
                        {resource.name} {resource.quantity !== 1 && <span className="text-slate-500">× {resource.quantity}</span>}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{t(resourceCategories.find(([value]) => value === resource.category)?.[1] || "Other")}</span>
                        <span className={`rounded-full px-2 py-0.5 font-medium ${statusClass[resource.status] || ""}`}>
                          {t(resourceStatuses.find(([value]) => value === resource.status)?.[1] || "Working")}
                        </span>
                        {!resource.active && <span>{t("Removed from the list")}</span>}
                        {resource.lastCheckedAt && (
                          <span>
                            {t("Last checked")} {formatTime(resource.lastCheckedAt)}
                            {resource.updatedBy?.name ? ` · ${resource.updatedBy.name}` : ""}
                          </span>
                        )}
                        {resource.note && <span>· {resource.note}</span>}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {resource.active && (
                        <button
                          className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold"
                          onClick={() =>
                            setForm({
                              resourceId: resource._id,
                              name: resource.name,
                              category: resource.category,
                              quantity: resource.quantity,
                              status: resource.status,
                              note: resource.note || "",
                            })
                          }
                          type="button"
                        >
                          {t("Edit")}
                        </button>
                      )}
                      <button
                        className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold"
                        onClick={() => setActive(resource, !resource.active)}
                        type="button"
                      >
                        {t(resource.active ? "Remove from list" : "Restore")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <HubUsagePanel
            headers={{ aToken }}
            params={{ hubId }}
            ready={Boolean(aToken && hubId)}
            url={`${backendUrl}/api/admin/hub-utilization`}
          />
        </>
      )}
    </div>
  );
};

export default HubOperations;
