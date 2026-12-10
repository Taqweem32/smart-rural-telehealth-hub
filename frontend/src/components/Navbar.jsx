import { useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import { ChevronDown, Menu, X } from "lucide-react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { assets } from "../assets/assets.js";
import { AppContext } from "../context/AppContext.jsx";
import { LanguageSwitcher, useLanguage } from "../i18n.jsx";
import NotificationBell from "@shared/notifications/NotificationBell.jsx";

// Shown directly in the desktop bar.
const navItems = [
  { to: "/", label: "Home", end: true },
  { to: "/doctors", label: "Doctors" },
  { to: "/find-doctor", label: "Smart match" },
  { to: "/hubs", label: "Care hubs" },
  { to: "/health-forum", label: "Ask a doctor" },
  { to: "/medicines", label: "Medicines" },
];

// Grouped under "More" on desktop so the bar never wraps.
const moreItems = [
  { to: "/assistant", label: "AI assistant" },
  { to: "/lab-tests", label: "Lab tests" },
  { to: "/care-services", label: "Pharmacies & labs" },
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

const accountItems = [
  ["My profile", "/my-profile"],
  ["My appointments", "/my-appointments"],
  ["My lab tests", "/my-lab-tests"],
  ["My medicine orders", "/my-medicine-orders"],
  ["Record sharing", "/record-sharing"],
  ["My health questions", "/health-forum?tab=mine"],
  ["Change password", "/change-password"],
];

// Staff portal address comes from the environment; a local default is used
// only in development.
const staffPortalUrl =
  import.meta.env.VITE_STAFF_PORTAL_URL ||
  (import.meta.env.DEV ? "http://localhost:5174/" : "");

// Closes a dropdown when the user clicks outside it or presses Escape.
const useDismiss = (open, close) => {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (ref.current && !ref.current.contains(event.target)) close();
    };
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
};

const desktopLinkClass = ({ isActive }) =>
  `whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition ${
    isActive
      ? "bg-primary-light text-primary-dark"
      : "text-slate-600 hover:bg-slate-50 hover:text-ink"
  }`;

const mobileLinkClass = ({ isActive }) =>
  `rounded-xl px-4 py-3 text-sm font-medium ${
    isActive
      ? "bg-primary-light text-primary-dark"
      : "text-slate-600 hover:bg-slate-50"
  }`;

const Navbar = () => {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [showMenu, setShowMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const { token, setToken, userData, backendUrl } = useContext(AppContext);

  const closeProfile = useRef(() => setShowProfileMenu(false)).current;
  const closeMore = useRef(() => setShowMoreMenu(false)).current;
  const profileRef = useDismiss(showProfileMenu, closeProfile);
  const moreRef = useDismiss(showMoreMenu, closeMore);

  const closeAll = () => {
    setShowMenu(false);
    setShowProfileMenu(false);
    setShowMoreMenu(false);
  };

  const go = (path) => {
    closeAll();
    navigate(path);
  };

  const logout = () => {
    // Revoke the server session; sign out locally even if the network fails.
    if (token) {
      axios
        .post(backendUrl + "/api/user/logout", {}, { headers: { token } })
        .catch(() => {});
    }
    setToken(false);
    localStorage.removeItem("token");
    closeAll();
    navigate("/");
  };

  const moreActive = moreItems.some(({ to }) => pathname.startsWith(to));

  return (
    <header className="sticky top-0 z-40 mb-6 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl">
      <div className="flex min-h-[84px] items-center gap-3 px-4 sm:px-8 xl:px-12">
        <button
          aria-label={t("Go to home page")}
          className="-my-1 shrink-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          onClick={() => go("/")}
          type="button"
        >
          <img
            alt="SRTHS"
            className="h-14 w-auto sm:h-16"
            src={assets.logo}
          />
        </button>

        <nav
          aria-label={t("Main navigation")}
          className="ms-6 hidden min-w-0 items-center gap-0.5 xl:flex"
        >
          {navItems.map(({ to, label, end }) => (
            <NavLink className={desktopLinkClass} end={end} key={to} onClick={closeAll} to={to}>
              {t(label)}
            </NavLink>
          ))}
          <div className="relative" ref={moreRef}>
            <button
              aria-expanded={showMoreMenu}
              aria-haspopup="menu"
              className={`flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition ${
                moreActive
                  ? "bg-primary-light text-primary-dark"
                  : "text-slate-600 hover:bg-slate-50 hover:text-ink"
              }`}
              onClick={() => setShowMoreMenu((visible) => !visible)}
              type="button"
            >
              {t("More")}
              <ChevronDown aria-hidden="true" className="h-4 w-4" />
            </button>
            {showMoreMenu && (
              <div
                className="absolute start-0 top-full mt-2 w-52 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
                role="menu"
              >
                {moreItems.map(({ to, label }) => (
                  <button
                    className="w-full rounded-xl px-3 py-2.5 text-start text-sm text-slate-600 hover:bg-primary-light hover:text-primary-dark"
                    key={to}
                    onClick={() => go(to)}
                    role="menuitem"
                    type="button"
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {staffPortalUrl && (
            <a
              className="ms-2 whitespace-nowrap rounded-full border border-primary/20 px-3 py-2 text-sm font-medium text-primary-dark transition hover:bg-primary-light"
              href={staffPortalUrl}
              rel="noreferrer"
              target="_blank"
            >
              {t("Doctor portal")}
            </a>
          )}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="hidden sm:block">
            <LanguageSwitcher />
          </div>

          {token && (
            <NotificationBell
              apiPath="/api/notifications/my"
              backendUrl={backendUrl}
              headers={{ token }}
              language={language}
              onOpenLink={navigate}
              t={t}
            />
          )}

          {token && userData ? (
            <div className="relative hidden sm:block" ref={profileRef}>
              <button
                aria-expanded={showProfileMenu}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pe-3 ps-1.5 text-sm font-medium text-ink transition hover:border-primary/30"
                onClick={() => setShowProfileMenu((visible) => !visible)}
                type="button"
              >
                <img
                  alt=""
                  className="h-8 w-8 rounded-full object-cover"
                  src={userData.image}
                />
                <span className="max-w-24 truncate">{userData.name}</span>
                <ChevronDown aria-hidden="true" className="h-4 w-4" />
              </button>
              {showProfileMenu && (
                <div
                  className="absolute end-0 top-full mt-2 w-52 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
                  role="menu"
                >
                  {accountItems.map(([label, path]) => (
                    <button
                      className="w-full rounded-xl px-3 py-2.5 text-start text-sm text-slate-600 hover:bg-primary-light hover:text-primary-dark"
                      key={path}
                      onClick={() => go(path)}
                      role="menuitem"
                      type="button"
                    >
                      {t(label)}
                    </button>
                  ))}
                  <button
                    className="w-full rounded-xl px-3 py-2.5 text-start text-sm text-rose-600 hover:bg-rose-50"
                    onClick={logout}
                    role="menuitem"
                    type="button"
                  >
                    {t("Log out")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <button
                className="whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                onClick={() => go("/login")}
                type="button"
              >
                {t("Log in")}
              </button>
              <button
                className="hms-button-primary whitespace-nowrap rounded-full px-5 py-2.5"
                onClick={() => go("/login?mode=signup")}
                type="button"
              >
                {t("Create account")}
              </button>
            </div>
          )}

          <button
            aria-expanded={showMenu}
            aria-label={t(showMenu ? "Close menu" : "Open menu")}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-ink xl:hidden"
            onClick={() => setShowMenu((visible) => !visible)}
            type="button"
          >
            {showMenu ? (
              <X aria-hidden="true" className="h-5 w-5" />
            ) : (
              <Menu aria-hidden="true" className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {showMenu && (
        <nav
          aria-label={t("Mobile navigation")}
          className="max-h-[calc(100vh-84px)] overflow-y-auto border-t border-slate-100 px-4 py-4 sm:px-8 xl:hidden"
        >
          <div className="grid gap-1 sm:grid-cols-2">
            {[...navItems, ...moreItems].map(({ to, label, end }) => (
              <NavLink className={mobileLinkClass} end={end} key={to} onClick={closeAll} to={to}>
                {t(label)}
              </NavLink>
            ))}
            {staffPortalUrl && (
              <a
                className="rounded-xl px-4 py-3 text-sm font-medium text-primary-dark hover:bg-primary-light"
                href={staffPortalUrl}
                rel="noreferrer"
                target="_blank"
              >
                {t("Doctor portal")}
              </a>
            )}
          </div>
          {/* Account actions; on wider screens they live in the top bar. */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:hidden">
            <LanguageSwitcher className="col-span-2" />
            {token && userData ? (
              <>
                {accountItems.map(([label, path]) => (
                  <button
                    className="hms-button-secondary"
                    key={path}
                    onClick={() => go(path)}
                    type="button"
                  >
                    {t(label)}
                  </button>
                ))}
                <button
                  className="col-span-2 rounded-xl px-4 py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  onClick={logout}
                  type="button"
                >
                  {t("Log out")}
                </button>
              </>
            ) : (
              <>
                <button
                  className="hms-button-secondary"
                  onClick={() => go("/login")}
                  type="button"
                >
                  {t("Log in")}
                </button>
                <button
                  className="hms-button-primary"
                  onClick={() => go("/login?mode=signup")}
                  type="button"
                >
                  {t("Create account")}
                </button>
              </>
            )}
          </div>
        </nav>
      )}
    </header>
  );
};

export default Navbar;
