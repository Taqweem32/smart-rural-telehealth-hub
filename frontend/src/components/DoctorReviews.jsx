/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { Star } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { RatingSummary } from "./DoctorTrust.jsx";

// Published reviews from patients after completed visits. Reviewer identity
// is never shown.
const DoctorReviews = ({ docId }) => {
  const { t, language } = useLanguage();
  const { backendUrl } = useContext(AppContext);
  const [state, setState] = useState({ loading: true, reviews: [], summary: null });

  useEffect(() => {
    let active = true;
    axios
      .get(`${backendUrl}/api/doctor/reviews/${docId}`)
      .then(({ data }) => {
        if (active && data.success) {
          setState({ loading: false, reviews: data.reviews, summary: data.summary });
        } else if (active) {
          setState({ loading: false, reviews: [], summary: null });
        }
      })
      .catch(() => active && setState({ loading: false, reviews: [], summary: null }));
    return () => {
      active = false;
    };
  }, [backendUrl, docId]);

  if (state.loading) return null;
  return (
    <section className="hms-surface mt-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">{t("Patient reviews")}</h2>
        <RatingSummary rating={state.summary} />
      </div>
      {state.reviews.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">
          {t("Reviews appear here after patients complete a visit.")}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {state.reviews.map((review) => (
            <li key={review._id} className="py-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="flex" aria-label={`${review.rating} / 5`}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Star
                      key={value}
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 ${value <= review.rating ? "fill-amber-400 text-amber-400" : "text-slate-300"}`}
                    />
                  ))}
                </span>
                <span className="text-xs text-slate-400">
                  {t("Verified patient")} ·{" "}
                  {new Date(review.createdAt).toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { dateStyle: "medium" })}
                </span>
              </div>
              {review.comment && <p className="mt-1 text-slate-600">{review.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default DoctorReviews;
