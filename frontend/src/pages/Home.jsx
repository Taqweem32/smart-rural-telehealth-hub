import Header from "../components/Header";
import SpecialityMenu from "../components/SpecialityMenu";
import TopDoctors from "../components/TopDoctors";
import Banner from "../components/Banner";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarCheck, Clock3, Video } from "lucide-react";
import { useLanguage } from "../i18n.jsx";

const Home = () => {
  const { t } = useLanguage();
  return (
    <main className="pb-8">
      <Header />
      <section className="my-12 grid gap-4 sm:grid-cols-3">
        {[
          {
            icon: CalendarCheck,
            title: t("Choose your doctor"),
            detail: t("Browse care specialties and doctor profiles."),
          },
          {
            icon: Clock3,
            title: t("Pick a convenient time"),
            detail: t("Request the appointment time that suits you."),
          },
          {
            icon: Video,
            title: t("Meet online"),
            detail: t("Join your visit from the appointments page."),
          },
        ].map(({ icon: Icon, title, detail }, index) => (
          <div
            className="hms-surface flex items-start gap-4 p-5 sm:p-6"
            key={title}
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-light text-primary">
              <Icon aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Step 0{index + 1}
              </span>
              <h2 className="mt-1 font-semibold text-ink">{title}</h2>
              <p className="mt-1 text-sm leading-5 text-slate-500">{detail}</p>
            </div>
          </div>
        ))}
      </section>
      <section className="my-12 overflow-hidden rounded-3xl bg-ink px-6 py-8 text-white sm:px-10 sm:py-10">
        <div className="relative flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div className="absolute -right-8 -top-28 h-64 w-64 rounded-full border-[40px] border-white/5" />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9ee0d9]">
              {t("Need help choosing?")}
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              {t("Find a doctor who fits your needs.")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/70">
              {t("Share your care needs and preferences to explore relevant specialties and available appointment times.")}
            </p>
          </div>
          <Link
            to="/find-doctor"
            className="relative inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:bg-primary-light"
          >
            {t("Find a doctor")}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </section>
      <SpecialityMenu />
      <TopDoctors />
      <Banner />
    </main>
  );
};

export default Home;
