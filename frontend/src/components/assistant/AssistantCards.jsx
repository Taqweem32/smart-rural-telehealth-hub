import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { BadgeCheck, Building2, ChevronRight, FlaskConical, Pill, Stethoscope, UserRound } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";

// Phase A2: website links under an assistant answer. Everything comes from
// the website's own public data; buttons only open pages of this app, where
// the patient books or orders as usual.

const safeLink = (link) => (typeof link === "string" && /^\/(?!\/)/.test(link) ? link : null);

const CardShell = ({ card, icon: Icon, image, children, action }) => {
  const link = safeLink(card.link);
  if (!link) return null;
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
      {image ? (
        <img alt="" className="h-10 w-10 shrink-0 rounded-full bg-primary-light object-cover" src={image} />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary-dark">
          <Icon aria-hidden="true" className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0 flex-1 text-sm">{children}</div>
      <Link className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-dark" to={link}>
        {action}
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 rtl:rotate-180" />
      </Link>
    </li>
  );
};

CardShell.propTypes = {
  card: PropTypes.shape({ link: PropTypes.string }).isRequired,
  icon: PropTypes.elementType.isRequired,
  image: PropTypes.string,
  children: PropTypes.node,
  action: PropTypes.node.isRequired,
};

const AssistantCards = ({ cards }) => {
  const { t } = useLanguage();
  const pages = cards.filter((card) => card.kind === "page" && safeLink(card.link));
  const items = cards.filter((card) => card.kind !== "page");
  if (!pages.length && !items.length) return null;
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;

  return (
    <div className="mt-3 space-y-2" aria-label={t("On this website")}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("On this website")}</p>
      {items.length > 0 && (
        <ul className={`grid gap-2 ${items.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {items.map((card, index) => {
            const key = `${card.kind}-${card.id || card.title}-${index}`;
            if (card.kind === "doctor") {
              return (
                <CardShell action={t("Book")} card={card} icon={UserRound} image={card.image || undefined} key={key}>
                  <p className="truncate font-semibold text-ink">{card.title}</p>
                  <p className="truncate text-xs text-slate-500">
                    {t(card.subtitle)} · {rupees(card.feeRs)}
                  </p>
                  {card.checked && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-emerald-700">
                      <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" />
                      {t("Registration checked")}
                    </p>
                  )}
                </CardShell>
              );
            }
            if (card.kind === "speciality") {
              return (
                <CardShell action={t("See all")} card={card} icon={Stethoscope} key={key}>
                  <p className="truncate font-semibold text-ink">{t(card.title)}</p>
                  <p className="text-xs text-slate-500">{t("All doctors in this speciality")}</p>
                </CardShell>
              );
            }
            if (card.kind === "hub") {
              return (
                <CardShell action={t("Open")} card={card} icon={Building2} key={key}>
                  <p className="truncate font-semibold text-ink">{card.title}</p>
                  <p className="truncate text-xs text-slate-500">{[card.subtitle, card.openingHours].filter(Boolean).join(" · ")}</p>
                </CardShell>
              );
            }
            if (card.kind === "medicine") {
              return (
                <CardShell action={t("Open")} card={card} icon={Pill} key={key}>
                  <p className="truncate font-semibold text-ink">{card.title}</p>
                  <p className="truncate text-xs text-slate-500">{card.subtitle}</p>
                  <p className="text-xs">
                    <span className={card.inStock ? "text-emerald-700" : "text-rose-600"}>{t(card.inStock ? "In stock" : "Out of stock")}</span>
                    <span className="text-slate-500"> · {rupees(card.priceRs)}</span>
                    {card.prescriptionRequired && <span className="text-amber-700"> · {t("Prescription needed")}</span>}
                  </p>
                </CardShell>
              );
            }
            if (card.kind === "labTest") {
              return (
                <CardShell action={t("Book")} card={card} icon={FlaskConical} key={key}>
                  <p className="truncate font-semibold text-ink">{card.title}</p>
                  <p className="truncate text-xs text-slate-500">{card.subtitle}</p>
                  <p className="text-xs text-slate-500">
                    {rupees(card.priceRs)} · {t("Results in about {hours} hours").replace("{hours}", String(card.turnaroundHours || ""))}
                  </p>
                </CardShell>
              );
            }
            return null;
          })}
        </ul>
      )}
      {pages.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pages.map((card) => (
            <Link
              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-white px-3 py-1.5 text-xs font-medium text-primary-dark hover:bg-primary-light"
              key={card.link}
              to={card.link}
            >
              {t(card.title)}
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 rtl:rotate-180" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

AssistantCards.propTypes = {
  cards: PropTypes.arrayOf(
    PropTypes.shape({
      kind: PropTypes.string.isRequired,
      id: PropTypes.string,
      title: PropTypes.string,
      subtitle: PropTypes.string,
      link: PropTypes.string,
      image: PropTypes.string,
      feeRs: PropTypes.number,
      checked: PropTypes.bool,
      openingHours: PropTypes.string,
      priceRs: PropTypes.number,
      inStock: PropTypes.bool,
      prescriptionRequired: PropTypes.bool,
      turnaroundHours: PropTypes.number,
    })
  ).isRequired,
};

export default AssistantCards;
