import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const roleLabels = {
  super_admin: "Super administrator",
  admin: "Administrator",
  viewer: "Viewer (read-only)",
  assistant_reviewer: "Assistant reviewer (supervisor)",
};

const emptyForm = { name: "", email: "", password: "", role: "admin" };

// Super administrators manage other administrator accounts. The server
// refuses self-changes and removing the last active super administrator.
const AdminAccounts = () => {
  const { t, language, tm } = useLanguage();
  const { aToken, backendUrl, adminProfile } = useContext(AdminContext);
  const [admins, setAdmins] = useState([]);
  const [roles, setRoles] = useState(Object.keys(roleLabels));
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/admins`, { headers: { aToken } });
      if (data.success) {
        setAdmins(data.admins);
        setRoles(data.roles);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  }, [aToken, backendUrl, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);

  const post = async (path, body, onSuccess) => {
    setBusy(true);
    try {
      const { data } = await axios.post(`${backendUrl}${path}`, body, { headers: { aToken } });
      if (data.success) {
        toast.success(tm(data));
        onSuccess?.();
        load();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusy(false);
    }
  };

  const field = (key, label, type = "text") => (
    <label className="block text-sm" htmlFor={`admin-${key}`}>
      <span className="font-medium text-slate-700">{t(label)}</span>
      <input
        autoComplete={type === "password" ? "new-password" : "off"}
        className="hms-control mt-1 w-full"
        id={`admin-${key}`}
        minLength={type === "password" ? 12 : undefined}
        required
        type={type}
        value={form[key]}
        onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
      />
    </label>
  );

  return (
    <main className="w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Security")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Administrators")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Changing a role or disabling an account signs that administrator out everywhere.")}
        </p>
      </header>

      <section className="hms-surface overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">{t("Name")}</th>
              <th className="px-4 py-3">{t("Role")}</th>
              <th className="px-4 py-3">{t("Last sign-in")}</th>
              <th className="px-4 py-3">{t("Status")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {admins.map((admin) => {
              const isSelf = admin._id === adminProfile?.id;
              return (
                <tr key={admin._id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">
                      {admin.name}
                      {isSelf && <span className="ml-2 text-xs text-slate-400">({t("you")})</span>}
                    </p>
                    <p className="text-xs text-slate-500">{admin.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={t("Role")}
                      className="hms-control"
                      disabled={busy || isSelf}
                      value={admin.role}
                      onChange={(event) =>
                        post("/api/admin/admins/update", { adminId: admin._id, role: event.target.value })
                      }
                    >
                      {roles.map((role) => (
                        <option key={role} value={role}>{t(roleLabels[role] || role)}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {admin.lastLoginAt
                      ? new Date(admin.lastLoginAt).toLocaleString(language === "ur" ? "ur-PK" : "en-PK")
                      : t("Never")}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      className="hms-button-secondary"
                      disabled={busy || isSelf}
                      type="button"
                      onClick={() =>
                        post("/api/admin/admins/update", { adminId: admin._id, active: !admin.active })
                      }
                    >
                      {t(admin.active ? "Disable" : "Enable")}
                    </button>
                    {!admin.active && <span className="ml-2 text-xs text-rose-600">{t("Disabled")}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <form
        className="hms-surface grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          post("/api/admin/admins", form, () => setForm(emptyForm));
        }}
      >
        <h2 className="text-lg font-semibold text-ink sm:col-span-2">{t("Add administrator")}</h2>
        {field("name", "Name")}
        {field("email", "Email", "email")}
        {field("password", "Temporary password (12+ characters)", "password")}
        <label className="block text-sm" htmlFor="admin-role">
          <span className="font-medium text-slate-700">{t("Role")}</span>
          <select
            className="hms-control mt-1 w-full"
            id="admin-role"
            value={form.role}
            onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}
          >
            {roles.map((role) => (
              <option key={role} value={role}>{t(roleLabels[role] || role)}</option>
            ))}
          </select>
        </label>
        <p className="text-xs text-slate-500 sm:col-span-2">
          {t("Share the temporary password privately. Password change on first sign-in is not built yet.")}
        </p>
        <div className="sm:col-span-2">
          <button className="hms-button-primary" disabled={busy} type="submit">
            {t("Create administrator")}
          </button>
        </div>
      </form>
    </main>
  );
};

export default AdminAccounts;
