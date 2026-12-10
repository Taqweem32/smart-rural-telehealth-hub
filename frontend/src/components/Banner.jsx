import { assets } from "../assets/assets";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n.jsx";

const Banner = () => {
  const { t } = useLanguage();
  return (
    <section className="relative isolate mt-14 overflow-hidden rounded-3xl bg-gradient-to-br from-primary-dark to-primary px-6 py-8 sm:px-10 md:flex md:min-h-64 md:items-center md:px-14">
      <div className="relative z-10 flex-1 py-4 md:py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">
          {t("Start when you’re ready")}
        </p>
        <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
          {t("Take the next step toward the care you need.")}
        </h2>
        <p className="mt-3 max-w-lg text-sm leading-6 text-white/75">
          {t("Create an account to request appointments and keep track of your upcoming visits.")}
        </p>
        <Link
          to="/login?mode=signup"
          onClick={() => scrollTo(0, 0)}
          className="mt-6 inline-flex rounded-xl bg-white px-5 py-3 text-sm font-semibold text-primary-dark transition hover:bg-primary-light"
        >
          {t("Create your account")}
        </Link>
      </div>
      <div
        aria-hidden="true"
        className="absolute -right-16 -top-20 h-72 w-72 rounded-full border-[48px] border-white/10"
      />
      <div className="relative hidden h-64 w-[38%] shrink-0 md:block">
        <img
          className="absolute bottom-0 right-0 max-h-[120%] w-full object-contain object-bottom"
          src={assets.appointment_img}
          alt="Patient preparing to book an appointment"
        />
      </div>
    </section>
  );
};

export default Banner;
