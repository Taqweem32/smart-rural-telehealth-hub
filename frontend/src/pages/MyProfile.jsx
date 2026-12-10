import { useContext, useState } from "react";
import { AppContext } from "../context/AppContext";
import { assets } from "../assets/assets";
import axios from "axios";
import { toast } from "react-toastify";
import { AiOutlineLoading3Quarters } from "react-icons/ai";
import { useLanguage } from "../i18n.jsx";
import HealthProfile from "../components/HealthProfile.jsx";
import FamilyMembers from "../components/FamilyMembers.jsx";

const MyProfile = () => {
  const { t, tm } = useLanguage();
  const { userData, setUserData, backendUrl, token, loadUserProfileData } =
    useContext(AppContext);
  const [isEdit, setIsEdit] = useState(false);
  const [image, setImage] = useState(false);
  const [loading, setLoading] = useState(false);

  const updateUserProfileData = async () => {
    setLoading(true); // Start loading
    try {
      const formData = new FormData();
      formData.append("name", userData.name);
      formData.append("phone", userData.phone);
      formData.append("address", JSON.stringify(userData.address));
      formData.append("dob", userData.dob);
      formData.append("gender", userData.gender);
      image && formData.append("image", image);

      const { data } = await axios.post(
        backendUrl + "/api/user/update-profile",
        formData,
        { headers: { token } }
      );

      if (data.success) {
        toast.success(tm(data));
        await loadUserProfileData();
        setIsEdit(false);
        setImage(false);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setLoading(false); // End loading
    }
  };

  return (
    userData && (
      <main className="mx-auto my-8 w-full max-w-3xl pb-12">
        <header className="mb-6">
          <p className="hms-eyebrow">{t("Your account")}</p>
          <h1 className="hms-section-title mt-1">{t("My profile")}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {t("Keep your contact details up to date for appointment requests.")}
          </p>
        </header>
        <section className="hms-surface flex flex-col gap-4 p-5 text-sm sm:p-8">
        {isEdit ? (
          <label htmlFor="image">
            <div className="inline-block relative cursor-pointer">
              <img
                src={image ? URL.createObjectURL(image) : userData.image}
                alt=""
                className="h-28 w-28 rounded-2xl object-cover opacity-80"
              />
              <img
                src={image ? "" : assets.upload_icon}
                alt=""
                className="absolute bottom-10 right-10 w-10"
              />
            </div>
            <input
              onChange={(e) => setImage(e.target.files[0])}
              type="file"
              id="image"
              hidden
            />
          </label>
        ) : (
          <img className="h-28 w-28 rounded-2xl object-cover" src={userData.image} alt="" />
        )}
        {isEdit ? (
          <input
            type="text"
            className="hms-control mt-2 max-w-full text-2xl font-semibold"
            value={userData.name}
            spellCheck={false}
            onChange={(e) =>
              setUserData((prev) => ({ ...prev, name: e.target.value }))
            }
          />
        ) : (
          <p className="mt-1 text-2xl font-semibold text-ink">
            {userData.name}
          </p>
        )}
        <hr className="border-slate-100" />
        <div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.14em] text-primary">{t("Contact information")}</p>
          <div className="mt-4 grid grid-cols-[minmax(100px,1fr)_2fr] gap-y-3 text-sm text-slate-700">
            <p className="font-medium">{t("Email Id:")}</p>
            <p className="break-all text-primary-dark">{userData.email}</p>
            <p className="font-medium">{t("Phone:")}</p>
            {isEdit ? (
              <input
                type="tel"
                className="hms-control max-w-52"
                value={userData.phone}
                onChange={(e) =>
                  setUserData((prev) => ({ ...prev, phone: e.target.value }))
                }
              />
            ) : (
              <p className="text-slate-600">{userData.phone}</p>
            )}
            <p className="font-medium">{t("Address:")}</p>
            {isEdit ? (
              <p>
                <input
                  type="text"
                  className="hms-control"
                  value={userData.address.line1}
                  spellCheck={false}
                  onChange={(e) =>
                    setUserData((prev) => ({
                      ...prev,
                      address: { ...prev.address, line1: e.target.value },
                    }))
                  }
                />
                <br />
                <input
                  type="text"
                  value={userData.address.line2}
                  className="hms-control"
                  spellCheck={false}
                  onChange={(e) =>
                    setUserData((prev) => ({
                      ...prev,
                      address: { ...prev.address, line2: e.target.value },
                    }))
                  }
                />
              </p>
            ) : (
              <p className="text-slate-500">
                {userData.address.line1}
                <br />
                {userData.address.line2}
              </p>
            )}
          </div>
        </div>
        <div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.14em] text-primary">{t("Basic information")}</p>
          <div className="mt-4 grid grid-cols-[minmax(100px,1fr)_2fr] gap-y-3 text-sm text-slate-700">
            <p className="font-medium">{t("Gender:")}</p>
            {isEdit ? (
              <select
                onChange={(e) =>
                  setUserData((prev) => ({ ...prev, gender: e.target.value }))
                }
                value={userData.gender}
                className="hms-control max-w-40"
              >
                <option value="Male">{t("Male")}</option>
                <option value="Female">{t("Female")}</option>
                <option value="Other">{t("Other")}</option>
              </select>
            ) : (
              <p className="text-slate-500">{userData.gender}</p>
            )}
            <p className="font-medium">{t("Birthday:")}</p>
            {isEdit ? (
              <input
                type="date"
                value={userData.dob}
                className="hms-control max-w-48"
                onChange={(e) =>
                  setUserData((prev) => ({ ...prev, dob: e.target.value }))
                }
              />
            ) : (
              <p className="text-slate-500">{userData.dob}</p>
            )}
          </div>
        </div>
        <div className="mt-6 flex gap-3 border-t border-slate-100 pt-5">
          {isEdit ? (
            <button
              className="hms-button-primary"
              onClick={updateUserProfileData}
              disabled={loading}
            >
              {loading ? (
                <AiOutlineLoading3Quarters className="animate-spin text-xl" />
              ) : (
                t("Save Information")
              )}
            </button>
          ) : (
            <button
              className="hms-button-secondary"
              onClick={() => setIsEdit(true)}
            >
              {t("Edit")}
            </button>
          )}
          </div>
          </section>
          <HealthProfile />
          <FamilyMembers />
        </main>
    )
  );
};

export default MyProfile;
