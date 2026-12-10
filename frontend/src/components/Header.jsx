import { assets } from "../assets/assets";
import { ArrowRight, ShieldCheck, Video } from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n.jsx";

const Header = () => {
  const { t } = useLanguage();
  return (
    <section className="relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#0d6570] via-primary to-[#15989a] px-6 py-10 text-white shadow-[0_24px_60px_rgba(8,126,139,0.18)] sm:px-10 md:flex md:min-h-[440px] md:items-center md:px-14 lg:px-20">
      <div
        aria-hidden="true"
        className="absolute -right-20 -top-28 -z-10 h-80 w-80 rounded-full border-[48px] border-white/10"
      />
      <div className="flex flex-col items-start gap-5 py-4 md:w-[56%] md:py-12">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/90">
          <ShieldCheck aria-hidden="true" className="h-4 w-4" />
          {t("Care that fits your needs")}
        </span>
        <h1 className="max-w-xl text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl lg:text-[3.5rem]">
          {t("Your health,")}
          <br />
          <span className="text-[#c5f2ed]">{t("one appointment")}</span> {t("at a time.")}
        </h1>
        <p className="max-w-lg text-sm leading-6 text-white/80 sm:text-base">
          {t("Browse doctors, find the right specialty, and book a time that works for you—all in one place.")}
        </p>
        <div className="flex w-full flex-col gap-3 pt-1 sm:w-auto sm:flex-row">
          <a
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-primary-dark transition hover:bg-[#e9fbf8]"
            href="#speciality"
          >
            {t("Browse specialties")}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
          <Link
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
            to="/find-doctor"
          >
            <Video aria-hidden="true" className="h-4 w-4" />
            {t("Find my doctor")}
          </Link>
        </div>
      </div>
      <div className="relative mt-5 md:mt-0 md:w-[44%]">
        <img
          className="mx-auto w-full max-w-[500px] rounded-2xl object-cover object-bottom drop-shadow-2xl md:absolute md:bottom-[-4.5rem] md:right-0 md:w-[112%] md:max-w-none"
          src={assets.header_img}
          alt="Doctor ready to help with your appointment"
        />
      </div>
    </section>
  );
};

export default Header;
