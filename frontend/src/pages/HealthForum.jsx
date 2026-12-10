import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { BadgeCheck, Lock, MessageCirclePlus, Search, ShieldAlert } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import ForumQuestionCard from "../components/ForumQuestionCard.jsx";
import { forumSpecialities } from "../utils/healthForum.js";

const statusOptions = [
  ["all", "All questions"],
  ["answered", "Answered"],
  ["unanswered", "Awaiting an answer"],
];

// Health forum: patients ask, doctors whose registration was checked answer.
// Shown only to signed-in patients; the asker's name is never displayed.
const HealthForum = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "mine" ? "mine" : "community";
  const speciality = params.get("speciality") || "";
  const status = params.get("status") || "all";
  const page = Math.max(Number(params.get("page")) || 1, 1);
  const [search, setSearch] = useState(params.get("q") || "");
  const [result, setResult] = useState(null);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === undefined || (key === "page" && value === 1)) next.delete(key);
      else next.set(key, String(value));
    }
    setParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page: String(page) });
      if (tab === "community") {
        if (status !== "all") query.set("status", status);
        if (speciality) query.set("speciality", speciality);
        if (params.get("q")) query.set("q", params.get("q"));
      }
      const path = tab === "mine" ? "/api/forum/questions/mine" : "/api/forum/questions";
      const { data } = await axios.get(`${backendUrl}${path}?${query}`, { headers: { token } });
      if (data.success) setResult(data);
      else toast.error(tm(data));
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, page, params, speciality, status, tab, tm, token]);

  useEffect(() => {
    if (token) load();
  }, [load, token]);

  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;

  return (
    <main className="pb-16">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-dark via-primary to-teal-500 px-6 py-10 text-white sm:px-10 sm:py-12">
        <div aria-hidden="true" className="absolute -right-16 -top-16 h-64 w-64 rounded-full border-[28px] border-white/10" />
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/80">{t("Health forum")}</p>
        <h1 className="mt-3 max-w-2xl text-3xl font-semibold leading-tight sm:text-4xl">
          {t("Ask a doctor about your health")}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-white/85 sm:text-base">
          {t("Describe your problem and a doctor whose registration we checked will answer here. Your name is never shown.")}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-primary-dark shadow-sm transition hover:bg-primary-light"
            onClick={() => navigate(token ? "/health-forum/ask" : "/login")}
            type="button"
          >
            <MessageCirclePlus aria-hidden="true" className="h-4 w-4" />
            {t(token ? "Ask a question" : "Log in to ask a question")}
          </button>
        </div>
        <ul className="mt-8 grid gap-3 text-sm text-white/90 sm:grid-cols-3">
          <li className="flex items-start gap-2">
            <BadgeCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {t("Answers come only from doctors whose registration an admin checked.")}
          </li>
          <li className="flex items-start gap-2">
            <Lock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {t("You choose whether other patients can read your question.")}
          </li>
          <li className="flex items-start gap-2">
            <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {t("Not for emergencies. Answers are general guidance, not a diagnosis.")}
          </li>
        </ul>
      </section>

      {!token ? (
        <p className="hms-surface mt-6 p-6 text-sm leading-6 text-slate-600">
          {t("Log in to read questions and answers. Questions are only shown to signed-in patients.")}
        </p>
      ) : (
        <>
          <div className="mt-8 flex flex-wrap items-center gap-2 border-b border-slate-200">
            {[
              ["community", "Community questions"],
              ["mine", "My questions"],
            ].map(([value, label]) => (
              <button
                className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold transition ${
                  tab === value
                    ? "border-primary text-primary-dark"
                    : "border-transparent text-slate-500 hover:text-ink"
                }`}
                key={value}
                onClick={() => update({ tab: value === "mine" ? "mine" : "", page: 1 })}
                type="button"
              >
                {t(label)}
              </button>
            ))}
          </div>

          {tab === "community" && (
            <div className="mt-5 space-y-4">
              <form
                className="flex flex-col gap-3 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  update({ q: search.trim(), page: 1 });
                }}
              >
                <label className="relative flex-1">
                  <span className="sr-only">{t("Search questions")}</span>
                  <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    className="hms-control w-full ps-9"
                    maxLength={80}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("Search questions")}
                    value={search}
                  />
                </label>
                <select
                  aria-label={t("Show")}
                  className="hms-control sm:w-56"
                  onChange={(event) => update({ status: event.target.value === "all" ? "" : event.target.value, page: 1 })}
                  value={status}
                >
                  {statusOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </form>
              <div aria-label={t("Browse by speciality")} className="flex flex-wrap gap-2" role="group">
                {["", ...forumSpecialities].map((item) => (
                  <button
                    aria-pressed={speciality === item}
                    className={`rounded-full border px-3.5 py-1.5 text-sm transition ${
                      speciality === item
                        ? "border-primary bg-primary text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-primary/40 hover:text-primary-dark"
                    }`}
                    key={item || "all"}
                    onClick={() => update({ speciality: item, page: 1 })}
                    type="button"
                  >
                    {item ? t(item) : t("All")}
                  </button>
                ))}
              </div>
            </div>
          )}

          <section className="mt-6 space-y-3">
            {result === null ? (
              <p className="text-sm text-slate-500">{t("Loading...")}</p>
            ) : result.questions.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                {t(tab === "mine" ? "You have not asked any questions yet." : "No questions match these filters yet.")}
              </p>
            ) : (
              result.questions.map((question) => <ForumQuestionCard key={question._id} question={question} />)
            )}
          </section>

          {result && pages > 1 && (
            <nav aria-label={t("Pages")} className="mt-6 flex items-center justify-center gap-3 text-sm">
              <button
                className="hms-button-secondary"
                disabled={page <= 1}
                onClick={() => update({ page: page - 1 })}
                type="button"
              >
                {t("Previous")}
              </button>
              <span className="text-slate-500">
                {page} / {pages}
              </span>
              <button
                className="hms-button-secondary"
                disabled={page >= pages}
                onClick={() => update({ page: page + 1 })}
                type="button"
              >
                {t("Next")}
              </button>
            </nav>
          )}
        </>
      )}
    </main>
  );
};

export default HealthForum;
