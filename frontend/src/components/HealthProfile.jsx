/* eslint react/prop-types: off */
import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import HealthDetailsFields from "./HealthDetailsFields.jsx";
import { listToLines, toHealthPayload } from "../utils/healthForm.js";

const toForm = (source = {}) => ({
  bloodGroup: source.bloodGroup || "",
  allergies: listToLines(source.allergies),
  currentMedications: listToLines(source.currentMedications),
  conditions: listToLines(source.conditions),
});

const ReadOnlyList = ({ label, items }) => {
  const { t } = useLanguage();
  return (
    <div>
      <p className="font-medium text-slate-700">{t(label)}</p>
      <p className="text-slate-500">{items?.length ? items.join(", ") : t("None recorded")}</p>
    </div>
  );
};

// The patient's own health details and emergency contact.
const HealthProfile = () => {
  const { t, tm } = useLanguage();
  const { userData, backendUrl, token, loadUserProfileData } = useContext(AppContext);
  const [isEdit, setIsEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(toForm(userData));
  const [contact, setContact] = useState(userData.emergencyContact || {});

  useEffect(() => {
    if (!isEdit) {
      setForm(toForm(userData));
      setContact(userData.emergencyContact || {});
    }
  }, [userData, isEdit]);

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await axios.post(
        backendUrl + "/api/user/health-profile",
        {
          ...toHealthPayload(form),
          emergencyContact: {
            name: contact.name || "",
            relationship: contact.relationship || "",
            phone: contact.phone || "",
          },
        },
        { headers: { token } }
      );
      if (data.success) {
        toast.success(tm(data));
        await loadUserProfileData();
        setIsEdit(false);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setSaving(false);
    }
  };

  const contactField = (key, label, type = "text") => (
    <label className="block text-sm" htmlFor={`contact-${key}`}>
      <span className="font-medium text-slate-700">{t(label)}</span>
      <input
        id={`contact-${key}`}
        type={type}
        className="hms-control mt-1 w-full"
        value={contact[key] || ""}
        onChange={(event) => setContact((prev) => ({ ...prev, [key]: event.target.value }))}
      />
    </label>
  );

  return (
    <section className="hms-surface mt-6 flex flex-col gap-4 p-5 text-sm sm:p-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          {t("Health details")}
        </p>
        <p className="mt-1 text-slate-500">
          {t("Shared only with doctors you book. This is information you provide, not a medical diagnosis.")}
        </p>
      </div>
      {isEdit ? (
        <>
          <HealthDetailsFields idPrefix="self" value={form} onChange={setForm} />
          <p className="mt-2 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            {t("Emergency contact")}
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {contactField("name", "Name")}
            {contactField("relationship", "Relationship")}
            {contactField("phone", "Phone", "tel")}
          </div>
          <div className="flex gap-3 border-t border-slate-100 pt-4">
            <button className="hms-button-primary" type="button" onClick={save} disabled={saving}>
              {saving ? t("Saving...") : t("Save health details")}
            </button>
            <button className="hms-button-secondary" type="button" onClick={() => setIsEdit(false)}>
              {t("Cancel")}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="font-medium text-slate-700">{t("Blood group")}</p>
              <p className="text-slate-500">{userData.bloodGroup || t("Not known")}</p>
            </div>
            <ReadOnlyList label="Allergies" items={userData.allergies} />
            <ReadOnlyList label="Medicines you take now" items={userData.currentMedications} />
            <ReadOnlyList label="Long-term conditions" items={userData.conditions} />
            <div>
              <p className="font-medium text-slate-700">{t("Emergency contact")}</p>
              <p className="text-slate-500">
                {userData.emergencyContact?.name
                  ? `${userData.emergencyContact.name}${userData.emergencyContact.relationship ? ` (${userData.emergencyContact.relationship})` : ""} · ${userData.emergencyContact.phone || ""}`
                  : t("None recorded")}
              </p>
            </div>
          </div>
          <div className="border-t border-slate-100 pt-4">
            <button className="hms-button-secondary" type="button" onClick={() => setIsEdit(true)}>
              {t("Edit health details")}
            </button>
          </div>
        </>
      )}
    </section>
  );
};

export default HealthProfile;
