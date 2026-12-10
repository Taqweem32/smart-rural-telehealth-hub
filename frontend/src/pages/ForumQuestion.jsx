import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { ArrowLeft, BadgeCheck, CalendarPlus, Clock, Info } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { askingForLabels, genderLabels, timeAgo } from "../utils/healthForum.js";

// One forum question with the doctors' answers.
const ForumQuestion = () => {
  const { questionId } = useParams();
  const { t, tm, language } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [data, setData] = useState(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: response } = await axios.get(`${backendUrl}/api/forum/questions/${questionId}`, {
        headers: { token },
      });
      if (response.success) setData(response);
      else setMissing(true);
    } catch (error) {
      if (error.response?.status === 404) setMissing(true);
      else toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, questionId, tm, token]);

  useEffect(() => {
    if (token) load();
  }, [load, token]);

  // Open each question at the top (the app keeps scroll between pages).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [questionId]);

  const remove = async () => {
    if (!window.confirm(t("Remove this question? Doctors and other patients will no longer see it."))) return;
    setBusy(true);
    try {
      const { data: response } = await axios.post(
        `${backendUrl}/api/forum/questions/remove`,
        { questionId },
        { headers: { token } }
      );
      if (response.success) {
        toast.success(tm(response));
        navigate("/health-forum?tab=mine", { replace: true });
      } else {
        toast.error(tm(response));
      }
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setBusy(false);
    }
  };

  if (!token) return <main className="py-12 text-center">{t("Please log in to continue.")}</main>;
  if (missing) {
    return (
      <main className="mx-auto max-w-3xl py-12 text-center text-sm text-slate-600">
        <p>{t("This question is not available.")}</p>
        <Link className="hms-button-secondary mt-4 inline-flex" to="/health-forum">
          {t("Back to the health forum")}
        </Link>
      </main>
    );
  }
  if (!data) return <main className="py-12 text-center text-sm text-slate-500">{t("Loading...")}</main>;

  const { question, answers } = data;
  return (
    <main className="mx-auto max-w-3xl pb-16">
      <Link className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-primary-dark" to="/health-forum">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {t("Health forum")}
      </Link>

      <article className="hms-surface mt-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {question.speciality && (
            <span className="rounded-full bg-primary-light px-2.5 py-1 font-medium text-primary-dark">{t(question.speciality)}</span>
          )}
          {question.mine && (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600">
              {t(question.visibility === "community" ? "Shared with other patients" : "Only doctors and you can see this")}
            </span>
          )}
          {question.hidden && (
            <span className="rounded-full bg-rose-50 px-2.5 py-1 font-medium text-rose-700">{t("Hidden by moderators")}</span>
          )}
          <span className="ms-auto text-slate-400">{timeAgo(question.createdAt, language)}</span>
        </div>
        <h1 className="mt-3 text-xl font-semibold leading-7 text-ink sm:text-2xl">{question.title}</h1>
        <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-700">{question.details}</p>
        <dl className="mt-5 grid gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-400">{t("Asking for")}</dt>
            <dd className="mt-0.5 font-medium text-ink">{t(askingForLabels[question.patient?.askingFor] || "")}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-400">{t("Patient")}</dt>
            <dd className="mt-0.5 font-medium text-ink">
              {t(genderLabels[question.patient?.gender] || "")}, {question.patient?.age} {t("years")}
            </dd>
          </div>
          {question.city && (
            <div>
              <dt className="text-xs uppercase tracking-wide text-slate-400">{t("Location")}</dt>
              <dd className="mt-0.5 font-medium text-ink">{question.city}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-xs text-slate-400">{t("Details are written by the patient and have not been checked.")}</p>
        {question.mine && (
          <div className="mt-4 flex justify-end">
            <button
              className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              disabled={busy}
              onClick={remove}
              type="button"
            >
              {t("Remove question")}
            </button>
          </div>
        )}
      </article>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-ink">
          {answers.length > 0
            ? `${answers.length} ${t(answers.length === 1 ? "doctor answer" : "doctor answers")}`
            : t("Doctor answers")}
        </h2>
        {answers.length === 0 ? (
          <p className="mt-3 flex items-start gap-3 rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-sm leading-6 text-slate-600">
            <Clock aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            {t("No answer yet. You will get a notification when a doctor answers.")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {answers.map((answer) => (
              <li className="hms-surface p-5" key={answer._id}>
                <div className="flex items-center gap-3">
                  {answer.doctorImage ? (
                    <img alt="" className="h-11 w-11 rounded-full bg-primary-light object-cover" src={answer.doctorImage} />
                  ) : (
                    <span className="h-11 w-11 rounded-full bg-primary-light" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{answer.doctorName}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      {answer.doctorSpeciality && <span>{t(answer.doctorSpeciality)}</span>}
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" />
                        {t("Registration checked")}
                      </span>
                    </p>
                  </div>
                  <span className="ms-auto text-xs text-slate-400">{timeAgo(answer.createdAt, language)}</span>
                </div>
                <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{answer.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside className="mt-8 flex flex-col gap-4 rounded-2xl border border-primary/20 bg-primary-light/60 p-5 sm:flex-row sm:items-center">
        <Info aria-hidden="true" className="h-5 w-5 shrink-0 text-primary-dark" />
        <p className="flex-1 text-sm leading-6 text-slate-700">
          {t("Forum answers are general guidance, not a diagnosis or prescription. For an examination or medicines, book a consultation.")}
        </p>
        <Link className="hms-button-primary inline-flex items-center gap-2 whitespace-nowrap" to="/doctors">
          <CalendarPlus aria-hidden="true" className="h-4 w-4" />
          {t("Book a consultation")}
        </Link>
      </aside>
    </main>
  );
};

export default ForumQuestion;
