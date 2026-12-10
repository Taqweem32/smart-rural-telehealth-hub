import { useContext, useState } from "react";
import PropTypes from "prop-types";
import axios from "axios";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { forumSpecialities } from "../utils/healthForum.js";

const emptyForm = {
  title: "",
  details: "",
  gender: "",
  askingFor: "self",
  age: "",
  speciality: "",
  city: "",
  visibility: "private",
  agree: false,
};

const Choice = ({ name, value, current, label, onChange }) => (
  <label
    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 text-sm transition ${
      current === value
        ? "border-primary bg-primary-light font-semibold text-primary-dark"
        : "border-slate-200 bg-white text-slate-600 hover:border-primary/40"
    }`}
  >
    <input
      checked={current === value}
      className="sr-only"
      name={name}
      onChange={() => onChange(value)}
      type="radio"
      value={value}
    />
    {label}
  </label>
);

Choice.propTypes = {
  name: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  current: PropTypes.string,
  label: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};

// Ask a doctor: the question is stored for this account; doctors and
// (only if the patient chooses) other signed-in patients can read it.
const AskQuestion = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  if (!token) {
    return (
      <main className="mx-auto max-w-2xl py-12 text-center text-sm text-slate-600">
        <p>{t("Log in to ask a doctor a question.")}</p>
        <button className="hms-button-primary mt-4" onClick={() => navigate("/login")} type="button">
          {t("Log in")}
        </button>
      </main>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/forum/questions`,
        { ...form, age: form.age === "" ? undefined : Number(form.age) },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        navigate(`/health-forum/questions/${data.questionId}`, { replace: true });
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl pb-16">
      <Link className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-primary-dark" to="/health-forum">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {t("Health forum")}
      </Link>
      <header className="mt-4">
        <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{t("Ask a doctor")}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("Describe the problem in as much detail as you can. A doctor whose registration we checked will answer here, and you will get a notification.")}
        </p>
      </header>

      <p className="mt-5 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800">
        <ShieldAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
        {t("If this is an emergency, contact local emergency services or go to the nearest hospital now. Do not wait for an answer here.")}
      </p>

      <form className="hms-surface mt-5 space-y-6 p-5 sm:p-7" onSubmit={submit}>
        <label className="block">
          <span className="text-sm font-semibold text-ink">{t("Your question")} *</span>
          <input
            className="hms-control mt-2 w-full"
            maxLength={150}
            onChange={(event) => set("title")(event.target.value)}
            placeholder={t("Write it the way you would ask a doctor.")}
            required
            value={form.title}
          />
          <span className="mt-1 block text-end text-xs text-slate-400">{form.title.length}/150</span>
        </label>

        <label className="block">
          <span className="text-sm font-semibold text-ink">{t("Describe the problem")} *</span>
          <textarea
            className="hms-control mt-2 min-h-40 w-full"
            maxLength={3000}
            onChange={(event) => set("details")(event.target.value)}
            placeholder={t("When did it start, what makes it better or worse, and any medicines already taken.")}
            required
            value={form.details}
          />
          <span className="mt-1 block text-end text-xs text-slate-400">{form.details.length}/3000</span>
        </label>

        <div className="grid gap-6 sm:grid-cols-2">
          <fieldset>
            <legend className="text-sm font-semibold text-ink">{t("Asking for")} *</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <Choice current={form.askingFor} label={t("Myself")} name="askingFor" onChange={set("askingFor")} value="self" />
              <Choice current={form.askingFor} label={t("Someone else")} name="askingFor" onChange={set("askingFor")} value="someone-else" />
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-semibold text-ink">{t("Patient's gender")} *</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <Choice current={form.gender} label={t("Male")} name="gender" onChange={set("gender")} value="male" />
              <Choice current={form.gender} label={t("Female")} name="gender" onChange={set("gender")} value="female" />
              <Choice current={form.gender} label={t("Other")} name="gender" onChange={set("gender")} value="other" />
            </div>
          </fieldset>
        </div>

        <div className="grid gap-6 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold text-ink">{t("Patient's age")} *</span>
            <input
              className="hms-control mt-2 w-full"
              inputMode="numeric"
              max={120}
              min={0}
              onChange={(event) => set("age")(event.target.value)}
              placeholder={t("In years")}
              required
              type="number"
              value={form.age}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-ink">{t("Speciality (optional)")}</span>
            <select
              className="hms-control mt-2 w-full"
              onChange={(event) => set("speciality")(event.target.value)}
              value={form.speciality}
            >
              <option value="">{t("Any doctor")}</option>
              {forumSpecialities.map((item) => (
                <option key={item} value={item}>
                  {t(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-ink">{t("Your city (optional)")}</span>
            <input
              className="hms-control mt-2 w-full"
              maxLength={60}
              onChange={(event) => set("city")(event.target.value)}
              value={form.city}
            />
          </label>
        </div>

        <fieldset>
          <legend className="text-sm font-semibold text-ink">{t("Who can read this question?")}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {[
              ["private", "Only doctors and me", "Doctors answer it; other patients cannot see it."],
              ["community", "Doctors and other patients", "Other signed-in patients can read it and the answers. Your name is never shown."],
            ].map(([value, label, help]) => (
              <label
                className={`cursor-pointer rounded-2xl border p-4 text-sm transition ${
                  form.visibility === value
                    ? "border-primary bg-primary-light"
                    : "border-slate-200 bg-white hover:border-primary/40"
                }`}
                key={value}
              >
                <input
                  checked={form.visibility === value}
                  className="sr-only"
                  name="visibility"
                  onChange={() => set("visibility")(value)}
                  type="radio"
                  value={value}
                />
                <span className="block font-semibold text-ink">{t(label)}</span>
                <span className="mt-1 block leading-5 text-slate-600">{t(help)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
          <input
            checked={form.agree}
            className="mt-1 h-4 w-4 accent-primary"
            onChange={(event) => set("agree")(event.target.checked)}
            type="checkbox"
          />
          <span>
            {t("I understand that answers are general guidance, not a diagnosis or prescription, and I will not share names, phone numbers or ID numbers in my question.")}
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link className="hms-button-secondary" to="/health-forum">
            {t("Cancel")}
          </Link>
          <button className="hms-button-primary" disabled={busy || !form.agree} type="submit">
            {t(busy ? "Posting..." : "Post question")}
          </button>
        </div>
      </form>
    </main>
  );
};

export default AskQuestion;
