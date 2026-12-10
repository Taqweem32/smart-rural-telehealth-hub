/* eslint react/prop-types: off */
import { useContext, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import HealthDetailsFields from "./HealthDetailsFields.jsx";
import { listToLines, toHealthPayload } from "../utils/healthForm.js";

const emptyMember = {
  name: "",
  relationship: "",
  dob: "",
  gender: "Not Selected",
  bloodGroup: "",
  allergies: "",
  currentMedications: "",
  conditions: "",
};

const toForm = (member) => ({
  ...emptyMember,
  name: member.name || "",
  relationship: member.relationship || "",
  dob: member.dob || "",
  gender: member.gender || "Not Selected",
  bloodGroup: member.bloodGroup || "",
  allergies: listToLines(member.allergies),
  currentMedications: listToLines(member.currentMedications),
  conditions: listToLines(member.conditions),
});

// Family members the patient can book appointments for.
const FamilyMembers = () => {
  const { t, tm } = useLanguage();
  const { userData, backendUrl, token, loadUserProfileData } = useContext(AppContext);
  const members = userData.dependents || [];
  // null = closed, "new" = adding, otherwise the id being edited.
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyMember);
  const [busy, setBusy] = useState(false);

  const open = (member) => {
    setEditing(member ? member._id : "new");
    setForm(member ? toForm(member) : emptyMember);
  };

  const send = async (path, body, closeAfter = true) => {
    setBusy(true);
    try {
      const { data } = await axios.post(backendUrl + path, body, { headers: { token } });
      if (data.success) {
        toast.success(tm(data));
        await loadUserProfileData();
        if (closeAfter) setEditing(null);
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

  const save = () => {
    const body = {
      name: form.name,
      relationship: form.relationship,
      dob: form.dob,
      gender: form.gender,
      ...toHealthPayload(form),
    };
    if (editing === "new") send("/api/user/dependents", body);
    else send("/api/user/dependents/update", { ...body, dependentId: editing });
  };

  const remove = (member) => {
    if (!window.confirm(t("Remove this family member? Past appointments are kept."))) return;
    send("/api/user/dependents/remove", { dependentId: member._id }, false);
  };

  const field = (key, label, type = "text") => (
    <label className="block text-sm" htmlFor={`member-${key}`}>
      <span className="font-medium text-slate-700">{t(label)}</span>
      <input
        id={`member-${key}`}
        type={type}
        className="hms-control mt-1 w-full"
        value={form[key]}
        onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))}
      />
    </label>
  );

  return (
    <section className="hms-surface mt-6 flex flex-col gap-4 p-5 text-sm sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            {t("Family members")}
          </p>
          <p className="mt-1 text-slate-500">
            {t("Book appointments for children, parents or others you care for.")}
          </p>
        </div>
        {editing === null && members.length < 10 && (
          <button className="hms-button-secondary" type="button" onClick={() => open(null)}>
            {t("Add family member")}
          </button>
        )}
      </div>

      {members.length === 0 && editing === null && (
        <p className="text-slate-500">{t("No family members added yet.")}</p>
      )}

      {editing === null && members.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {members.map((member) => (
            <li key={member._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium text-ink">{member.name}</p>
                <p className="text-slate-500">
                  {member.relationship}
                  {member.dob ? ` · ${member.dob}` : ""}
                  {member.bloodGroup ? ` · ${member.bloodGroup}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button className="hms-button-secondary" type="button" onClick={() => open(member)}>
                  {t("Edit")}
                </button>
                <button
                  className="hms-button-secondary text-red-600"
                  type="button"
                  disabled={busy}
                  onClick={() => remove(member)}
                >
                  {t("Remove")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing !== null && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Name")}
            {field("relationship", "Relationship")}
            {field("dob", "Date of birth", "date")}
            <label className="block text-sm" htmlFor="member-gender">
              <span className="font-medium text-slate-700">{t("Gender")}</span>
              <select
                id="member-gender"
                className="hms-control mt-1 w-full"
                value={form.gender}
                onChange={(event) => setForm((prev) => ({ ...prev, gender: event.target.value }))}
              >
                <option value="Not Selected">{t("Not Selected")}</option>
                <option value="Male">{t("Male")}</option>
                <option value="Female">{t("Female")}</option>
                <option value="Other">{t("Other")}</option>
              </select>
            </label>
          </div>
          <HealthDetailsFields idPrefix="member" value={form} onChange={setForm} />
          <div className="flex gap-3 border-t border-slate-100 pt-4">
            <button className="hms-button-primary" type="button" onClick={save} disabled={busy}>
              {busy ? t("Saving...") : t("Save family member")}
            </button>
            <button className="hms-button-secondary" type="button" onClick={() => setEditing(null)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export default FamilyMembers;
