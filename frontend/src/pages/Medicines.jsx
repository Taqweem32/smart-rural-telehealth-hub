import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Phase 6B: search medicines, choose a pharmacy, build an order and pick
// pickup or delivery. Prescription-only medicines need one of the patient's
// own prescriptions from a doctor visit, and a pharmacist checks it before the
// order is prepared. Payment is made at the pharmacy or on delivery.

const formLabels = {
  tablet: "Tablet",
  capsule: "Capsule",
  syrup: "Syrup",
  injection: "Injection",
  cream: "Cream",
  drops: "Drops",
  inhaler: "Inhaler",
  other: "Other",
};

const Medicines = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { backendUrl, token, userData } = useContext(AppContext);
  // null while loading, so a failed request is not shown as "no pharmacies".
  const [pharmacies, setPharmacies] = useState(null);
  const [pharmacyId, setPharmacyId] = useState("");
  const [catalog, setCatalog] = useState({ pharmacy: null, medicines: [] });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  // medicineId -> quantity
  const [cart, setCart] = useState({});
  const [prescriptions, setPrescriptions] = useState([]);
  const [prescriptionId, setPrescriptionId] = useState(searchParams.get("prescription") || "");
  const [dependentId, setDependentId] = useState("");
  const [method, setMethod] = useState("pickup");
  const [address, setAddress] = useState({ line1: "", city: "", phone: "" });
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    axios
      .get(`${backendUrl}/api/pharmacies`)
      .then(({ data }) => {
        if (data.success) {
          setPharmacies(data.pharmacies);
          setPharmacyId((current) => current || data.pharmacies[0]?._id || "");
        } else toast.error(tm(data));
      })
      .catch((error) => {
        console.error(error);
        toast.error(tm(error.response?.data || { message: error.message }));
      });
  }, [backendUrl, tm]);

  useEffect(() => {
    if (!pharmacyId) return;
    setCart({});
    axios
      .get(`${backendUrl}/api/pharmacies/catalog/${pharmacyId}`)
      .then(({ data }) => {
        if (data.success) setCatalog({ pharmacy: data.pharmacy, medicines: data.medicines });
      })
      .catch((error) => console.error(error));
  }, [backendUrl, pharmacyId]);

  useEffect(() => {
    if (!token) return;
    axios
      .get(`${backendUrl}/api/pharmacies/my/prescriptions`, { headers: { token } })
      .then(({ data }) => {
        if (data.success) setPrescriptions(data.prescriptions);
      })
      .catch((error) => console.error(error));
  }, [backendUrl, token]);

  const prescription = prescriptions.find((item) => item.appointmentId === prescriptionId);
  // A prescription is for one person; the order follows it.
  useEffect(() => {
    if (prescription) setDependentId(prescription.dependentId || "");
  }, [prescription]);

  useEffect(() => {
    if (userData?.phone && !address.phone) setAddress((current) => ({ ...current, phone: userData.phone }));
  }, [userData, address.phone]);

  const deliveryOffered = Boolean(catalog.pharmacy?.pharmacySettings?.delivery);
  useEffect(() => {
    if (method === "delivery" && !deliveryOffered) setMethod("pickup");
  }, [deliveryOffered, method]);

  const rupees = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;
  const chosen = catalog.medicines.filter((medicine) => cart[medicine._id]);
  const needsPrescription = chosen.some((medicine) => medicine.prescriptionRequired);
  const fee = method === "delivery" ? catalog.pharmacy?.pharmacySettings?.deliveryFeeRs || 0 : 0;
  const total = chosen.reduce((sum, medicine) => sum + medicine.priceRs * cart[medicine._id], 0) + fee;
  const dependents = (userData?.dependents || []).filter((member) => !member.archived);
  const visible = catalog.medicines.filter((medicine) =>
    `${medicine.name} ${medicine.genericName} ${medicine.category}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  const setQuantity = (medicine, value) => {
    const quantity = Math.max(0, Math.min(Number(value) || 0, medicine.maxQuantity));
    setCart((current) => {
      const next = { ...current };
      if (quantity) next[medicine._id] = quantity;
      else delete next[medicine._id];
      return next;
    });
  };

  const searchAll = async () => {
    if (query.trim().length < 2) {
      toast.error(t("Enter at least 2 letters to search"));
      return;
    }
    try {
      const { data } = await axios.get(`${backendUrl}/api/pharmacies/search`, { params: { q: query.trim() } });
      if (data.success) setResults(data.results);
      else toast.error(tm(data));
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const place = async (event) => {
    event.preventDefault();
    if (!token) {
      navigate("/login");
      return;
    }
    setPlacing(true);
    try {
      const body = {
        providerId: pharmacyId,
        items: chosen.map((medicine) => ({ medicineId: medicine._id, quantity: cart[medicine._id] })),
        fulfilmentMethod: method,
      };
      if (dependentId) body.dependentId = dependentId;
      if (prescription) body.prescriptionAppointmentId = prescription.appointmentId;
      if (method === "delivery") body.address = address;
      const { data } = await axios.post(`${backendUrl}/api/pharmacies/my/orders`, body, { headers: { token } });
      if (data.success) {
        toast.success(tm(data));
        navigate("/my-medicine-orders");
      } else toast.error(tm(data));
    } catch (error) {
      console.error(error);
      toast.error(tm(error.response?.data || { message: error.message }));
    } finally {
      setPlacing(false);
    }
  };

  return (
    <main className="mb-16 space-y-6">
      <section>
        <p className="hms-eyebrow">{t("Pharmacy")}</p>
        <h1 className="hms-section-title mt-1">{t("Order medicines")}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
          {t("Choose a pharmacy and your medicines. Prescription-only medicines need a prescription from one of your doctor visits, and a pharmacist checks it before your order is prepared. You pay at the pharmacy or on delivery.")}
        </p>
      </section>

      {pharmacies === null ? null : pharmacies.length === 0 ? (
        <div className="hms-surface p-6 text-sm text-slate-500">{t("No pharmacies are taking orders yet.")}</div>
      ) : (
        <form className="grid gap-6 lg:grid-cols-[1fr_360px]" onSubmit={place}>
          <section className="hms-surface space-y-4 p-5 sm:p-6">
            <label className="block space-y-1 text-sm font-medium text-ink">
              {t("Pharmacy")}
              <select className="hms-control w-full" onChange={(event) => setPharmacyId(event.target.value)} value={pharmacyId}>
                {pharmacies.map((pharmacy) => (
                  <option key={pharmacy._id} value={pharmacy._id}>{pharmacy.name} · {pharmacy.address?.city}</option>
                ))}
              </select>
            </label>
            {catalog.pharmacy && (
              <p className="text-xs text-slate-500">
                {catalog.pharmacy.address?.line1}, {catalog.pharmacy.address?.city} · {catalog.pharmacy.phone} · {catalog.pharmacy.openingHours}
                {deliveryOffered ? ` · ${t("Home delivery available")} (${rupees(catalog.pharmacy.pharmacySettings.deliveryFeeRs)})` : ""}
              </p>
            )}
            {prescription && (
              <div className="rounded-xl border border-primary/20 bg-primary-light/40 p-3 text-sm">
                <p className="font-medium text-ink">{t("Your prescription from")} {prescription.doctorName}</p>
                <ul className="mt-1 text-xs text-slate-600">
                  {prescription.medicines.map((medicine, index) => (
                    <li key={`${medicine.name}-${index}`}>{medicine.name} {medicine.strength} · {medicine.dosage} · {medicine.frequency} · {medicine.duration}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-slate-600">{t("Choose the matching medicines from this pharmacy's list. The pharmacist will check them against the prescription.")}</p>
              </div>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[200px] flex-1 space-y-1 text-sm font-medium text-ink">
                {t("Search medicines")}
                <input className="hms-control w-full" maxLength={80} onChange={(event) => { setQuery(event.target.value); setResults(null); }} value={query} />
              </label>
              <button className="hms-button-secondary" onClick={searchAll} type="button">{t("Search all pharmacies")}</button>
            </div>
            {results && (
              <div className="rounded-xl border border-slate-200 p-3 text-sm">
                <p className="font-medium text-ink">{t("Found at these pharmacies")}</p>
                {results.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">{t("No pharmacy lists this medicine.")}</p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {results.map((result) => (
                      <li className="flex flex-wrap items-center justify-between gap-2" key={`${result.providerId}-${result._id}`}>
                        <span>
                          {result.name} {result.strength} · {result.pharmacyName} ({result.city}) · {rupees(result.priceRs)}
                          {result.inStock ? "" : ` · ${t("Out of stock")}`}
                        </span>
                        {result.providerId !== pharmacyId && (
                          <button className="rounded-lg border border-slate-200 px-2 py-0.5 text-xs font-semibold" onClick={() => { setPharmacyId(result.providerId); setResults(null); }} type="button">
                            {t("Use this pharmacy")}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <ul className="space-y-2">
              {visible.map((medicine) => (
                <li className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm ${cart[medicine._id] ? "border-primary bg-primary-light/40" : "border-slate-200"}`} key={medicine._id}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">
                      {medicine.name} {medicine.strength}
                      {medicine.prescriptionRequired && (
                        <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{t("Prescription only")}</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">
                      {medicine.genericName ? `${medicine.genericName} · ` : ""}{t(formLabels[medicine.form] || "Other")} · {rupees(medicine.priceRs)} {t("each")}
                      {medicine.inStock ? "" : ` · ${t("Out of stock")}`}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    {t("Quantity")}
                    <input
                      className="hms-control w-20"
                      disabled={!medicine.inStock}
                      max={medicine.maxQuantity}
                      min={0}
                      onChange={(event) => setQuantity(medicine, event.target.value)}
                      type="number"
                      value={cart[medicine._id] || 0}
                    />
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <aside className="hms-surface h-fit space-y-4 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-ink">{t("Your order")}</h2>
            {!token ? (
              <p className="text-sm text-slate-500">{t("Log in to order medicines.")}</p>
            ) : (
              <>
                <label className="block space-y-1 text-sm font-medium text-ink">
                  {t("Prescription")}
                  <select className="hms-control w-full" onChange={(event) => setPrescriptionId(event.target.value)} value={prescriptionId}>
                    <option value="">{t("No prescription")}</option>
                    {prescriptions.map((item) => (
                      <option key={item.appointmentId} value={item.appointmentId}>
                        {item.doctorName} · {item.slotDate?.replaceAll("_", "/")}
                        {item.patientName ? ` · ${item.patientName}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {needsPrescription && !prescription && (
                  <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                    {t(prescriptions.length
                      ? "Choose the prescription for the prescription-only medicines."
                      : "Prescription-only medicines need a prescription from a doctor visit on this platform. Book a consultation first.")}
                  </p>
                )}
                <label className="block space-y-1 text-sm font-medium text-ink">
                  {t("Who are the medicines for?")}
                  <select className="hms-control w-full" disabled={Boolean(prescription)} onChange={(event) => setDependentId(event.target.value)} value={dependentId}>
                    <option value="">{t("Myself")}</option>
                    {dependents.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}
                  </select>
                </label>
                <fieldset className="space-y-2 text-sm">
                  <legend className="font-medium text-ink">{t("How do you want to receive them?")}</legend>
                  <label className="flex items-center gap-2">
                    <input checked={method === "pickup"} name="method" onChange={() => setMethod("pickup")} type="radio" />
                    {t("I will collect from the pharmacy")}
                  </label>
                  <label className={`flex items-center gap-2 ${deliveryOffered ? "" : "opacity-50"}`}>
                    <input checked={method === "delivery"} disabled={!deliveryOffered} name="method" onChange={() => setMethod("delivery")} type="radio" />
                    {t("Deliver to my home")}
                  </label>
                </fieldset>
                {method === "delivery" && (
                  <div className="space-y-2">
                    <input className="hms-control w-full" maxLength={180} onChange={(event) => setAddress((current) => ({ ...current, line1: event.target.value }))} placeholder={t("House, street, area")} required value={address.line1} />
                    <input className="hms-control w-full" maxLength={100} onChange={(event) => setAddress((current) => ({ ...current, city: event.target.value }))} placeholder={t("City")} required value={address.city} />
                    <input className="hms-control w-full" maxLength={40} onChange={(event) => setAddress((current) => ({ ...current, phone: event.target.value }))} placeholder={t("Phone number")} required type="tel" value={address.phone} />
                  </div>
                )}
                <ul className="space-y-1 border-t border-slate-100 pt-3 text-sm">
                  {chosen.map((medicine) => (
                    <li className="flex justify-between gap-2" key={medicine._id}>
                      <span>{medicine.name} × {cart[medicine._id]}</span>
                      <span>{rupees(medicine.priceRs * cart[medicine._id])}</span>
                    </li>
                  ))}
                  {fee > 0 && <li className="flex justify-between"><span>{t("Delivery fee")}</span><span>{rupees(fee)}</span></li>}
                  <li className="flex justify-between font-semibold text-ink"><span>{t("Total to pay")}</span><span>{rupees(total)}</span></li>
                </ul>
              </>
            )}
            <button
              className="hms-button-primary w-full"
              disabled={placing || (token && (chosen.length === 0 || (needsPrescription && !prescription)))}
              type="submit"
            >
              {t(!token ? "Log in to order" : placing ? "Placing order..." : "Place order")}
            </button>
          </aside>
        </form>
      )}
    </main>
  );
};

export default Medicines;
