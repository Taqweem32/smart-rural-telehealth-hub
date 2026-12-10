import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import { askingForLabels, formatForumDate, genderLabels } from "../../utils/healthForum.js";

// One forum question for a doctor: the details, every visible answer and a
// form to answer once. Answers cannot be edited, so the record stays as said.
const ForumAnswer = () => {
  const { questionId } = useParams();
  const { t, tm, language } = useLanguage();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const [data, setData] = useState(null);
  const [missing, setMissing] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: response } = await axios.get(`${backendUrl}/api/doctor/forum/questions/${questionId}`, {
        headers: { dToken },
      });
      if (response.success) setData(response);
      else setMissing(true);
    } catch (error) {
      if (error.response?.status === 404) setMissing(true);
      else toast.error(tm(error));
    }
  }, [backendUrl, dToken, questionId, tm]);

  useEffect(() => {
    if (dToken) load();
  }, [dToken, load]);

  const submit = async (event) => {
    event.preventDefault();
    if (!window.confirm(t("Post this answer? Answers cannot be edited afterwards."))) return;
    setBusy(true);
    try {
      const { data: response } = await axios.post(
        `${backendUrl}/api/doctor/forum/answers`,
        { questionId, body },
        { headers: { dToken } }
      );
      if (response.success) {
        toast.success(tm(response));
        setBody("");
        await load();
      } else {
        toast.error(tm(response));
      }
    } catch (error) {
      toast.error(tm(error));
    } finally {
      setBusy(false);
    }
  };

  if (missing) {
    return (
      <main className="p-4 sm:p-6 lg:p-8">
        <p className="text-sm text-slate-600">{t("This question is not available.")}</p>
        <Link className="hms-button-secondary mt-4 inline-flex" to="/doctor/forum">
          {t("Back to questions")}
        </Link>
      </main>
    );
  }
  if (!data) return <main className="p-8 text-sm text-slate-500">{t("Loading...")}</main>;

  const { question, answers, canAnswer } = data;
  const answeredByMe = answers.some((answer) => answer.mine);

  return (
    <main className="w-full max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <Link className="text-sm font-medium text-slate-500 hover:text-primary-dark" to="/doctor/forum">
        ← {t("Back to questions")}
      </Link>

      <article className="hms-surface p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {question.speciality && (
            <span className="rounded-full bg-primary-light px-2.5 py-1 font-medium text-primary-dark">{t(question.speciality)}</span>
          )}
          <span className="ms-auto">{formatForumDate(question.createdAt, language)}</span>
        </div>
        <h1 className="mt-2 text-xl font-semibold text-ink">{question.title}</h1>
        <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-700">{question.details}</p>
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          {t(askingForLabels[question.patient?.askingFor] || "")} · {t(genderLabels[question.patient?.gender] || "")},{" "}
          {question.patient?.age} {t("years")}
          {question.city ? ` · ${question.city}` : ""}
        </p>
        <p className="mt-2 text-xs text-slate-400">{t("Patient-reported; not verified. The patient's identity is not shown.")}</p>
      </article>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink">{t("Answers")} ({answers.length})</h2>
        {answers.length === 0 && <p className="text-sm text-slate-500">{t("No answers yet.")}</p>}
        {answers.map((answer) => (
          <article className={`hms-surface p-4 ${answer.mine ? "border-primary/40" : ""}`} key={answer._id}>
            <p className="text-sm font-semibold text-ink">
              {answer.doctorName}
              {answer.doctorSpeciality ? ` · ${t(answer.doctorSpeciality)}` : ""}
              {answer.mine ? ` · ${t("Your answer")}` : ""}
            </p>
            <p className="text-xs text-slate-400">
              {formatForumDate(answer.createdAt, language)}
              {answer.hidden ? ` · ${t("Hidden by moderators")}` : ""}
            </p>
            <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">{answer.body}</p>
          </article>
        ))}
      </section>

      {answeredByMe ? null : canAnswer ? (
        <form className="hms-surface space-y-3 p-5" onSubmit={submit}>
          <label className="block">
            <span className="text-sm font-semibold text-ink">{t("Your answer")}</span>
            <textarea
              className="hms-control mt-2 min-h-40 w-full"
              maxLength={3000}
              onChange={(event) => setBody(event.target.value)}
              required
              value={body}
            />
          </label>
          <p className="text-xs leading-5 text-slate-500">
            {t("General guidance only. Do not diagnose or prescribe here. If the problem may be an emergency, tell the patient to contact emergency services now.")}
          </p>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400">{body.trim().length}/3000</span>
            <button className="hms-button-primary" disabled={busy || body.trim().length < 20} type="submit">
              {t(busy ? "Posting..." : "Post answer")}
            </button>
          </div>
        </form>
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {t("You can read questions, but only doctors whose registration an admin checked can answer. Submit your registration details from your profile.")}
        </p>
      )}
    </main>
  );
};

export default ForumAnswer;
