/* eslint react/prop-types: off */
import { useLanguage } from "../i18n.jsx";
import { bloodGroups } from "../utils/healthForm.js";

// Blood group, allergies, medicines and conditions. Used for the account
// holder and for each family member. `value` holds the list fields as text.
const HealthDetailsFields = ({ value, onChange, idPrefix }) => {
  const { t } = useLanguage();
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const listField = (key, label, hint) => (
    <label className="block text-sm" htmlFor={`${idPrefix}-${key}`}>
      <span className="font-medium text-slate-700">{t(label)}</span>
      <span className="ml-1 text-xs text-slate-400">{t(hint)}</span>
      <textarea
        id={`${idPrefix}-${key}`}
        rows={3}
        className="hms-control mt-1 w-full"
        value={value[key]}
        onChange={set(key)}
      />
    </label>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm" htmlFor={`${idPrefix}-bloodGroup`}>
        <span className="font-medium text-slate-700">{t("Blood group")}</span>
        <select
          id={`${idPrefix}-bloodGroup`}
          className="hms-control mt-1 w-full"
          value={value.bloodGroup}
          onChange={set("bloodGroup")}
        >
          {bloodGroups.map((group) => (
            <option key={group || "unknown"} value={group}>
              {group || t("Not known")}
            </option>
          ))}
        </select>
      </label>
      <div className="hidden sm:block" />
      {listField("allergies", "Allergies", "(one per line)")}
      {listField("currentMedications", "Medicines you take now", "(one per line)")}
      {listField("conditions", "Long-term conditions", "(one per line)")}
    </div>
  );
};

export default HealthDetailsFields;
