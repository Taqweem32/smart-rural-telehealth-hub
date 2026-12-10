import { assets } from "../assets/assets";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n.jsx";

const Footer = () => {
  const { t } = useLanguage();
  return (
    <footer className="mt-16 border-t border-slate-200">
      <div className="grid gap-10 py-12 text-sm sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <img src={assets.logo} alt="SRTHS" className="mb-5 h-20 w-auto sm:h-24" />
          <p className="max-w-lg leading-6 text-slate-500">
            {t("Connecting rural communities with qualified doctors through accessible digital healthcare services. Book appointments, consult doctors, and access medical care with ease.")}
          </p>
        </div>
        <div>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-ink">
            {t("Explore")}
          </p>
          <ul className="flex flex-col gap-3 text-slate-500">
            <li><Link className="hover:text-primary" to="/">{t("Home")}</Link></li>
            <li><Link className="hover:text-primary" to="/doctors">{t("Find a doctor")}</Link></li>
            <li><Link className="hover:text-primary" to="/care-services">{t("Pharmacies & labs")}</Link></li>
            <li><Link className="hover:text-primary" to="/about">{t("About us")}</Link></li>
            <li><Link className="hover:text-primary" to="/contact">{t("Contact us")}</Link></li>
          </ul>
        </div>
        <div>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-ink">
            {t("Get in touch")}
          </p>
          <ul className="flex flex-col gap-3 text-slate-500">
            <li>+92-347-052-3690</li>
            <li>
              <a className="hover:text-primary" href="mailto:taqwimkhan@gmail.com">
                taqwimkhan@gmail.com
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-200 py-5">
        <p className="text-center text-xs text-slate-500">
          {t("© 2026 Smart Rural TeleHealth Hub System. For emergencies, contact local emergency services.")}
        </p>
      </div>
    </footer>
  );
};

export default Footer;
