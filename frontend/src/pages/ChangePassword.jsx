import { useContext, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import ChangePasswordForm from "@shared/account/ChangePasswordForm.jsx";

// Phase 8A: the signed-in patient changes their own password.
const ChangePassword = () => {
  const { t, tm } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const navigate = useNavigate();

  useEffect(() => {
    if (!token) navigate("/login");
  }, [token, navigate]);

  if (!token) return null;
  return (
    <main className="mx-auto my-10 max-w-md">
      <h1 className="mb-1 text-2xl font-semibold text-gray-900">{t("Change password")}</h1>
      <p className="mb-6 text-sm text-slate-500">{t("Use a password you do not use anywhere else.")}</p>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <ChangePasswordForm
          backendUrl={backendUrl}
          headers={{ token }}
          path="/api/user/change-password"
          t={t}
          tm={tm}
        />
      </section>
    </main>
  );
};

export default ChangePassword;
