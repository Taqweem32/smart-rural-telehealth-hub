import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import LabStaffAdmin from "../../components/LabStaffAdmin.jsx";
import PharmacyStaffAdmin from "../../components/PharmacyStaffAdmin.jsx";

const emptyProvider = {
  type: "pharmacy",
  name: "",
  phone: "",
  email: "",
  website: "",
  line1: "",
  line2: "",
  city: "",
  region: "",
  latitude: "",
  longitude: "",
  openingHours: "",
  services: "",
};

const ServiceProviders = () => {
  const { t, tm } = useLanguage();
  const { backendUrl, aToken } = useContext(AdminContext);
  const [providers, setProviders] = useState([]);
  const [form, setForm] = useState(emptyProvider);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadProviders = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/admin/service-providers`,
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      setProviders(data.providers);
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  }, [aToken, backendUrl, t, tm]);

  useEffect(() => {
    if (aToken) loadProviders();
  }, [aToken, loadProviders]);

  const updateField = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

  const editProvider = (provider) => {
    setForm({
      _id: provider._id,
      type: provider.type,
      name: provider.name,
      phone: provider.phone,
      email: provider.email || "",
      website: provider.website || "",
      line1: provider.address?.line1 || "",
      line2: provider.address?.line2 || "",
      city: provider.address?.city || "",
      region: provider.address?.region || "",
      latitude: provider.location?.latitude ?? "",
      longitude: provider.location?.longitude ?? "",
      openingHours: provider.openingHours,
      services: (provider.services || []).join(", "),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveProvider = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { _id: providerId, ...providerData } = form;
      const { data } = await axios.post(
        `${backendUrl}/api/admin/service-providers`,
        { ...providerData, providerId },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      setForm(emptyProvider);
      await loadProviders();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    } finally {
      setSaving(false);
    }
  };

  const setProviderActive = async (provider, active) => {
    setLoading(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/service-providers/active`,
        { providerId: provider._id, active },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      await loadProviders();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  };

  const fields = [
    ["name", "Provider name", "text", true],
    ["phone", "Phone number", "tel", true],
    ["email", "Contact email (optional)", "email", false],
    ["website", "Website URL (optional)", "url", false],
    ["line1", "Street address", "text", true],
    ["line2", "Address line 2", "text", false],
    ["city", "City or district", "text", true],
    ["region", "Region or province", "text", false],
    ["latitude", "Latitude", "number", true],
    ["longitude", "Longitude", "number", true],
    ["openingHours", "Opening hours", "text", true],
    ["services", "Services (comma-separated)", "text", false],
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-7 p-5 sm:p-8">
      <header>
        <p className="hms-eyebrow">{t("Verified local care")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">
          {t("Manage pharmacies and labs")}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
          {t("Only add providers whose details and location you have verified. Patients choose and contact providers themselves; the app does not transmit prescriptions or lab referrals.")}
        </p>
      </header>

      <form className="hms-surface space-y-5 p-5 sm:p-7" onSubmit={saveProvider}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-ink">
            {t(form._id ? "Edit provider listing" : "Add verified provider")}
          </h2>
          {form._id && (
            <button
              className="text-sm font-medium text-slate-600 underline"
              onClick={() => setForm(emptyProvider)}
              type="button"
            >
              {t("Cancel editing")}
            </button>
          )}
        </div>
        <label className="block space-y-1.5 text-sm font-medium text-slate-700">
          {t("Provider type")}
          <select
            className="hms-control w-full sm:max-w-sm"
            onChange={(event) => updateField("type", event.target.value)}
            value={form.type}
          >
            <option value="pharmacy">{t("Pharmacy")}</option>
            <option value="lab">{t("Laboratory")}</option>
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map(([field, label, type, required]) => (
            <label className="space-y-1.5 text-sm font-medium text-slate-700" key={field}>
              {t(label)}
              <input
                className="hms-control w-full"
                onChange={(event) => updateField(field, event.target.value)}
                required={required}
                step={type === "number" ? "any" : undefined}
                type={type}
                value={form[field]}
              />
            </label>
          ))}
        </div>
        <button className="hms-button-primary" disabled={saving} type="submit">
          {saving ? t("Saving...") : t(form._id ? "Save provider changes" : "Add provider")}
        </button>
      </form>

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <p className="hms-eyebrow">{t("Admin verified")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{t("Provider directory")}</h2>
          </div>
          <button className="text-sm font-semibold text-primary underline" onClick={loadProviders} type="button">
            {t("Refresh results")}
          </button>
        </div>
        {providers.length === 0 ? (
          <div className="hms-surface p-6 text-sm text-slate-500">{t("No providers added yet.")}</div>
        ) : (
          <div className="hms-surface divide-y divide-slate-100">
            {providers.map((provider) => (
              <article className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5" key={provider._id}>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink">{provider.name}</h3>
                    <span className="rounded-full bg-primary-light px-2.5 py-1 text-xs font-medium text-primary-dark">
                      {t(provider.type === "pharmacy" ? "Pharmacy" : "Laboratory")}
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${provider.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {t(provider.active ? "Active" : "Inactive")}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {provider.address?.line1}, {provider.address?.city} · {provider.phone}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="hms-button-secondary" onClick={() => editProvider(provider)} type="button">
                    {t("Edit")}
                  </button>
                  <button
                    className="hms-button-secondary"
                    disabled={loading}
                    onClick={() => setProviderActive(provider, !provider.active)}
                    type="button"
                  >
                    {t(provider.active ? "Deactivate" : "Activate")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <LabStaffAdmin labs={providers} />
      <PharmacyStaffAdmin providers={providers} />
    </main>
  );
};

export default ServiceProviders;
