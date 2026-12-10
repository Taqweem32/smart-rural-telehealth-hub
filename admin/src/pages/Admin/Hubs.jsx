import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AdminContext } from "../../context/AdminContext.jsx";
import { useLanguage } from "../../i18n.jsx";

const emptyHub = {
  name: "",
  phone: "",
  email: "",
  line1: "",
  line2: "",
  city: "",
  region: "",
  postalCode: "",
  latitude: "",
  longitude: "",
  openingHours: "",
  services: "",
  languages: "",
  accessibility: "",
  active: true,
};

const staffRoles = [
  ["coordinator", "Coordinator"],
  ["nurse", "Nurse"],
  ["health-worker", "Health worker"],
];

const Hubs = () => {
  const { t, tm } = useLanguage();
  const { backendUrl, aToken } = useContext(AdminContext);
  const [hubs, setHubs] = useState([]);
  const [staff, setStaff] = useState([]);
  const [hubForm, setHubForm] = useState(emptyHub);
  const [staffForm, setStaffForm] = useState({
    hubId: "",
    name: "",
    email: "",
    password: "",
    staffRole: "coordinator",
  });
  const [savingHub, setSavingHub] = useState(false);
  const [savingStaff, setSavingStaff] = useState(false);

  const loadHubs = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/admin/hubs`, {
        headers: { aToken },
      });
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      setHubs(data.hubs);
      setStaff(data.staff);
      setStaffForm((current) => ({
        ...current,
        hubId: current.hubId || data.hubs.find((hub) => hub.active)?._id || "",
      }));
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  }, [aToken, backendUrl, t, tm]);

  useEffect(() => {
    if (aToken) loadHubs();
  }, [aToken, loadHubs]);

  const updateHubField = (field, value) =>
    setHubForm((current) => ({ ...current, [field]: value }));

  const saveHub = async (event) => {
    event.preventDefault();
    setSavingHub(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hubs`,
        {
          hubId: hubForm._id,
          name: hubForm.name,
          phone: hubForm.phone,
          email: hubForm.email,
          address: JSON.stringify({
            line1: hubForm.line1,
            line2: hubForm.line2,
            city: hubForm.city,
            region: hubForm.region,
            postalCode: hubForm.postalCode,
          }),
          latitude: hubForm.latitude,
          longitude: hubForm.longitude,
          openingHours: hubForm.openingHours,
          services: hubForm.services,
          languages: hubForm.languages,
          accessibility: hubForm.accessibility,
          active: hubForm.active,
        },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      setHubForm(emptyHub);
      await loadHubs();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    } finally {
      setSavingHub(false);
    }
  };

  const editHub = (hub) => {
    setHubForm({
      _id: hub._id,
      name: hub.name || "",
      phone: hub.phone || "",
      email: hub.email || "",
      line1: hub.address?.line1 || "",
      line2: hub.address?.line2 || "",
      city: hub.address?.city || "",
      region: hub.address?.region || "",
      postalCode: hub.address?.postalCode || "",
      latitude: hub.location?.latitude ?? "",
      longitude: hub.location?.longitude ?? "",
      openingHours: hub.openingHours || "",
      services: (hub.services || []).join(", "),
      languages: (hub.languages || []).join(", "),
      accessibility: hub.accessibility || "",
      active: Boolean(hub.active),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const setHubActive = async (hub, active) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hubs/active`,
        { hubId: hub._id, active },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      await loadHubs();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  };

  const createStaff = async (event) => {
    event.preventDefault();
    setSavingStaff(true);
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hub-staff`,
        staffForm,
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      setStaffForm((current) => ({
        ...current,
        name: "",
        email: "",
        password: "",
      }));
      await loadHubs();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    } finally {
      setSavingStaff(false);
    }
  };

  const setStaffRole = async (member, staffRole) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hub-staff/role`,
        { staffId: member._id, staffRole },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      await loadHubs();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  };

  const setStaffActive = async (member, active) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/admin/hub-staff/active`,
        { staffId: member._id, active },
        { headers: { aToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return;
      }
      toast.success(tm(data));
      await loadHubs();
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
    }
  };

  const hubInputs = [
    ["name", "Hub name", "text"],
    ["phone", "Phone number", "tel"],
    ["email", "Contact email (optional)", "email"],
    ["line1", "Street address", "text"],
    ["line2", "Address line 2", "text"],
    ["city", "City or district", "text"],
    ["region", "Region or province", "text"],
    ["postalCode", "Postal code", "text"],
    ["latitude", "Latitude", "number"],
    ["longitude", "Longitude", "number"],
    ["openingHours", "Opening hours", "text"],
    ["services", "Services (comma-separated)", "text"],
    ["languages", "Languages (comma-separated)", "text"],
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-7 p-5 sm:p-8">
      <header>
        <p className="hms-eyebrow">{t("Rural care network")}</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{t("Manage care hubs")}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
          {t("Create verified hub profiles with their exact map coordinates, public phone number, hours and services. Assign separate staff accounts to each active hub.")}
        </p>
      </header>

      <form className="hms-surface space-y-5 p-5 sm:p-7" onSubmit={saveHub}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-ink">{t(hubForm._id ? "Edit hub profile" : "Create a hub")}</h2>
          {hubForm._id && (
            <button className="text-sm font-medium text-primary underline" onClick={() => setHubForm(emptyHub)} type="button">
              {t("Cancel editing")}
            </button>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {hubInputs.map(([field, label, type]) => (
            <label className="space-y-1 text-sm font-medium text-ink" key={field}>
              {t(label)}
              <input
                className="hms-control w-full"
                onChange={(event) => updateHubField(field, event.target.value)}
                required={!["email", "line2", "region", "postalCode", "services", "languages"].includes(field)}
                step={type === "number" ? "any" : undefined}
                type={type}
                value={hubForm[field]}
              />
            </label>
          ))}
        </div>
        <label className="block space-y-1 text-sm font-medium text-ink">
          {t("Accessibility and visit notes")}
          <textarea className="hms-control min-h-24 w-full" onChange={(event) => updateHubField("accessibility", event.target.value)} value={hubForm.accessibility} />
        </label>
        <p className="text-xs leading-5 text-slate-500">
          {t("Enter coordinates from a trusted map source. They are used to sort active hubs by distance when a patient shares their location.")}
        </p>
        <a
          className="inline-block text-sm font-medium text-primary underline"
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([hubForm.line1, hubForm.city, hubForm.region].filter(Boolean).join(", "))}`}
          rel="noreferrer"
          target="_blank"
        >
          {t("Open this address in Google Maps")}
        </a>
        <button className="hms-button-primary" disabled={savingHub} type="submit">
          {t(savingHub ? "Saving..." : hubForm._id ? "Save hub changes" : "Create hub")}
        </button>
      </form>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="hms-eyebrow">{t("Hub directory")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{t("Care hubs")}</h2>
          </div>
          <button className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm" onClick={loadHubs} type="button">{t("Refresh")}</button>
        </div>
        {hubs.length === 0 ? (
          <div className="hms-surface p-6 text-sm text-slate-500">{t("No hubs have been created yet.")}</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {hubs.map((hub) => (
              <article className="hms-surface space-y-3 p-5" key={hub._id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-ink">{hub.name}</h3>
                    <p className="mt-1 text-sm text-slate-600">{hub.address?.line1}, {hub.address?.city}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${hub.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    {t(hub.active ? "Active" : "Inactive")}
                  </span>
                </div>
                <p className="text-sm text-slate-600">{hub.phone} · {hub.openingHours}</p>
                <p className="text-xs text-slate-500">{t("Coordinates")}: {hub.location?.latitude}, {hub.location?.longitude}</p>
                <div className="flex flex-wrap gap-2">
                  <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm" onClick={() => editHub(hub)} type="button">{t("Edit")}</button>
                  <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm" onClick={() => setHubActive(hub, !hub.active)} type="button">
                    {t(hub.active ? "Deactivate" : "Activate")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-5 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
        <form className="hms-surface space-y-4 p-5" onSubmit={createStaff}>
          <div>
            <p className="hms-eyebrow">{t("Access control")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{t("Create hub staff account")}</h2>
          </div>
          <label className="block space-y-1 text-sm font-medium text-ink">
            {t("Assigned hub")}
            <select className="hms-control w-full" onChange={(event) => setStaffForm((current) => ({ ...current, hubId: event.target.value }))} required value={staffForm.hubId}>
              <option value="">{t("Select a hub")}</option>
              {hubs.filter((hub) => hub.active).map((hub) => <option key={hub._id} value={hub._id}>{hub.name} · {hub.address?.city}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm font-medium text-ink">
            {t("Staff role")}
            <select className="hms-control w-full" onChange={(event) => setStaffForm((current) => ({ ...current, staffRole: event.target.value }))} value={staffForm.staffRole}>
              {staffRoles.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
            <span className="block text-xs font-normal text-slate-500">{t("Only nurses and health workers can record vitals and patient-reported history.")}</span>
          </label>
          {[
            ["name", "Staff name", "text"],
            ["email", "Email", "email"],
            ["password", "Temporary password (8+ characters)", "password"],
          ].map(([field, label, type]) => (
            <label className="block space-y-1 text-sm font-medium text-ink" key={field}>
              {t(label)}
              <input
                className="hms-control w-full"
                minLength={type === "password" ? 8 : undefined}
                onChange={(event) => setStaffForm((current) => ({ ...current, [field]: event.target.value }))}
                required
                type={type}
                value={staffForm[field]}
              />
            </label>
          ))}
          <button className="hms-button-primary" disabled={savingStaff || !hubs.some((hub) => hub.active)} type="submit">
            {t(savingStaff ? "Creating..." : "Create staff account")}
          </button>
        </form>
        <div className="hms-surface space-y-3 p-5">
          <div>
            <p className="hms-eyebrow">{t("Assigned accounts")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{t("Hub staff")}</h2>
          </div>
          {staff.length === 0 ? (
            <p className="text-sm text-slate-500">{t("No hub staff accounts yet.")}</p>
          ) : staff.map((member) => (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-0" key={member._id}>
              <div>
                <p className="font-medium text-ink">{member.name}</p>
                <p className="text-sm text-slate-500">{member.email} · {member.hubId?.name}</p>
              </div>
              <select
                aria-label={t("Staff role")}
                className="hms-control ml-auto"
                onChange={(event) => setStaffRole(member, event.target.value)}
                value={member.staffRole || "coordinator"}
              >
                {staffRoles.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
              </select>
              <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm" onClick={() => setStaffActive(member, !member.active)} type="button">
                {t(member.active ? "Disable account" : "Enable account")}
              </button>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
};

export default Hubs;
