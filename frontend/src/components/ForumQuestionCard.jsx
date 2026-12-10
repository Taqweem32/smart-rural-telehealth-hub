import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { MessageCircle, Stethoscope } from "lucide-react";
import { useLanguage } from "../i18n.jsx";
import { askingForLabels, genderLabels, timeAgo } from "../utils/healthForum.js";

// One question in a forum list. The asker is never named.
const ForumQuestionCard = ({ question }) => {
  const { t, language } = useLanguage();
  const answered = question.answerCount > 0;
  return (
    <Link
      className="hms-surface block p-5 transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
      to={`/health-forum/questions/${question._id}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded-full px-2.5 py-1 font-semibold ${
            answered ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
          }`}
        >
          {answered
            ? `${question.answerCount} ${t(question.answerCount === 1 ? "doctor answer" : "doctor answers")}`
            : t("Awaiting an answer")}
        </span>
        {question.speciality && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-light px-2.5 py-1 font-medium text-primary-dark">
            <Stethoscope aria-hidden="true" className="h-3.5 w-3.5" />
            {t(question.speciality)}
          </span>
        )}
        {question.mine && (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600">
            {t(question.visibility === "community" ? "Your question · shared" : "Your question · private")}
          </span>
        )}
        <span className="ms-auto text-slate-400">{timeAgo(question.createdAt, language)}</span>
      </div>
      <h2 className="mt-3 text-base font-semibold leading-6 text-ink">{question.title}</h2>
      <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-slate-600">{question.details}</p>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>{t(askingForLabels[question.patient?.askingFor] || "")}</span>
        <span>
          {t(genderLabels[question.patient?.gender] || "")}, {question.patient?.age} {t("years")}
        </span>
        {question.city && <span>{question.city}</span>}
        <span className="ms-auto inline-flex items-center gap-1 font-medium text-primary-dark">
          <MessageCircle aria-hidden="true" className="h-3.5 w-3.5" />
          {t("Read")}
        </span>
      </p>
    </Link>
  );
};

ForumQuestionCard.propTypes = {
  question: PropTypes.shape({
    _id: PropTypes.string.isRequired,
    title: PropTypes.string,
    details: PropTypes.string,
    speciality: PropTypes.string,
    city: PropTypes.string,
    answerCount: PropTypes.number,
    createdAt: PropTypes.string,
    mine: PropTypes.bool,
    visibility: PropTypes.string,
    patient: PropTypes.shape({
      gender: PropTypes.string,
      age: PropTypes.number,
      askingFor: PropTypes.string,
    }),
  }).isRequired,
};

export default ForumQuestionCard;
