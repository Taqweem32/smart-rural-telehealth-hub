import { useContext, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const roleLabels = {
  patient: "Patient",
  doctor: "Doctor",
  admin: "Administrator",
  "hub-staff": "Hub staff",
};

const statusLabels = {
  active: "Active",
  pending: "Awaiting approval",
  disabled: "Disabled",
  removed: "Removed",
};

// Which sign-in identities use an email, across all roles. Read-only.
const AccountLookup = () => {
  const { t, tm, language } = useLanguage();
  const { aToken, backendUrl } = useContext(AdminContext);
  const [email, setEmail] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const search = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const params = new URLSearchParams({ email });
      const { data } = await axios.get(`${backendUrl}/api/admin/accounts?${params}`, {
        headers: { aToken },
      });
      if (data.success) setResult(data.accounts);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusy(false);
    }
  };

  const when = (value) =>
    value ? new Date(value).toLocaleString(language === "ur" ? "ur-PK" : "en-PK") : "—";

  return (
    <main className="w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Security")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Find an account")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("See every role that signs in with an email address. Each search is recorded in the audit log.")}
        </p>
      </header>
      <form className="hms-surface flex flex-wrap items-end gap-3 p-4" onSubmit={search}>
        <label className="min-w-64 flex-1 text-sm" htmlFor="account-email">
          <span className="block font-medium text-slate-700">{t("Email")}</span>
          <input
            id="account-email"
            className="hms-control mt-1 w-full"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <button className="hms-button-primary" disabled={busy} type="submit">
          {busy ? t("Searching...") : t("Search")}
        </button>
      </form>
      {result && (
        <section className="hms-surface overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t("Role")}</th>
                <th className="px-4 py-3">{t("Status")}</th>
                <th className="px-4 py-3">{t("Last sign-in")}</th>
                <th className="px-4 py-3">{t("Account id")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.length === 0 && (
                <tr>
                  <td className="px-4 py-5 text-slate-500" colSpan={4}>
                    {t("No account uses this email.")}
                  </td>
                </tr>
              )}
              {result.map((account) => (
                <tr key={`${account.role}:${account.subjectId}`}>
                  <td className="px-4 py-2">{t(roleLabels[account.role] || account.role)}</td>
                  <td className="px-4 py-2">{t(statusLabels[account.status] || account.status)}</td>
                  <td className="px-4 py-2 text-slate-600">{when(account.lastLoginAt)}</td>
                  <td className="px-4 py-2 font-mono text-xs text-slate-500">{account.subjectId}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.length > 1 && (
            <p className="border-t border-slate-100 px-4 py-3 text-sm text-amber-800">
              {t("This email is used by more than one role. Each role signs in separately.")}
            </p>
          )}
        </section>
      )}
    </main>
  );
};

export default AccountLookup;
