import { useContext } from "react";
import { AdminContext } from "../context/AdminContext";
import { NavLink } from "react-router-dom";
import { assets } from "../assets/assets.js";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { HubStaffContext } from "../context/HubStaffContext.jsx";
import { LabStaffContext } from "../context/LabStaffContext.jsx";
import { PharmacyStaffContext } from "../context/PharmacyStaffContext.jsx";

const Sidebar = () => {
  const { t } = useLanguage();
  const { aToken, can } = useContext(AdminContext);
  const { dToken } = useContext(DoctorContext);
  const { hToken } = useContext(HubStaffContext);
  const { lToken } = useContext(LabStaffContext);
  const { phToken } = useContext(PharmacyStaffContext);
  return (
    <aside className="sticky top-[72px] min-h-[calc(100vh-72px)] shrink-0 border-r border-slate-200 bg-white">
      {aToken && (
        <ul aria-label={t("Admin navigation")} className="mt-5 space-y-1 px-2 text-slate-600">
          {/* Links are shown only for what the signed-in role may open (an
              assistant reviewer sees only the AI assistant page). */}
          {[
            ["/", "Dashboard", "dashboard:read", assets.home_icon],
            ["/hubs", "Care hubs", "hubs:read"],
            ["/hub-operations", "Hub operations", "hubs:read", assets.list_icon],
            ["/service-providers", "Pharmacies & labs", "providers:read"],
            ["/all-appointments", "Appointments", "appointments:read", assets.appointment_icon],
            ["/doctors-list", "Doctor applications & profiles", "doctors:read"],
            ["/analytics", "Analytics", "analytics:read"],
            ["/assistant", "AI assistant", "assistant:read"],
            ["/reviews", "Patient reviews", "reviews:read"],
            ["/forum", "Health forum", "forum:read"],
            ["/payments", "Payments", "payments:read"],
            ["/audit-log", "Audit log", "audit:read"],
            ["/accounts", "Find an account", "accounts:read"],
            ["/admin-accounts", "Administrators", "admins:manage"],
          ]
            .filter(([, , permission]) => can(permission))
            .map(([to, label, , icon]) => (
              <NavLink
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                    isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
                  }`
                }
                end={to === "/"}
                key={to}
                to={to}
              >
                <img src={icon || assets.people_icon} alt="" />
                <p className="hidden md:block">{t(label)}</p>
              </NavLink>
            ))}
        </ul>
      )}
      {dToken && (
        <ul aria-label={t("Doctor navigation")} className="mt-5 space-y-1 px-2 text-slate-600">
          <NavLink
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/"}
          >
            <img src={assets.home_icon} alt="" />
            <p className="hidden md:block">{t("Dashboard")}</p>
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/appointments"}
          >
            <img src={assets.appointment_icon} alt="" />
            <p className="hidden md:block">{t("Appointments")}</p>
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/earnings"}
          >
            <img src={assets.earning_icon} alt="" />
            <p className="hidden md:block">{t("Earnings")}</p>
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/schedule"}
          >
            <img src={assets.appointment_icon} alt="" />
            <p className="hidden md:block">{t("Working hours")}</p>
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/forum"}
          >
            <img src={assets.list_icon} alt="" />
            <p className="hidden md:block">{t("Patient questions")}</p>
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/doctor/profile"}
          >
            <img src={assets.people_icon} alt="" />
            <p className="hidden md:block">{t("Profile")}</p>
          </NavLink>
        </ul>
      )}
      {hToken && (
        <ul aria-label={t("Hub staff navigation")} className="mt-5 space-y-1 px-2 text-slate-600">
          <NavLink
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/hub-desk"}
          >
            <img src={assets.home_icon} alt="" />
            <p className="hidden md:block">{t("Hub booking desk")}</p>
          </NavLink>
        </ul>
      )}
      {lToken && (
        <ul aria-label={t("Laboratory navigation")} className="mt-5 space-y-1 px-2 text-slate-600">
          <NavLink
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/lab-desk"}
          >
            <img src={assets.list_icon} alt="" />
            <p className="hidden md:block">{t("Laboratory portal")}</p>
          </NavLink>
        </ul>
      )}
      {phToken && (
        <ul aria-label={t("Pharmacy navigation")} className="mt-5 space-y-1 px-2 text-slate-600">
          <NavLink
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors md:px-5 md:min-w-60 ${
                isActive ? "bg-primary-light font-semibold text-primary-dark" : "hover:bg-slate-50"
              }`
            }
            to={"/pharmacy-desk"}
          >
            <img src={assets.list_icon} alt="" />
            <p className="hidden md:block">{t("Pharmacy portal")}</p>
          </NavLink>
        </ul>
      )}
    </aside>
  );
};

export default Sidebar;
