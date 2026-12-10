import PropTypes from "prop-types";
import { BookOpen, ExternalLink } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";

// Phase A3: the trusted references an answer could cite as [S1], [S2], ...
// Links open the public library page in a new tab and may only point to
// MedlinePlus or DailyMed (the server checks this too).
const trustedHosts = ["medlineplus.gov", "dailymed.nlm.nih.gov"];
const safeSourceUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && trustedHosts.includes(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
};

const AssistantSources = ({ sources }) => {
  const { t } = useLanguage();
  const shown = sources.filter((source) => source && /^S\d$/.test(source.id) && safeSourceUrl(source.url));
  if (!shown.length) return null;
  const hasLabel = shown.some((source) => source.kind === "druglabel");

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm" aria-label={t("Sources")}>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
        {t("Sources")}
      </p>
      <ol className="space-y-1.5">
        {shown.map((source) => (
          <li className="flex min-w-0 gap-2" key={source.id}>
            <span className="shrink-0 font-semibold text-primary-dark">[{source.id}]</span>
            <span className="min-w-0">
              <a
                className="inline-flex items-center gap-1 font-medium text-ink underline decoration-slate-300 underline-offset-2 hover:text-primary-dark"
                href={safeSourceUrl(source.url)}
                rel="noopener noreferrer"
                target="_blank"
              >
                {source.title}
                <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
              </a>
              {source.publisher && <span className="block text-xs text-slate-500">{source.publisher}</span>}
            </span>
          </li>
        ))}
      </ol>
      {hasLabel && (
        <p className="mt-2 text-xs leading-5 text-slate-500">
          {t("Drug labels are from the United States. Brand names and approved uses in Pakistan may differ. Ask a doctor or pharmacist before taking any medicine.")}
        </p>
      )}
    </div>
  );
};

AssistantSources.propTypes = {
  sources: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string,
      kind: PropTypes.string,
      title: PropTypes.string,
      publisher: PropTypes.string,
      url: PropTypes.string,
    })
  ).isRequired,
};

export default AssistantSources;
