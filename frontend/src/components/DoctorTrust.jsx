/* eslint react/prop-types: off */
import { BadgeCheck, Star } from "lucide-react";
import { useLanguage } from "../i18n.jsx";

// Shown only when a CarePoint administrator has checked the doctor's
// registration details. It is a manual check, not an automated PMDC lookup.
export const CredentialBadge = ({ doctor, compact = false }) => {
  const { t } = useLanguage();
  if (doctor?.credentialStatus !== "verified") return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700"
      title={t("A CarePoint administrator checked this doctor's registration details.")}
    >
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
      {compact ? t("Registration checked") : `${t("Registration checked")} · PMDC ${doctor.pmdcNumber}`}
    </span>
  );
};

export const RatingSummary = ({ rating }) => {
  const { t } = useLanguage();
  if (!rating?.count) {
    return <span className="text-xs text-slate-400">{t("No reviews yet")}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
      {rating.average.toFixed(1)}
      <span className="font-normal text-slate-500">
        ({rating.count} {t(rating.count === 1 ? "review" : "reviews")})
      </span>
    </span>
  );
};
