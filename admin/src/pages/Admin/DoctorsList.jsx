import { useContext, useEffect, useMemo, useState } from "react";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import CredentialReview from "../../components/CredentialReview.jsx";

const statusFilters = ["all", "pending", "approved", "rejected"];

const DoctorsList = () => {
  const { t } = useLanguage();
  const {
    doctors,
    aToken,
    getAllDoctors,
    changeAvailability,
    reviewDoctor,
    updateDoctor,
    deleteDoctor,
  } = useContext(AdminContext);
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState(null);
  const [image, setImage] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (aToken) getAllDoctors();
  }, [aToken]);

  const visibleDoctors = useMemo(
    () =>
      doctors.filter((doctor) => {
        const status = doctor.approvalStatus || "approved";
        return filter === "all" || status === filter;
      }),
    [doctors, filter]
  );

  const startEditing = (doctor) => {
    setEditing({
      ...doctor,
      address1: doctor.address?.line1 || "",
      address2: doctor.address?.line2 || "",
      languagesText: (doctor.languages || []).join(", "),
      latitude: doctor.location?.latitude ?? "",
      longitude: doctor.location?.longitude ?? "",
    });
    setImage(null);
  };

  const updateField = (field, value) =>
    setEditing((current) => ({ ...current, [field]: value }));

  const saveProfile = async (event) => {
    event.preventDefault();
    setSaving(true);
    const formData = new FormData();
    if (image) formData.append("image", image);
    [
      "name",
      "email",
      "speciality",
      "experience",
      "about",
      "fee",
      "degree",
      "gender",
      "languagesText",
      "latitude",
      "longitude",
    ].forEach((field) => {
      const name = field === "languagesText" ? "languages" : field;
      formData.append(name, editing[field] ?? "");
    });
    formData.append(
      "address",
      JSON.stringify({ line1: editing.address1, line2: editing.address2 })
    );
    formData.append("docId", editing._id);
    const saved = await updateDoctor(formData);
    setSaving(false);
    if (saved) setEditing(null);
  };

  const removeDoctor = async (doctor) => {
    if (!window.confirm(t("Delete this doctor profile?"))) return;
    await deleteDoctor(doctor._id);
  };

  return (
    <div className="m-5 max-h-[90vh] overflow-y-auto">
      <h1 className="text-2xl font-medium">{t("Doctor applications & profiles")}</h1>
      <div className="my-4 flex flex-wrap gap-2">
        {statusFilters.map((status) => (
          <button
            className={`rounded-full px-4 py-2 text-sm font-medium ${
              filter === status
                ? "bg-primary text-white"
                : "border border-slate-200 bg-white text-slate-600"
            }`}
            key={status}
            onClick={() => setFilter(status)}
            type="button"
          >
            {t(
              status === "all"
                ? "All doctors"
                : status === "pending"
                  ? "Pending review"
                  : status === "approved"
                    ? "Approved"
                    : "Rejected"
            )}
          </button>
        ))}
      </div>

      {visibleDoctors.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-500">
          {t("No doctors found")}
        </p>
      ) : (
        <div className="flex flex-wrap gap-4">
          {visibleDoctors.map((doctor) => {
            const status = doctor.approvalStatus || "approved";
            return (
              <article
                className="w-full max-w-xs overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                key={doctor._id}
              >
                <img
                  className="h-52 w-full object-cover"
                  src={doctor.image}
                  alt={doctor.name}
                />
                <div className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-medium text-ink">{doctor.name}</h2>
                      <p className="text-sm text-slate-600">{t(doctor.speciality)}</p>
                    </div>
                    <span className="rounded-full bg-primary-light px-2 py-1 text-xs font-medium text-primary-dark">
                      {t(
                        status === "pending"
                          ? "Pending review"
                          : status === "approved"
                            ? "Approved"
                            : "Rejected"
                      )}
                    </span>
                  </div>
                  <CredentialReview doctor={doctor} onReviewed={getAllDoctors} />
                  {status === "approved" && (
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <input
                        type="checkbox"
                        checked={Boolean(doctor.available)}
                        onChange={() => changeAvailability(doctor._id)}
                      />
                      {t("Available")}
                    </label>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2">
                    {status !== "approved" && (
                      <button
                        className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white"
                        onClick={() => reviewDoctor(doctor._id, "approved")}
                        type="button"
                      >
                        {t("Approve doctor")}
                      </button>
                    )}
                    {status === "pending" && (
                      <button
                        className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700"
                        onClick={() => reviewDoctor(doctor._id, "rejected")}
                        type="button"
                      >
                        {t("Reject application")}
                      </button>
                    )}
                    <button
                      className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
                      onClick={() => startEditing(doctor)}
                      type="button"
                    >
                      {t("Edit profile")}
                    </button>
                    <button
                      className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700"
                      onClick={() => removeDoctor(doctor)}
                      type="button"
                    >
                      {t("Delete")}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <form
            className="my-8 max-h-[90vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
            onSubmit={saveProfile}
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold">{t("Edit doctor profile")}</h2>
              <button
                className="rounded-lg px-3 py-2 text-slate-500 hover:bg-slate-100"
                onClick={() => setEditing(null)}
                type="button"
              >
                {t("Close")}
              </button>
            </div>
            {editing.image && (
              <div className="flex items-center gap-3">
                <img className="h-14 w-14 rounded-full object-cover" src={editing.image} alt="" />
                <label className="text-sm text-slate-600">
                  {t("Change profile image")}
                  <input
                    accept="image/*"
                    className="mt-1 block"
                    onChange={(event) => setImage(event.target.files?.[0] || null)}
                    type="file"
                  />
                </label>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                ["name", "Doctor Name", "text"],
                ["email", "Doctor Email", "email"],
                ["speciality", "Speciality", "text"],
                ["degree", "Degree", "text"],
                ["experience", "Experience", "text"],
                ["fee", "Doctor Fee", "number"],
                ["gender", "Doctor Gender", "text"],
                ["languagesText", "Languages spoken", "text"],
                ["address1", "Address", "text"],
                ["address2", "Address line 2", "text"],
                ["latitude", "Latitude", "number"],
                ["longitude", "Longitude", "number"],
              ].map(([field, label, type]) => (
                <label className="space-y-1 text-sm font-medium text-slate-600" key={field}>
                  {t(label)}
                  {field === "gender" ? (
                    <select
                      className="hms-control w-full"
                      onChange={(event) => updateField(field, event.target.value)}
                      value={editing[field] || "Not specified"}
                    >
                      {["Not specified", "Female", "Male", "Other"].map((gender) => (
                        <option key={gender} value={gender}>
                          {t(gender === "Other" ? "Other / self-described" : gender)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="hms-control w-full"
                      min={type === "number" && field === "fee" ? "1" : undefined}
                      onChange={(event) => updateField(field, event.target.value)}
                      step={field === "latitude" || field === "longitude" ? "any" : undefined}
                      type={type}
                      value={editing[field] ?? ""}
                      required={!["address2", "latitude", "longitude"].includes(field)}
                    />
                  )}
                </label>
              ))}
            </div>
            <label className="block space-y-1 text-sm font-medium text-slate-600">
              {t("About doctor")}
              <textarea
                className="hms-control min-h-28 w-full"
                onChange={(event) => updateField("about", event.target.value)}
                required
                value={editing.about || ""}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                className="rounded-lg border border-slate-200 px-4 py-2"
                onClick={() => setEditing(null)}
                type="button"
              >
                {t("Cancel")}
              </button>
              <button className="hms-button-primary" disabled={saving} type="submit">
                {t(saving ? "Saving..." : "Save")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default DoctorsList;
