import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { PhoneCall, ShieldAlert } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";

// Shown when the server's own emergency check matches a message. It does not
// depend on the AI answer, so it appears even when the AI is unavailable.
const EmergencyCard = ({ emergency }) => {
  const { t } = useLanguage();
  const selfHarm = emergency.kind === "self-harm";
  return (
    <div className="mt-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900" role="alert">
      <p className="flex items-center gap-2 font-semibold">
        <ShieldAlert aria-hidden="true" className="h-5 w-5 shrink-0" />
        {t(selfHarm ? "You are not alone. Please reach out now." : "This may be an emergency")}
      </p>
      <p className="mt-2 leading-6">
        {t(
          selfHarm
            ? "Please talk to someone you trust right now. If you might act on these thoughts or are in danger, call 1122 or go to the nearest hospital."
            : "Call 1122 now or go to the nearest hospital emergency department. Do not wait for an online answer."
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {(emergency.helplines || []).map((line) => (
          <a
            className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
            href={`tel:${line.number}`}
            key={line.number}
          >
            <PhoneCall aria-hidden="true" className="h-4 w-4" />
            {t(line.name)} · {line.number}
          </a>
        ))}
        {!selfHarm && (
          <Link className="inline-flex items-center rounded-full border border-rose-300 bg-white px-4 py-2 font-medium" to="/hubs">
            {t("Find a nearby care hub")}
          </Link>
        )}
      </div>
    </div>
  );
};

EmergencyCard.propTypes = {
  emergency: PropTypes.shape({
    kind: PropTypes.string.isRequired,
    helplines: PropTypes.arrayOf(PropTypes.shape({ name: PropTypes.string, number: PropTypes.string })),
  }).isRequired,
};

export default EmergencyCard;
