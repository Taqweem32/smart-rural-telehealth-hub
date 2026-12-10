import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import { askingForLabels, formatForumDate, forumSpecialities, genderLabels } from "../../utils/healthForum.js";

const statusOptions = [
  ["unanswered", "Awaiting an answer"],
  ["all", "All questions"],
  ["answered", "Answered"],
  ["mine", "Answered by me"],
];

// Health forum questions for doctors. The asker is never shown.
const ForumQuestions = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [status, setStatus] = useState("unanswered");
  const [speciality, setSpeciality] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ status, page: String(page) });
      if (speciality) query.set("speciality", speciality);
      const { data } = await axios.get(`${backendUrl}/api/doctor/forum/questions?${query}`, {
        headers: { dToken },
      });
      if (data.success) setResult(data);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  }, [backendUrl, dToken, page, speciality, status, tm]);

  useEffect(() => {
    if (dToken) load();
  }, [dToken, load]);

  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;

  return (
    <main className="w-full max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Health forum")}</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Patient questions")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            {t("Answer with general guidance. Do not diagnose or prescribe here; ask the patient to book a consultation when they need an examination or medicines.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label={t("Show")}
            className="hms-control"
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
            }}
          >
            {statusOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Speciality")}
            className="hms-control"
            value={speciality}
            onChange={(event) => {
              setPage(1);
              setSpeciality(event.target.value);
            }}
          >
            <option value="">{t("All specialities")}</option>
            {forumSpecialities.map((item) => (
              <option key={item} value={item}>
                {t(item)}
              </option>
            ))}
          </select>
        </div>
      </header>

      {result && !result.canAnswer && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {t("You can read questions, but only doctors whose registration an admin checked can answer. Submit your registration details from your profile.")}
        </p>
      )}

      <section className="space-y-3">
        {result === null ? (
          <p className="text-sm text-slate-500">{t("Loading...")}</p>
        ) : result.questions.length === 0 ? (
          <p className="hms-surface p-5 text-sm text-slate-500">{t("No questions here right now.")}</p>
        ) : (
          result.questions.map((question) => (
            <Link
              className="hms-surface block p-4 transition hover:border-primary/40"
              key={question._id}
              to={`/doctor/forum/${question._id}`}
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-full px-2.5 py-1 font-semibold ${
                    question.answerCount > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {question.answerCount > 0 ? `${t("Answers")}: ${question.answerCount}` : t("Awaiting an answer")}
                </span>
                {question.answeredByMe && (
                  <span className="rounded-full bg-primary-light px-2.5 py-1 font-semibold text-primary-dark">
                    {t("You answered")}
                  </span>
                )}
                {question.speciality && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{t(question.speciality)}</span>
                )}
                <span className="ms-auto text-slate-400">{formatForumDate(question.createdAt, language)}</span>
              </div>
              <h2 className="mt-2 font-semibold text-ink">{question.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">{question.details}</p>
              <p className="mt-2 text-xs text-slate-500">
                {t(askingForLabels[question.patient?.askingFor] || "")} · {t(genderLabels[question.patient?.gender] || "")},{" "}
                {question.patient?.age} {t("years")}
                {question.city ? ` · ${question.city}` : ""}
              </p>
            </Link>
          ))
        )}
      </section>

      {result && pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <button className="hms-button-secondary" disabled={page <= 1} type="button" onClick={() => setPage(page - 1)}>
            {t("Previous")}
          </button>
          <span className="text-slate-500">
            {page} / {pages}
          </span>
          <button className="hms-button-secondary" disabled={page >= pages} type="button" onClick={() => setPage(page + 1)}>
            {t("Next")}
          </button>
        </div>
      )}
    </main>
  );
};

export default ForumQuestions;
