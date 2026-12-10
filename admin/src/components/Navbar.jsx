import { useContext } from "react";
import axios from "axios";
import { assets } from "../assets/assets";
import { useNavigate } from "react-router-dom";
import { AdminContext } from "../context/AdminContext";
import { DoctorContext } from "../context/DoctorContext";
import { LanguageSwitcher, useLanguage } from "../i18n.jsx";
import { HubStaffContext } from "../context/HubStaffContext.jsx";
import { LabStaffContext } from "../context/LabStaffContext.jsx";
import { PharmacyStaffContext } from "../context/PharmacyStaffContext.jsx";
import NotificationBell from "@shared/notifications/NotificationBell.jsx";
import { changePasswordPath, clearPasswordChangeRequired } from "../utils/passwordChange.js";

const Navbar = () => {
  const { t, language } = useLanguage();
  const { aToken, setAToken } = useContext(AdminContext);
  const { dToken, setDToken } = useContext(DoctorContext);
  const { hToken, setHToken } = useContext(HubStaffContext);
  const { lToken, setLToken } = useContext(LabStaffContext);
  const { phToken, setPhToken } = useContext(PharmacyStaffContext);
  const navigate = useNavigate();
  const logout = () => {
    // Revoke the server session; sign out locally even if the network fails.
    const backendUrl = import.meta.env.VITE_BACKEND_URL;
    const session = aToken
      ? { path: "/api/admin/logout", headers: { atoken: aToken } }
      : dToken
        ? { path: "/api/doctor/logout", headers: { dtoken: dToken } }
        : hToken
          ? { path: "/api/hub-staff/logout", headers: { htoken: hToken } }
          : lToken
            ? { path: "/api/lab-staff/logout", headers: { ltoken: lToken } }
            : phToken
              ? { path: "/api/pharmacy-staff/logout", headers: { phtoken: phToken } }
              : null;
    if (session) {
      axios
        .post(backendUrl + session.path, {}, { headers: session.headers })
        .catch(() => {});
    }
    clearPasswordChangeRequired();
    navigate("/");
    aToken && setAToken("");
    dToken && setDToken("");
    hToken && setHToken("");
    aToken && localStorage.removeItem("aToken");
    dToken && localStorage.removeItem("dToken");
    hToken && localStorage.removeItem("hToken");
    lToken && setLToken("");
    phToken && setPhToken("");
  };
  return (
    <header className="sticky top-0 z-30 flex min-h-[88px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 shadow-sm backdrop-blur sm:px-8">
      <div className="flex items-center gap-3 text-xs">
        <img
          src={assets.admin_logo}
          alt="CarePoint portal"
          className="w-28 cursor-pointer sm:w-32"
        />
        <p className="rounded-full bg-primary-light px-3 py-1 font-medium text-primary-dark">
          {t(aToken ? "Admin" : hToken ? "Hub Staff" : lToken ? "Laboratory" : phToken ? "Pharmacy" : "Doctor")}
        </p>
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        {dToken && !aToken && (
          <NotificationBell
            apiPath="/api/notifications/doctor"
            audience="doctor"
            backendUrl={import.meta.env.VITE_BACKEND_URL}
            headers={{ dtoken: dToken }}
            language={language}
            onOpenLink={navigate}
            t={t}
          />
        )}
        <LanguageSwitcher />
        <button
          className="rounded-full px-2 py-2 text-xs text-slate-600 hover:bg-slate-100 sm:px-3 sm:text-sm"
          onClick={() => navigate(changePasswordPath)}
          type="button"
        >
          {t("Change password")}
        </button>
        <button
          className="hms-button-primary rounded-full px-5 py-2 sm:px-6"
          onClick={logout}
        >
          {t("Log out")}
        </button>
      </div>
    </header>
  );
};

export default Navbar;
