import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdminContext } from "../context/AdminContext.jsx";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { HubStaffContext } from "../context/HubStaffContext.jsx";
import { LabStaffContext } from "../context/LabStaffContext.jsx";
import { PharmacyStaffContext } from "../context/PharmacyStaffContext.jsx";
import { useLanguage } from "../i18n.jsx";
import ChangePasswordForm from "@shared/account/ChangePasswordForm.jsx";
import { clearPasswordChangeRequired, passwordChangeRequired } from "../utils/passwordChange.js";

// Phase 8A: change your own password, for whichever portal role is signed in.
const ChangePassword = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const { aToken } = useContext(AdminContext);
  const { dToken } = useContext(DoctorContext);
  const { hToken } = useContext(HubStaffContext);
  const { lToken } = useContext(LabStaffContext);
  const { phToken } = useContext(PharmacyStaffContext);
  const [forced] = useState(passwordChangeRequired);

  const account = aToken
    ? { path: "/api/admin/change-password", headers: { atoken: aToken }, home: "/", minLength: 12 }
    : dToken
      ? { path: "/api/doctor/change-password", headers: { dtoken: dToken }, home: "/doctor" }
      : hToken
        ? { path: "/api/hub-staff/change-password", headers: { htoken: hToken }, home: "/hub-desk" }
        : lToken
          ? { path: "/api/lab-staff/change-password", headers: { ltoken: lToken }, home: "/lab-desk" }
          : phToken
            ? { path: "/api/pharmacy-staff/change-password", headers: { phtoken: phToken }, home: "/pharmacy-desk" }
            : null;

  if (!account) return null;
  return (
    <main className="w-full max-w-xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Account")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Change password")}</h1>
      </header>
      <section className="hms-surface p-5">
        <ChangePasswordForm
          backendUrl={import.meta.env.VITE_BACKEND_URL}
          forced={forced}
          headers={account.headers}
          minLength={account.minLength || 8}
          onChanged={() => {
            clearPasswordChangeRequired();
            if (forced) navigate(account.home, { replace: true });
          }}
          path={account.path}
          t={t}
          tm={tm}
        />
      </section>
    </main>
  );
};

export default ChangePassword;
