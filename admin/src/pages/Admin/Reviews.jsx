import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const pageSize = 50;

// Moderation of patient reviews of doctors. Hiding keeps the review stored
// (with a reason) so the decision can be audited and reversed.
const Reviews = () => {
  const { t, language, tm } = useLanguage();
  const { aToken, backendUrl, can, doctors, getAllDoctors } = useContext(AdminContext);
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState({ reviews: [], total: 0 });
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
      if (status) params.set("status", status);
      const { data: response } = await axios.get(`${backendUrl}/api/admin/reviews?${params}`, {
        headers: { aToken },
      });
      if (response.success) setData({ reviews: response.reviews, total: response.total });
      else toast.error(tm(response));
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  }, [aToken, backendUrl, offset, status, tm]);

  useEffect(() => {
    if (aToken) load();
  }, [aToken, load]);
  useEffect(() => {
    if (aToken && doctors.length === 0) getAllDoctors();
    // getAllDoctors is recreated on every render of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aToken]);

  const doctorName = (id) => doctors.find((doctor) => doctor._id === id)?.name || id;

  const moderate = async (review, nextStatus) => {
    let reason = "";
    if (nextStatus === "hidden") {
      reason = window.prompt(t("Why is this review being hidden?")) || "";
      if (!reason.trim()) return;
    }
    setBusyId(review._id);
    try {
      const { data: response } = await axios.post(
        `${backendUrl}/api/admin/reviews/moderate`,
        { reviewId: review._id, status: nextStatus, reason },
        { headers: { aToken } }
      );
      if (response.success) {
        toast.success(tm(response));
        load();
      } else {
        toast.error(tm(response));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusyId("");
    }
  };

  return (
    <main className="w-full max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{t("Quality")}</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Patient reviews")}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {t("Reviews are published straight away. Hide any that contain personal details, abuse or false claims.")}
          </p>
        </div>
        <select
          className="hms-control"
          value={status}
          onChange={(event) => {
            setOffset(0);
            setStatus(event.target.value);
          }}
        >
          <option value="">{t("All reviews")}</option>
          <option value="published">{t("Published")}</option>
          <option value="hidden">{t("Hidden")}</option>
        </select>
      </header>
      <section className="hms-surface divide-y divide-slate-100">
        {data.reviews.length === 0 && (
          <p className="p-5 text-sm text-slate-500">{t("No reviews found.")}</p>
        )}
        {data.reviews.map((review) => (
          <article key={review._id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">
                {"★".repeat(review.rating)}
                <span className="text-slate-300">{"★".repeat(5 - review.rating)}</span>
                <span className="ml-2 text-slate-600">{doctorName(review.doctorId)}</span>
              </p>
              {review.comment && <p className="mt-1 text-slate-600">{review.comment}</p>}
              <p className="mt-1 text-xs text-slate-400">
                {new Date(review.createdAt).toLocaleString(language === "ur" ? "ur-PK" : "en-PK")}
                {review.status === "hidden" && review.moderationReason
                  ? ` · ${t("Hidden")}: ${review.moderationReason}`
                  : ""}
              </p>
            </div>
            {can("reviews:moderate") && (
              <button
                className="hms-button-secondary"
                disabled={busyId === review._id}
                type="button"
                onClick={() => moderate(review, review.status === "hidden" ? "published" : "hidden")}
              >
                {t(review.status === "hidden" ? "Publish again" : "Hide")}
              </button>
            )}
          </article>
        ))}
      </section>
      {data.total > pageSize && (
        <div className="flex items-center gap-3 text-sm">
          <button
            className="hms-button-secondary"
            disabled={offset === 0}
            type="button"
            onClick={() => setOffset((value) => Math.max(0, value - pageSize))}
          >
            {t("Previous")}
          </button>
          <span className="text-slate-500">
            {offset + 1}–{Math.min(offset + pageSize, data.total)} / {data.total}
          </span>
          <button
            className="hms-button-secondary"
            disabled={offset + pageSize >= data.total}
            type="button"
            onClick={() => setOffset((value) => value + pageSize)}
          >
            {t("Next")}
          </button>
        </div>
      )}
    </main>
  );
};

export default Reviews;
