/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../context/DoctorContext.jsx";
import { useLanguage } from "../i18n.jsx";

const statusText = {
  unsubmitted: "Not submitted yet. Patients see a “Registration checked” badge only after an administrator checks your details.",
  submitted: "Waiting for an administrator to check your details.",
  verified: "Checked by a CarePoint administrator. Editing sends your details for checking again.",
  rejected: "An administrator asked for a correction:",
};

const toForm = (profile) => ({
  pmdcNumber: profile.pmdcNumber || "",
  subSpecialities: (profile.subSpecialities || []).join(", "),
  qualifications: profile.qualifications?.length
    ? profile.qualifications.map((item) => ({
        degree: item.degree || "",
        institution: item.institution || "",
        year: item.year ? String(item.year) : "",
      }))
    : [{ degree: profile.degree || "", institution: "", year: "" }],
});

// The doctor's PMDC registration and qualifications, submitted for review.
const DoctorCredentialsForm = () => {
  const { t, tm } = useLanguage();
  const { dToken, profileData, getProfileData, backendUrl } = useContext(DoctorContext);
  const [form, setForm] = useState(() => toForm(profileData));
  const [busy, setBusy] = useState(false);
  const status = profileData.credentialStatus || "unsubmitted";

  useEffect(() => {
    setForm(toForm(profileData));
  }, [profileData]);

  const updateQualification = (index, key, value) =>
    setForm((current) => ({
      ...current,
      qualifications: current.qualifications.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item
      ),
    }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/doctor/credentials`,
        {
          pmdcNumber: form.pmdcNumber,
          subSpecialities: form.subSpecialities
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          qualifications: form.qualifications,
        },
        { headers: { dToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getProfileData();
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
    <form className="m-5 max-w-3xl space-y-4 rounded-lg border border-stone-100 bg-white p-6" onSubmit={submit}>
      <div>
        <h2 className="text-lg font-semibold text-ink">{t("Registration and qualifications")}</h2>
        <p className={`mt-1 text-sm ${status === "rejected" ? "text-rose-700" : "text-slate-500"}`}>
          {t(statusText[status])}
          {status === "rejected" && profileData.credentialsReviewNote
            ? ` ${profileData.credentialsReviewNote}`
            : ""}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium text-slate-700">{t("PMDC registration number")}</span>
          <input
            className="hms-control mt-1 w-full"
            maxLength={40}
            required
            value={form.pmdcNumber}
            onChange={(event) => setForm((current) => ({ ...current, pmdcNumber: event.target.value }))}
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">{t("Special interests (comma separated)")}</span>
          <input
            className="hms-control mt-1 w-full"
            value={form.subSpecialities}
            onChange={(event) => setForm((current) => ({ ...current, subSpecialities: event.target.value }))}
          />
        </label>
      </div>
      {form.qualifications.map((qualification, index) => (
        <fieldset key={index} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_110px_auto]">
          <legend className="px-1 text-xs font-semibold text-slate-500">
            {t("Qualification")} {index + 1}
          </legend>
          <input
            aria-label={t("Degree")}
            className="hms-control"
            placeholder={t("Degree, e.g. MBBS")}
            required
            value={qualification.degree}
            onChange={(event) => updateQualification(index, "degree", event.target.value)}
          />
          <input
            aria-label={t("Institution")}
            className="hms-control"
            placeholder={t("Institution")}
            value={qualification.institution}
            onChange={(event) => updateQualification(index, "institution", event.target.value)}
          />
          <input
            aria-label={t("Year")}
            className="hms-control"
            max={new Date().getFullYear()}
            min={1950}
            placeholder={t("Year")}
            type="number"
            value={qualification.year}
            onChange={(event) => updateQualification(index, "year", event.target.value)}
          />
          <button
            className="text-sm font-medium text-rose-700 disabled:opacity-40"
            disabled={form.qualifications.length === 1}
            type="button"
            onClick={() =>
              setForm((current) => ({
                ...current,
                qualifications: current.qualifications.filter((_, itemIndex) => itemIndex !== index),
              }))
            }
          >
            {t("Remove")}
          </button>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-3">
        {form.qualifications.length < 10 && (
          <button
            className="hms-button-secondary"
            type="button"
            onClick={() =>
              setForm((current) => ({
                ...current,
                qualifications: [...current.qualifications, { degree: "", institution: "", year: "" }],
              }))
            }
          >
            {t("Add qualification")}
          </button>
        )}
        <button className="hms-button-primary" disabled={busy} type="submit">
          {busy ? t("Saving...") : t("Submit for checking")}
        </button>
      </div>
    </form>
  );
};

export default DoctorCredentialsForm;
