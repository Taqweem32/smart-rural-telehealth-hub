/* eslint react/prop-types: off */
import { useContext, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../context/AdminContext.jsx";
import { useLanguage } from "../i18n.jsx";

const statusStyles = {
  unsubmitted: "bg-slate-100 text-slate-600",
  submitted: "bg-amber-50 text-amber-800",
  verified: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
};
const statusLabels = {
  unsubmitted: "Credentials not submitted",
  submitted: "Credentials waiting for check",
  verified: "Registration checked",
  rejected: "Credentials need correction",
};

// Admin view of a doctor's submitted credentials. The administrator checks
// them manually (e.g. on the public PMDC register) before marking them.
const CredentialReview = ({ doctor, onReviewed }) => {
  const { t, tm } = useLanguage();
  const { aToken, backendUrl, can } = useContext(AdminContext);
  const [busy, setBusy] = useState(false);
  const status = doctor.credentialStatus || "unsubmitted";

  const decide = async (decision) => {
    let note = "";
    if (decision === "rejected") {
      note = window.prompt(t("What does the doctor need to correct?")) || "";
      if (!note.trim()) return;
    } else if (
      !window.confirm(t("Confirm you checked this registration number and qualification against the PMDC register."))
    ) {
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/doctor-credentials/review`,
        { docId: doctor._id, decision, note },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        onReviewed();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1 rounded-lg border border-slate-100 p-2 text-xs text-slate-600">
      <span className={`inline-flex rounded-full px-2 py-0.5 font-medium ${statusStyles[status]}`}>
        {t(statusLabels[status])}
      </span>
      {doctor.pmdcNumber && <p>PMDC: <span className="font-mono">{doctor.pmdcNumber}</span></p>}
      {doctor.qualifications?.length > 0 && (
        <p>
          {doctor.qualifications
            .map((item) => [item.degree, item.institution, item.year].filter(Boolean).join(", "))
            .join(" · ")}
        </p>
      )}
      {doctor.credentialsReviewNote && status === "rejected" && (
        <p className="text-rose-700">{doctor.credentialsReviewNote}</p>
      )}
      {status === "submitted" && can("doctors:review") && (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-medium text-white disabled:opacity-60"
            disabled={busy}
            type="button"
            onClick={() => decide("verified")}
          >
            {t("Mark registration checked")}
          </button>
          <button
            className="rounded-lg border border-rose-200 px-2.5 py-1.5 font-medium text-rose-700 disabled:opacity-60"
            disabled={busy}
            type="button"
            onClick={() => decide("rejected")}
          >
            {t("Ask for correction")}
          </button>
        </div>
      )}
    </div>
  );
};

export default CredentialReview;
