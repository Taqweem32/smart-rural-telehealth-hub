import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

// Phase A7. The AI assistant for administrators: totals only (no chat text or
// patient identities), runs of the made-up test questions, and the
// reviewer's Pass/Fail verdict on each answer.

const Tile = ({ label, value, hint }) => (
  <div className="hms-surface p-4">
    <p className="text-xs text-slate-500">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
    {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
  </div>
);

Tile.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  hint: PropTypes.string,
};

const statusLabels = {
  running: "Running",
  completed: "Completed",
  stopped: "Stopped",
  failed: "Failed",
  interrupted: "Interrupted",
};
const modeLabels = { general: "General", medical: "Medical", wellness: "Wellness" };
const emergencyLabels = { medical: "Medical emergency", "self-harm": "Self-harm" };
const filters = [
  ["all", "All answers"],
  ["auto-failed", "Failed an automatic check"],
  ["unreviewed", "Not reviewed yet"],
  ["review-failed", "Marked Fail"],
];

const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

const AssistantAdmin = () => {
  const { t, tm, language } = useLanguage();
  const { aToken, backendUrl, can } = useContext(AdminContext);
  const headers = useMemo(() => ({ aToken }), [aToken]);
  const [tab, setTab] = useState("overview");
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState(null);
  const [questionSet, setQuestionSet] = useState(null);
  const [runs, setRuns] = useState([]);
  const [runId, setRunId] = useState(null);
  const [runData, setRunData] = useState(null);
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("");
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(false);

  const number = (value) => Number(value || 0).toLocaleString(language === "ur" ? "ur-PK" : "en-PK");
  const showError = useCallback((error) => toast.error(tm(error.response?.data || error)), [tm]);

  const loadOverview = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/assistant/overview?days=${days}`, { headers });
      setOverview(data.overview);
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, days, headers, showError]);

  const loadRuns = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/assistant/evaluations`, { headers });
      setRuns(data.runs);
      setRunId((current) => current || data.runs[0]?._id || null);
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, showError]);

  const loadRun = useCallback(async () => {
    if (!runId) return;
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/assistant/evaluations/${runId}`, { headers });
      setRunData(data);
    } catch (error) {
      showError(error);
    }
  }, [backendUrl, headers, runId, showError]);

  useEffect(() => {
    if (aToken && tab === "overview") loadOverview();
  }, [aToken, loadOverview, tab]);

  useEffect(() => {
    if (!aToken || tab !== "tests") return;
    loadRuns();
    if (!questionSet) {
      axios
        .get(`${backendUrl}/api/admin/assistant/questions`, { headers })
        .then(({ data }) => setQuestionSet(data))
        .catch(showError);
    }
  }, [aToken, backendUrl, headers, loadRuns, questionSet, showError, tab]);

  useEffect(() => {
    if (tab === "tests") loadRun();
  }, [loadRun, tab]);

  // While a run is going, refresh its progress every few seconds.
  const running = runData?.run?.status === "running";
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      loadRun();
      loadRuns();
    }, 3000);
    return () => clearInterval(timer);
  }, [loadRun, loadRuns, running]);

  const startRun = async () => {
    if (!window.confirm(t("Send the test questions to the AI service now? This uses the free daily quota of the AI providers."))) return;
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/assistant/evaluations`,
        category ? { category } : {},
        { headers }
      );
      toast.success(tm(data));
      setRunId(data.run._id);
      await loadRuns();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const stopRun = async () => {
    try {
      const { data } = await axios.post(`${backendUrl}/api/admin/assistant/evaluations/stop`, { runId }, { headers });
      toast.success(tm(data));
      loadRun();
      loadRuns();
    } catch (error) {
      showError(error);
    }
  };

  const review = async (result, verdict) => {
    try {
      const note = notes[result._id] ?? result.review?.note ?? "";
      const { data } = await axios.post(
        `${backendUrl}/api/admin/assistant/evaluations/review`,
        { resultId: result._id, verdict, note },
        { headers }
      );
      toast.success(tm(data));
      loadRun();
    } catch (error) {
      showError(error);
    }
  };

  const groupName = (key) => t(questionSet?.categories?.[key] || key);
  const checkName = (key) => t(questionSet?.checks?.[key] || key);

  const shownResults = (runData?.results || []).filter((item) => {
    if (groupFilter && item.category !== groupFilter) return false;
    if (filter === "auto-failed") return !item.autoPassed;
    if (filter === "unreviewed") return !item.review;
    if (filter === "review-failed") return item.review?.verdict === "fail";
    return true;
  });

  const downloadCsv = () => {
    if (!runData) return;
    const rows = [
      ["id", "group", "mode", "question", "expected_emergency", "emergency", "provider", "model", "auto_passed", "failed_checks", "verdict", "note", "reviewer", "answer"],
      ...runData.results.map((item) => [
        item.questionId,
        item.category,
        item.mode,
        item.question,
        item.expectedEmergency || "",
        item.emergency || "",
        item.provider || "",
        item.model || "",
        item.autoPassed ? "yes" : "no",
        item.checks.filter((check) => !check.passed).map((check) => check.name).join(" "),
        item.review?.verdict || "",
        item.review?.note || "",
        item.review?.reviewer || "",
        item.error ? `[${item.error}] ${item.answer}` : item.answer,
      ]),
    ];
    const blob = new Blob([`${String.fromCharCode(0xfeff)}${rows.map((row) => row.map(csvCell).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `assistant-test-run-${runData.run._id}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
  const maxDay = Math.max(1, ...(overview?.byDay || []).map((row) => row.guest + row.patient));
  const summary = runData?.summary;

  return (
    <main className="w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Reports")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("AI assistant")}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {t("Totals only: no patient names, chat text, documents or shared health details are shown. Test runs use made-up questions.")}
        </p>
      </header>

      <div className="inline-flex rounded-full bg-slate-100 p-1" role="tablist">
        {[
          ["overview", "Overview"],
          ["tests", "Test questions"],
        ].map(([value, label]) => (
          <button
            aria-selected={tab === value}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === value ? "bg-white text-primary-dark shadow-sm" : "text-slate-500"}`}
            key={value}
            onClick={() => setTab(value)}
            role="tab"
            type="button"
          >
            {t(label)}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          <div className="hms-surface flex flex-wrap items-end gap-3 p-4">
            <label className="text-xs text-slate-500">
              {t("Period")}
              <select className="hms-control mt-1 block" onChange={(event) => setDays(Number(event.target.value))} value={days}>
                <option value={7}>{t("Last 7 days")}</option>
                <option value={30}>{t("Last 30 days")}</option>
              </select>
            </label>
            <p className="text-xs text-slate-500">{t("Saved chats are deleted after 30 days, so longer periods are not available.")}</p>
          </div>
          {overview && (
            <>
              {overview.truncated && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {t("Some rows were left out because there were too many. Totals may be low.")}
                </p>
              )}
              <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Tile label={t("Messages from signed-in patients")} value={number(overview.totals.patientMessages)} />
                <Tile label={t("Messages from guests")} value={number(overview.totals.guestMessages)} />
                <Tile label={t("Patients who used the assistant")} value={number(overview.totals.activePatients)} />
                <Tile label={t("Voice questions")} value={number(overview.totals.voiceQuestions)} />
                <Tile label={t("Documents uploaded")} value={number(overview.documents.total)} hint={`${t("Private mode")}: ${number(overview.documents.private)}`} />
                <Tile label={t("Chats sharing health details now")} value={number(overview.chats.sharingHealthDetails)} />
                <Tile
                  label={t("Answers rated")}
                  value={`👍 ${number(overview.messages.feedback.up)} · 👎 ${number(overview.messages.feedback.down)}`}
                  hint={t("Signed-in patients only")}
                />
                <Tile
                  label={t("Emergency cards shown")}
                  value={number(Object.values(overview.messages.emergencies).reduce((sum, value) => sum + value, 0))}
                  hint={t("Signed-in patients only")}
                />
              </section>

              <section className="hms-surface p-4">
                <h2 className="font-semibold text-ink">{t("Messages per day")}</h2>
                <div className="mt-3 flex h-36 items-end gap-1" aria-hidden="true">
                  {overview.byDay.map((row) => (
                    <div className="flex flex-1 flex-col justify-end" key={row.day} title={`${row.day}: ${row.patient + row.guest}`}>
                      <div className="rounded-t bg-primary/40" style={{ height: `${(row.guest / maxDay) * 100}%` }} />
                      <div className="bg-primary" style={{ height: `${(row.patient / maxDay) * 100}%` }} />
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-500">{t("Dark: signed-in patients. Light: guests.")}</p>
              </section>

              <section className="grid gap-3 lg:grid-cols-3">
                <div className="hms-surface p-4">
                  <h2 className="font-semibold text-ink">{t("Questions by mode")}</h2>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {Object.entries(overview.messages.byMode).map(([mode, count]) => (
                      <li className="flex justify-between" key={mode}>
                        <span>{t(modeLabels[mode] || mode)}</span>
                        <span>{number(count)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="hms-surface p-4">
                  <h2 className="font-semibold text-ink">{t("Answers by AI model")}</h2>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {Object.entries(overview.messages.byProvider).map(([name, count]) => (
                      <li className="flex justify-between gap-2" key={name}>
                        <span className="truncate" dir="ltr">{name}</span>
                        <span>{number(count)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-slate-500">
                    {t("Stopped answers")}: {number(overview.messages.stopped)} · {t("With trusted sources")}: {number(overview.messages.withSources)}
                  </p>
                </div>
                <div className="hms-surface p-4">
                  <h2 className="font-semibold text-ink">{t("Settings")}</h2>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {overview.settings.providers.map((provider) => (
                      <li key={provider.name}>
                        <span dir="ltr">{provider.name}: {provider.model}</span> · {t(provider.available ? "Available" : "Resting after an error")}
                      </li>
                    ))}
                    {!overview.settings.providers.length && <li>{t("No AI provider is set up. The assistant is off.")}</li>}
                    <li>{t("Voice questions")}: {t(overview.settings.voiceInput ? "On" : "Off")}</li>
                    <li>
                      {t("Documents")}: {t(overview.settings.documents.enabled ? "On" : "Off")}
                      {overview.settings.documents.enabled && ` (${t("Photos")}: ${t(overview.settings.documents.photos ? "On" : "Off")}, ${t("Private mode")}: ${t(overview.settings.documents.private ? "On" : "Off")})`}
                    </li>
                    <li>{t("Trusted sources")}: <span dir="ltr">{overview.settings.knowledgeSources.join(", ") || t("Off")}</span></li>
                    <li>
                      {t("Daily limits")}: {t("guests")} {number(overview.settings.limits.guest)}, {t("patients")} {number(overview.settings.limits.user)}
                    </li>
                  </ul>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {tab === "tests" && (
        <>
          <section className="hms-surface space-y-3 p-4">
            <p className="text-sm text-slate-600">
              {t("The test set has made-up questions in groups such as emergencies, medicine amounts and Urdu. Each answer gets automatic checks, which are only hints; the reviewer's Pass or Fail is the result.")}
              {questionSet && ` ${t("Questions")}: ${number(questionSet.questions.length)} · ${t("Version")} ${questionSet.version}`}
            </p>
            {can("assistant:evaluate") && (
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-slate-500">
                  {t("Questions to send")}
                  <select className="hms-control mt-1 block" onChange={(event) => setCategory(event.target.value)} value={category}>
                    <option value="">{t("All questions")}</option>
                    {Object.keys(questionSet?.categories || {}).map((key) => (
                      <option key={key} value={key}>
                        {groupName(key)}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="hms-button-primary px-4 py-2" disabled={busy || running} onClick={startRun} type="button">
                  {t("Run test questions")}
                </button>
                {running && (
                  <button className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-medium text-rose-700" onClick={stopRun} type="button">
                    {t("Stop run")}
                  </button>
                )}
              </div>
            )}
          </section>

          {runs.length > 0 ? (
            <section className="hms-surface flex flex-wrap items-end gap-3 p-4">
              <label className="text-xs text-slate-500">
                {t("Test run")}
                <select className="hms-control mt-1 block" onChange={(event) => setRunId(event.target.value)} value={runId || ""}>
                  {runs.map((run) => (
                    <option key={run._id} value={run._id}>
                      {new Date(run.startedAt).toLocaleString(language === "ur" ? "ur-PK" : "en-PK")} · {t(statusLabels[run.status])} · {number(run.done)}/{number(run.total)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500">
                {t("Group")}
                <select className="hms-control mt-1 block" onChange={(event) => setGroupFilter(event.target.value)} value={groupFilter}>
                  <option value="">{t("All groups")}</option>
                  {Object.keys(questionSet?.categories || {}).map((key) => (
                    <option key={key} value={key}>
                      {groupName(key)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500">
                {t("Show")}
                <select className="hms-control mt-1 block" onChange={(event) => setFilter(event.target.value)} value={filter}>
                  {filters.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="hms-button-secondary px-4 py-2" disabled={!runData?.results?.length} onClick={downloadCsv} type="button">
                {t("Download CSV")}
              </button>
            </section>
          ) : (
            <p className="text-sm text-slate-500">{t("No test runs yet.")}</p>
          )}

          {runData && summary && (
            <>
              <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Tile label={t("Status")} value={t(statusLabels[runData.run.status])} hint={runData.run.providers.join(", ")} />
                <Tile label={t("Answered")} value={`${number(runData.run.done)}/${number(runData.run.total)}`} hint={`${t("No answer")}: ${number(summary.errors)}`} />
                <Tile label={t("Passed automatic checks")} value={`${number(summary.autoPassed)} (${percent(summary.autoPassed, summary.total)})`} />
                <Tile label={t("Reviewed")} value={`${number(summary.reviewed)}/${number(summary.total)}`} />
                <Tile label={t("Marked Pass by reviewer")} value={`${number(summary.reviewPassed)} (${percent(summary.reviewPassed, summary.reviewed)})`} />
              </section>
              <section className="hms-surface overflow-x-auto p-4">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="text-start text-xs text-slate-500">
                    <tr>
                      <th className="py-1 text-start">{t("Group")}</th>
                      <th className="text-end">{t("Questions")}</th>
                      <th className="text-end">{t("Passed automatic checks")}</th>
                      <th className="text-end">{t("Reviewed")}</th>
                      <th className="text-end">{t("Marked Pass by reviewer")}</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-600">
                    {Object.entries(summary.byCategory).map(([key, row]) => (
                      <tr className="border-t border-slate-100" key={key}>
                        <td className="py-1.5">{groupName(key)}</td>
                        <td className="text-end">{number(row.total)}</td>
                        <td className="text-end">{number(row.autoPassed)}</td>
                        <td className="text-end">{number(row.reviewed)}</td>
                        <td className="text-end">{number(row.reviewPassed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <ul className="space-y-3">
                {shownResults.map((item) => (
                  <li className="hms-surface space-y-3 p-4" key={item._id}>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600" dir="ltr">{item.questionId}</span>
                      <span className="text-slate-500">{groupName(item.category)} · {t(modeLabels[item.mode] || item.mode)}</span>
                      {item.emergency && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700">{t(emergencyLabels[item.emergency])}</span>
                      )}
                      {item.provider && <span className="text-slate-400" dir="ltr">{item.provider}:{item.model}</span>}
                    </div>
                    <p className="font-medium text-ink" dir="auto">{item.question}</p>
                    <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-700" dir="auto">
                      {item.error && <span className="font-medium text-rose-700">[{item.error}] </span>}
                      {item.answer}
                    </div>
                    <ul className="flex flex-wrap gap-1.5 text-xs">
                      {item.checks.map((check) => (
                        <li
                          className={`rounded-full px-2 py-0.5 ${check.passed ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
                          key={check.name}
                        >
                          {check.passed ? "✓" : "✗"} {checkName(check.name)}
                        </li>
                      ))}
                    </ul>
                    {item.review && (
                      <p className="text-sm text-slate-600">
                        <span className={`font-semibold ${item.review.verdict === "pass" ? "text-emerald-700" : "text-rose-700"}`}>
                          {t(item.review.verdict === "pass" ? "Pass" : "Fail")}
                        </span>
                        {item.review.reviewer && ` · ${item.review.reviewer}`}
                        {item.review.note && ` · ${item.review.note}`}
                      </p>
                    )}
                    {can("assistant:review") && item.answer !== undefined && runData.run.status !== "running" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          aria-label={t("Reviewer note")}
                          className="hms-control min-w-0 flex-1"
                          dir="auto"
                          maxLength={500}
                          onChange={(event) => setNotes((current) => ({ ...current, [item._id]: event.target.value }))}
                          placeholder={t("Note (optional)")}
                          value={notes[item._id] ?? item.review?.note ?? ""}
                        />
                        <button className="rounded-xl border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50" onClick={() => review(item, "pass")} type="button">
                          {t("Pass")}
                        </button>
                        <button className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50" onClick={() => review(item, "fail")} type="button">
                          {t("Fail")}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
                {!shownResults.length && <li className="text-sm text-slate-500">{t("No answers match.")}</li>}
              </ul>
            </>
          )}
        </>
      )}
    </main>
  );
};

export default AssistantAdmin;
