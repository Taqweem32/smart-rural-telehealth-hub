import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import { askingForLabels, formatForumDate, genderLabels } from "../../utils/healthForum.js";

// Health forum moderation. Hiding keeps the post (with a reason) so the
// decision can be audited and reversed; nothing is deleted. Askers are never
// identified here.
const ForumModeration = () => {
  const { t, tm, language } = useLanguage();
  const { aToken, backendUrl, can } = useContext(AdminContext);
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ status, page: String(page) });
      const { data } = await axios.get(`${backendUrl}/api/admin/forum?${query}`, { headers: { aToken } });
      if (data.success) setResult(data);
      else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  }, [aToken, backendUrl, page, status, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);

  const moderate = async (kind, post) => {
    const hidden = !post.hidden;
    let reason = "";
    if (hidden) {
      reason = window.prompt(t("Why is this post being hidden?")) || "";
      if (!reason.trim()) return;
    }
    setBusyId(post._id);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/forum/moderate`,
        { kind, id: post._id, hidden, reason },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        load();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusyId("");
    }
  };

  const canModerate = can("forum:moderate");
  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;
  const hideButton = (kind, post) =>
    canModerate && (
      <button
        className="hms-button-secondary shrink-0"
        disabled={busyId === post._id}
        type="button"
        onClick={() => moderate(kind, post)}
      >
        {t(post.hidden ? "Show again" : "Hide")}
      </button>
    );

  return (
    <main className="w-full max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Quality")}</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Health forum")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            {t("Hide questions or answers that contain personal details, abuse, advertising or unsafe advice. Hidden posts are kept and can be shown again.")}
          </p>
        </div>
        <select
          className="hms-control"
          value={status}
          onChange={(event) => {
            setPage(1);
            setStatus(event.target.value);
          }}
        >
          <option value="all">{t("All questions")}</option>
          <option value="visible">{t("Visible")}</option>
          <option value="hidden">{t("Hidden")}</option>
        </select>
      </header>

      <section className="space-y-3">
        {result === null ? (
          <p className="text-sm text-slate-500">{t("Loading...")}</p>
        ) : result.questions.length === 0 ? (
          <p className="hms-surface p-5 text-sm text-slate-500">{t("No questions found.")}</p>
        ) : (
          result.questions.map((question) => (
            <article className="hms-surface space-y-3 p-4 text-sm" key={question._id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-400">
                    {formatForumDate(question.createdAt, language)} ·{" "}
                    {t(question.visibility === "community" ? "Shared with other patients" : "Doctors only")}
                    {question.removed ? ` · ${t("Removed by the patient")}` : ""}
                    {question.hidden ? ` · ${t("Hidden")}: ${question.hiddenReason}` : ""}
                  </p>
                  <h2 className="mt-1 font-semibold text-ink">{question.title}</h2>
                  <p className="mt-1 whitespace-pre-line text-slate-600">{question.details}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {t(askingForLabels[question.patient?.askingFor] || "")} · {t(genderLabels[question.patient?.gender] || "")},{" "}
                    {question.patient?.age} {t("years")}
                    {question.speciality ? ` · ${t(question.speciality)}` : ""}
                    {question.city ? ` · ${question.city}` : ""}
                  </p>
                </div>
                {hideButton("question", question)}
              </div>
              {question.answers.length > 0 && (
                <ul className="space-y-2 border-s-2 border-slate-100 ps-4">
                  {question.answers.map((answer) => (
                    <li className="flex flex-wrap items-start justify-between gap-3" key={answer._id}>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-ink">
                          {answer.doctorName}
                          <span className="ms-2 text-xs font-normal text-slate-400">
                            {formatForumDate(answer.createdAt, language)}
                            {answer.hidden ? ` · ${t("Hidden")}: ${answer.hiddenReason}` : ""}
                          </span>
                        </p>
                        <p className="mt-0.5 whitespace-pre-line text-slate-600">{answer.body}</p>
                      </div>
                      {hideButton("answer", answer)}
                    </li>
                  ))}
                </ul>
              )}
            </article>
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

export default ForumModeration;
