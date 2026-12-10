/* eslint react/prop-types: off */
import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../context/AdminContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { pharmacyRoles } from "../pharmacy/labels.js";

// Phase 6B: admins create sign-ins for the staff of a listed pharmacy.
const emptyForm = { name: "", email: "", password: "", pharmacyRole: "assistant" };

const PharmacyStaffAdmin = ({ providers }) => {
  const { t, tm } = useLanguage();
  const { backendUrl, aToken, can } = useContext(AdminContext);
  const pharmacies = providers.filter((provider) => provider.type === "pharmacy");
  const [providerId, setProviderId] = useState("");
  const [staff, setStaff] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const canWrite = typeof can === "function" ? can("providers:write") : true;
  const selected = providerId || pharmacies[0]?._id || "";

  const showError = useCallback(
    (error) => {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    },
    [tm]
  );

  const load = useCallback(async () => {
    if (!selected) return;
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/pharmacy-staff`, { headers: { aToken }, params: { providerId: selected } });
      if (data.success) setStaff(data.staff);
    } catch (error) {
      showError(error);
    }
  }, [aToken, backendUrl, selected, showError]);

  useEffect(() => {
    load();
  }, [load]);

  const post = async (path, body) => {
    setSaving(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/admin${path}`, body, { headers: { aToken } });
      if (data.success) {
        toast.success(tm(data));
        await load();
        return true;
      }
      toast.error(tm(data));
    } catch (error) {
      showError(error);
    } finally {
      setSaving(false);
    }
    return false;
  };

  if (!pharmacies.length) return null;

  return (
    <section className="hms-surface space-y-4 p-5 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hms-eyebrow">{t("Pharmacy")}</p>
          <h2 className="mt-1 text-xl font-semibold text-ink">{t("Pharmacy staff accounts")}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {t("Managers keep medicines, prices and stock; assistants prepare orders; only pharmacists check prescriptions.")}
          </p>
        </div>
        <label className="space-y-1 text-sm font-medium text-slate-600">
          {t("Pharmacy")}
          <select className="hms-control block min-w-[220px]" onChange={(event) => setProviderId(event.target.value)} value={selected}>
            {pharmacies.map((pharmacy) => (
              <option key={pharmacy._id} value={pharmacy._id}>{pharmacy.name}{pharmacy.active ? "" : ` (${t("Inactive")})`}</option>
            ))}
          </select>
        </label>
      </div>
      {canWrite && (
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await post("/pharmacy-staff", { ...form, providerId: selected })) setForm(emptyForm);
          }}
        >
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Name")}
            <input className="hms-control w-full" maxLength={120} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required value={form.name} />
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Email")}
            <input className="hms-control w-full" onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} required type="email" value={form.email} />
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Temporary password")}
            <input autoComplete="new-password" className="hms-control w-full" minLength={8} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} required type="password" value={form.password} />
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-600">
            {t("Pharmacy role")}
            <select className="hms-control w-full" onChange={(event) => setForm((current) => ({ ...current, pharmacyRole: event.target.value }))} value={form.pharmacyRole}>
              {pharmacyRoles.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <button className="hms-button-primary self-end" disabled={saving} type="submit">{t("Create account")}</button>
        </form>
      )}
      {staff.length === 0 ? (
        <p className="text-sm text-slate-500">{t("No staff accounts for this pharmacy yet")}</p>
      ) : (
        <ul className="space-y-2">
          {staff.map((member) => (
            <li className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm ${member.active ? "" : "opacity-60"}`} key={member._id}>
              <span>
                <span className="font-medium text-ink">{member.name}</span> · {member.email}
                {!member.active && ` · ${t("Disabled")}`}
              </span>
              {canWrite && (
                <span className="flex flex-wrap gap-2">
                  <select
                    aria-label={t("Pharmacy role")}
                    className="hms-control"
                    onChange={(event) => post("/pharmacy-staff/role", { staffId: member._id, pharmacyRole: event.target.value })}
                    value={member.pharmacyRole}
                  >
                    {pharmacyRoles.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                  <button className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold" onClick={() => post("/pharmacy-staff/active", { staffId: member._id, active: !member.active })} type="button">
                    {t(member.active ? "Disable" : "Enable")}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default PharmacyStaffAdmin;
