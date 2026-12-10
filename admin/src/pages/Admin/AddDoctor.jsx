import { useContext, useState } from "react";
import { assets } from "../../assets/assets.js";
import { AdminContext } from "../../context/AdminContext.jsx";
import { toast } from "react-toastify";
import axios from "axios";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import { ClipLoader } from "react-spinners";
import { useLanguage } from "../../i18n.jsx";
import { Link, useLocation, useNavigate } from "react-router-dom";

const AddDoctor = () => {
  const { t, tm } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const registrationMode = location.pathname === "/doctor-signup";
  const [docImage, setDocImg] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false); // For toggling password visibility
  const [experience, setExperience] = useState("1 Year");
  const [fee, setFee] = useState("");
  const [about, setAbout] = useState("");
  const [speciality, setSpeciality] = useState("General physician");
  const [gender, setGender] = useState("Not specified");
  const [languages, setLanguages] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [degree, setDegree] = useState("");
  const [pmdcNumber, setPmdcNumber] = useState("");
  const [address1, setAddress1] = useState("");
  const [address2, setAddress2] = useState("");
  const { backendUrl, aToken } = useContext(AdminContext);
  const [loading, setLoading] = useState(false); // For showing loader on form submission

  const onSubmitHandler = async (e) => {
    e.preventDefault();
    try {
      if (!docImage) {
        return toast.error(t("Image not Selected"));
      }
      if ((latitude && !longitude) || (!latitude && longitude)) {
        return toast.error(t("Enter both doctor location coordinates"));
      }
      if (
        (latitude && (Number(latitude) < -90 || Number(latitude) > 90)) ||
        (longitude && (Number(longitude) < -180 || Number(longitude) > 180))
      ) {
        return toast.error(t("Enter valid latitude and longitude coordinates"));
      }
      setLoading(true); // Start loader
      const formData = new FormData();
      formData.append("image", docImage);
      formData.append("name", name);
      formData.append("email", email);
      formData.append("password", password);
      formData.append("experience", experience);
      formData.append("fee", Number(fee));
      formData.append("about", about);
      formData.append("speciality", speciality);
      formData.append("gender", gender);
      formData.append("languages", languages);
      formData.append("latitude", latitude);
      formData.append("longitude", longitude);
      formData.append("degree", degree);
      if (registrationMode && pmdcNumber.trim()) {
        formData.append("pmdcNumber", pmdcNumber.trim());
      }
      formData.append(
        "address",
        JSON.stringify({ line1: address1, line2: address2 })
      );

      const { data } = await axios.post(
        backendUrl +
          (registrationMode
            ? "/api/doctor/register"
            : "/api/admin/add-doctor"),
        formData,
        {
          headers: registrationMode ? {} : { aToken },
        }
      );
      if (data.success) {
        toast.success(tm(data));
        if (registrationMode) {
          navigate("/");
          return;
        }
        setName("");
        setEmail("");
        setAbout("");
        setPassword("");
        setAddress1("");
        setAddress2("");
        setDegree("");
        setFee("");
        setLanguages("");
        setLatitude("");
        setLongitude("");
        setDocImg(false);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setLoading(false); // Stop loader
    }
  };

  return (
    <form
      className={registrationMode ? "min-h-screen bg-canvas px-4 py-8" : "m-5 w-full"}
      onSubmit={(e) => onSubmitHandler(e)}
    >
      <div className={registrationMode ? "mx-auto max-w-4xl" : ""}>
        {registrationMode && (
          <div className="mb-5 flex items-center justify-between">
            <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary-dark">
              {t("CarePoint portal")}
            </span>
            <Link className="text-sm font-medium text-primary underline" to="/">
              {t("Back to doctor login")}
            </Link>
          </div>
        )}
        <p className="mb-3 text-xl font-medium">
          {t(registrationMode ? "Doctor registration" : "Add Doctor")}
        </p>
        {registrationMode && (
          <p className="mb-4 text-sm text-slate-600">
            {t("Submit your details for admin review. Your profile will not be listed until approved.")}
          </p>
        )}
      <div className="bg-white px-8 py-8 border rounded w-full max-w-4xl max-h-[80vh] overflow-y-scroll">
        <div className="flex items-center gap-4 mb-8 text-gray-500">
          <label htmlFor="docImage">
            <img
              src={
                docImage ? URL.createObjectURL(docImage) : assets.upload_area
              }
              alt=""
              className="w-16 bg-gray-100 rounded-full cursor-pointer"
            />
          </label>
          <input
            onChange={(e) => setDocImg(e.target.files[0])}
            type="file"
            id="docImage"
            className="hidden"
          />
          <p>
            {t("Upload Doctor Picture")}
          </p>
        </div>
        <div className="flex flex-col lg:flex-row items-start gap-10 text-gray-600">
          <div className="w-full lg:flex-1 flex flex-col gap-4">
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Doctor Name")}</p>
              <input
                className="border rounded px-3 py-2 outline-primary"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("Name")}
                required
              />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Doctor Email")}</p>
              <input
                className="border rounded px-3 py-2 outline-primary"
                type="email"
                placeholder={t("Email")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Doctor Password")}</p>
              <div className="relative">
                <input
                  className="border rounded px-3 py-2 w-full outline-primary"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("Password")}
                  required
                />
                <span
                  className="absolute top-1/2 right-3 transform -translate-y-1/2 cursor-pointer"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <FaEyeSlash /> : <FaEye />}
                </span>
              </div>
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Experience")}</p>
              <select
                className="border rounded px-3 py-2 outline-primary"
                value={experience}
                onChange={(e) => setExperience(e.target.value)}
              >
                {Array.from({ length: 10 }, (_, index) => (
                  <option key={index + 1} value={`${index + 1} Year`}>
                    {index + 1} {t("Year")}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Doctor Fee")}</p>
              <input
                type="number"
                placeholder={t("Fee")}
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
                required
              />
            </div>
          </div>
          <div className="w-full lg:flex-1 flex flex-col gap-4">
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Speciality")}</p>
              <select
                value={speciality}
                onChange={(e) => setSpeciality(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
              >
                {["General physician", "Gynecologist", "Dermatologist", "Pediatricians", "Neurologist", "Gastroenterologist"].map((item) => (
                  <option key={item} value={item}>{t(item)}</option>
                ))}
              </select>
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Doctor Gender")}</p>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
              >
                <option value="Not specified">{t("Not specified")}</option>
                <option value="Female">{t("Female")}</option>
                <option value="Male">{t("Male")}</option>
                <option value="Other">{t("Other / self-described")}</option>
              </select>
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Languages spoken")}</p>
              <input
                type="text"
                placeholder={t("For example: English, Hindi")}
                value={languages}
                onChange={(e) => setLanguages(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
              />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Education")}</p>
              <input
                type="text"
                placeholder={t("Education")}
                value={degree}
                onChange={(e) => setDegree(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
                required
              />
            </div>
            {registrationMode && (
              <div className="flex-1 flex flex-col gap-1">
                <p>{t("PMDC registration number (optional)")}</p>
                <input
                  type="text"
                  maxLength={40}
                  value={pmdcNumber}
                  onChange={(e) => setPmdcNumber(e.target.value)}
                  className="border rounded px-3 py-2 outline-primary"
                />
                <p className="text-xs text-slate-500">
                  {t("An administrator checks it before patients see a “Registration checked” badge.")}
                </p>
              </div>
            )}
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Address")}</p>
              <input
                type="text"
                placeholder={`${t("Address")} 1`}
                value={address1}
                onChange={(e) => setAddress1(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
                required
              />
              <input
                type="text"
                placeholder={`${t("Address")} 2`}
                value={address2}
                onChange={(e) => setAddress2(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
                required
              />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <p>{t("Office coordinates for nearest-doctor matching (optional)")}</p>
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                placeholder={t("Latitude")}
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
              />
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                placeholder={t("Longitude")}
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="border rounded px-3 py-2 outline-primary"
              />
              <p className="text-xs text-gray-500">
                {t("Add both coordinates to include this doctor in distance ranking.")}
              </p>
            </div>
          </div>
        </div>
        <div>
          <p className="mt-4 mb-2">{t("About Doctor")}</p>
          <textarea
            className="w-full px-4 pt-2 border rounded "
            placeholder={t("Write About Doctor")}
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            rows={5}
            required
          />
        </div>
        <button
          className="bg-primary px-10 py-3 mt-4 text-white rounded-full flex items-center justify-center"
          disabled={loading} // Disable button while loading
        >
          {loading ? (
            <ClipLoader size={24} color="#ffffff" />
          ) : (
            t(registrationMode ? "Submit application" : "Add Doctor")
          )}
        </button>
      </div>
      </div>
    </form>
  );
};

export default AddDoctor;
