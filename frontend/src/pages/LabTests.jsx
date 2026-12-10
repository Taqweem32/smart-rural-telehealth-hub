import { useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Phase 6A: find a laboratory, choose tests (optionally from a doctor's
// referral) and book sample collection at the lab or at home. Payment is
// made at the laboratory; nothing is charged online.

const windows = ["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00"];

const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const LabTests = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { backendUrl, token, userData } = useContext(AppContext);
  // null while loading, so a failed request is not shown as "no laboratories".
  const [labs, setLabs] = useState(null);
  const [labId, setLabId] = useState("");
  const [catalog, setCatalog] = useState({ lab: null, tests: [] });
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [referralId, setReferralId] = useState(searchParams.get("referral") || "");
  const [dependentId, setDependentId] = useState("");
  const [method, setMethod] = useState("lab-visit");
  const [date, setDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return isoDay(tomorrow);
  });
  const [window, setWindow] = useState(windows[0]);
  const [address, setAddress] = useState({ line1: "", city: "", phone: "" });
  const [shareWithDoctor, setShareWithDoctor] = useState(true);
  const [booking, setBooking] = useState(false);

  const minDate = isoDay(new Date());
  const maxDate = useMemo(() => {
    const last = new Date();
    last.setDate(last.getDate() + 30);
    return isoDay(last);
  }, []);

  useEffect(() => {
    axios
      .get(`${backendUrl}/api/labs`)
      .then(({ data }) => {
        if (data.success) {
          setLabs(data.labs);
          setLabId((current) => current || data.labs[0]?._id || "");
        } else toast.error(tm(data));
      })
      .catch((error) => {
        console.error(error);
        toast.error(tm(error.response?.data || { message: error.message }));
      });
  }, [backendUrl, tm]);

  useEffect(() => {
    if (!labId) return;
    setChosen([]);
    axios
      .get(`${backendUrl}/api/labs/catalog/${labId}`)
      .then(({ data }) => {
        if (data.success) setCatalog({ lab: data.lab, tests: data.tests });
      })
      .catch((error) => console.error(error));
  }, [backendUrl, labId]);

  useEffect(() => {
    if (!token) return;
    axios
      .get(`${backendUrl}/api/labs/my/referrals`, { headers: { token } })
      .then(({ data }) => {
        if (data.success) setReferrals(data.referrals);
      })
      .catch((error) => console.error(error));
  }, [backendUrl, token]);

  const referral = referrals.find((item) => item.appointmentId === referralId);
  // A referral is for one person; booking follows it.
  useEffect(() => {
    if (referral) setDependentId(referral.dependentId || "");
  }, [referral]);

  useEffect(() => {
    if (userData?.phone && !address.phone) setAddress((current) => ({ ...current, phone: userData.phone }));
  }, [userData, address.phone]);

  const homeOffered = Boolean(catalog.lab?.labSettings?.homeCollection);
  const chosenTests = catalog.tests.filter((test) => chosen.includes(test._id));
  const homeAllowed = homeOffered && chosenTests.length > 0 && chosenTests.every((test) => test.homeCollection);
  useEffect(() => {
    if (method === "home" && !homeAllowed) setMethod("lab-visit");
  }, [homeAllowed, method]);

  const fee = method === "home" ? catalog.lab?.labSettings?.homeCollectionFeeRs || 0 : 0;
  const total = chosenTests.reduce((sum, test) => sum + test.priceRs, 0) + fee;
  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;
  const visibleTests = catalog.tests.filter((test) =>
    `${test.name} ${test.code} ${test.category}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  const dependents = (userData?.dependents || []).filter((member) => !member.archived);

  const toggle = (testId) =>
    setChosen((current) => (current.includes(testId) ? current.filter((id) => id !== testId) : [...current, testId]));

  const book = async (event) => {
    event.preventDefault();
    if (!token) {
      navigate("/login");
      return;
    }
    setBooking(true);
    try {
      const body = {
        providerId: labId,
        testIds: chosen,
        collectionMethod: method,
        collectionDate: date,
        collectionWindow: window,
        shareWithDoctor: Boolean(referral && shareWithDoctor),
      };
      if (dependentId) body.dependentId = dependentId;
      if (referral) body.referralAppointmentId = referral.appointmentId;
      if (method === "home") body.address = address;
      const { data } = await axios.post(`${backendUrl}/api/labs/my/orders`, body, { headers: { token } });
      if (data.success) {
        toast.success(tm(data));
        navigate("/my-lab-tests");
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setBooking(false);
    }
  };

  return (
    <main className="mb-16 space-y-6">
      <section>
        <p className="hms-eyebrow">{t("Laboratory tests")}</p>
        <h1 className="hms-section-title mt-1">{t("Book lab tests")}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
          {t("Choose a laboratory and your tests, then pick when the sample is taken. You pay at the laboratory. Reports appear in My lab tests once the laboratory's pathologist releases them.")}
        </p>
      </section>

      {labs === null ? null : labs.length === 0 ? (
        <div className="hms-surface p-6 text-sm text-slate-500">{t("No laboratories are taking bookings yet.")}</div>
      ) : (
        <form className="grid gap-6 lg:grid-cols-[1fr_360px]" onSubmit={book}>
          <section className="hms-surface space-y-4 p-5 sm:p-6">
            <label className="block space-y-1 text-sm font-medium text-ink">
              {t("Laboratory")}
              <select className="hms-control w-full" onChange={(event) => setLabId(event.target.value)} value={labId}>
                {labs.map((lab) => (
                  <option key={lab._id} value={lab._id}>{lab.name} · {lab.address?.city}</option>
                ))}
              </select>
            </label>
            {catalog.lab && (
              <p className="text-xs text-slate-500">
                {catalog.lab.address?.line1}, {catalog.lab.address?.city} · {catalog.lab.phone} · {catalog.lab.openingHours}
                {homeOffered ? ` · ${t("Home sample collection available")} (${rupees(catalog.lab.labSettings.homeCollectionFeeRs)})` : ""}
              </p>
            )}
            {referral && (
              <div className="rounded-xl border border-primary/20 bg-primary-light/40 p-3 text-sm">
                <p className="font-medium text-ink">
                  {t("Your doctor asked for")}: {referral.tests.map((test) => test.name).join(", ")}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {t("Choose the matching tests from this laboratory's list. Ask the laboratory if you are unsure which test matches.")}
                </p>
              </div>
            )}
            <label className="block space-y-1 text-sm font-medium text-ink">
              {t("Search tests")}
              <input className="hms-control w-full" onChange={(event) => setQuery(event.target.value)} value={query} />
            </label>
            <ul className="space-y-2">
              {visibleTests.map((test) => (
                <li key={test._id}>
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${chosen.includes(test._id) ? "border-primary bg-primary-light/40" : "border-slate-200"}`}>
                    <input checked={chosen.includes(test._id)} className="mt-1" onChange={() => toggle(test._id)} type="checkbox" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium text-ink">{test.name}{test.code ? ` (${test.code})` : ""}</span>
                        <span className="font-semibold text-ink">{rupees(test.priceRs)}</span>
                      </span>
                      <span className="block text-xs text-slate-500">
                        {t("Result in about")} {test.turnaroundHours} {t("hours")}
                        {test.homeCollection && homeOffered ? ` · ${t("Home collection possible")}` : ""}
                      </span>
                      {test.preparation && (
                        <span className="mt-1 block text-xs text-slate-600">{t("Preparation from the laboratory")}: {test.preparation}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <aside className="hms-surface h-fit space-y-4 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-ink">{t("Your booking")}</h2>
            {!token ? (
              <p className="text-sm text-slate-500">{t("Log in to book lab tests.")}</p>
            ) : (
              <>
                {referrals.length > 0 && (
                  <label className="block space-y-1 text-sm font-medium text-ink">
                    {t("Doctor's referral (optional)")}
                    <select className="hms-control w-full" onChange={(event) => setReferralId(event.target.value)} value={referralId}>
                      <option value="">{t("No referral")}</option>
                      {referrals.map((item) => (
                        <option key={item.appointmentId} value={item.appointmentId}>
                          {item.doctorName} · {item.slotDate?.replaceAll("_", "/")}
                          {item.patientName ? ` · ${item.patientName}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block space-y-1 text-sm font-medium text-ink">
                  {t("Who is the test for?")}
                  <select className="hms-control w-full" disabled={Boolean(referral)} onChange={(event) => setDependentId(event.target.value)} value={dependentId}>
                    <option value="">{t("Myself")}</option>
                    {dependents.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}
                  </select>
                </label>
                <fieldset className="space-y-2 text-sm">
                  <legend className="font-medium text-ink">{t("Sample collection")}</legend>
                  <label className="flex items-center gap-2">
                    <input checked={method === "lab-visit"} name="method" onChange={() => setMethod("lab-visit")} type="radio" />
                    {t("I will visit the laboratory")}
                  </label>
                  <label className={`flex items-center gap-2 ${homeAllowed ? "" : "opacity-50"}`}>
                    <input checked={method === "home"} disabled={!homeAllowed} name="method" onChange={() => setMethod("home")} type="radio" />
                    {t("Collect the sample at my home")}
                  </label>
                  {homeOffered && !homeAllowed && chosen.length > 0 && (
                    <p className="text-xs text-slate-500">{t("Some chosen tests need a visit to the laboratory.")}</p>
                  )}
                </fieldset>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-sm font-medium text-ink">
                    {t("Date")}
                    <input className="hms-control w-full" max={maxDate} min={minDate} onChange={(event) => setDate(event.target.value)} required type="date" value={date} />
                  </label>
                  <label className="space-y-1 text-sm font-medium text-ink">
                    {t("Time")}
                    <select className="hms-control w-full" onChange={(event) => setWindow(event.target.value)} value={window}>
                      {windows.map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </label>
                </div>
                {method === "home" && (
                  <div className="space-y-2">
                    <input className="hms-control w-full" maxLength={180} onChange={(event) => setAddress((current) => ({ ...current, line1: event.target.value }))} placeholder={t("House, street, area")} required value={address.line1} />
                    <input className="hms-control w-full" maxLength={100} onChange={(event) => setAddress((current) => ({ ...current, city: event.target.value }))} placeholder={t("City")} required value={address.city} />
                    <input className="hms-control w-full" maxLength={40} onChange={(event) => setAddress((current) => ({ ...current, phone: event.target.value }))} placeholder={t("Phone number")} required type="tel" value={address.phone} />
                  </div>
                )}
                {referral && (
                  <label className="flex items-start gap-2 text-xs text-slate-600">
                    <input checked={shareWithDoctor} className="mt-0.5" onChange={(event) => setShareWithDoctor(event.target.checked)} type="checkbox" />
                    {t("Let the referring doctor see the report. You can change this later.")}
                  </label>
                )}
                <div className="border-t border-slate-100 pt-3 text-sm">
                  {fee > 0 && <p className="flex justify-between"><span>{t("Home collection fee")}</span><span>{rupees(fee)}</span></p>}
                  <p className="flex justify-between font-semibold text-ink"><span>{t("Total to pay at the laboratory")}</span><span>{rupees(total)}</span></p>
                </div>
              </>
            )}
            <button className="hms-button-primary w-full" disabled={booking || (token && chosen.length === 0)} type="submit">
              {t(!token ? "Log in to book" : booking ? "Booking..." : "Book tests")}
            </button>
          </aside>
        </form>
      )}
    </main>
  );
};

export default LabTests;
