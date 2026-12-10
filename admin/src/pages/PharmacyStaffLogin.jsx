import { useContext, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import { PharmacyStaffContext } from "../context/PharmacyStaffContext.jsx";
import { LanguageSwitcher, useLanguage } from "../i18n.jsx";
import { changePasswordPath, rememberSignInPasswordState } from "../utils/passwordChange.js";

const PharmacyStaffLogin = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, setPhToken } = useContext(PharmacyStaffContext);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/pharmacy-staff/login`, { email, password });
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      if (rememberSignInPasswordState(data)) navigate(changePasswordPath);
      setPhToken(data.token);
      toast.success(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-light via-canvas to-white px-4 py-10">
      <form className="hms-surface w-full max-w-md space-y-5 p-7 sm:p-9" onSubmit={submit}>
        <div className="flex justify-end"><LanguageSwitcher /></div>
        <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary-dark">
          {t("Pharmacy")}
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-ink">{t("Pharmacy staff login")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("Sign in to manage your pharmacy's medicines, stock and orders.")}</p>
        </div>
        <label className="block space-y-1 text-sm font-medium text-ink">
          {t("Email")}
          <input autoComplete="username" className="hms-control w-full" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
        </label>
        <label className="block space-y-1 text-sm font-medium text-ink">
          {t("Password")}
          <input autoComplete="current-password" className="hms-control w-full" onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
        </label>
        <button className="hms-button-primary w-full" disabled={loading} type="submit">
          {t(loading ? "Signing in..." : "Sign in to the pharmacy")}
        </button>
        <Link className="block text-center text-sm font-medium text-primary underline" to="/">
          {t("Return to staff portal login")}
        </Link>
      </form>
    </main>
  );
};

export default PharmacyStaffLogin;
