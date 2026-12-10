import { assets } from "../assets/assets";
import { useLanguage } from "../i18n.jsx";

const Contact = () => {
  const { t } = useLanguage();
  return (
    <div>
      <div className="text-center text-2xl pt-10  text-gray-500">
        <p>
          {t("CONTACT")} <span className="text-gray-700 font-semibold">{t("US")}</span>
        </p>
      </div>
      <div className="my-10 flex flex-col justify-center md:flex-row gap-10 mb-28 text-md">
        <img
          className="w-full md:max-w-[360px]"
          src={assets.contact_image}
          alt=""
        />
        <div className="flex flex-col justify-center items-start gap-6">
          <p className="font-semibold text-xl text-gray-600">{t("OUR OFFICE")}</p>
          <p className="text-gray-500">
            Lyari <br />
            Karachi,Pakistan         </p>
          <p className="text-gray-500">
            {t("Tel:")} +92 3470533690 <br />
            {t("Email:")} taqwimkhan@gmail.com{" "}
          </p>
          <p className="font-semibold text-lg text-gray-600">
            {t("CAREERS AT SRTHS")}
          </p>
          <p className="text-gray-500">
            {t("Learn more about our teams and job openings.")}
          </p>
          <button className="border border-black px-8 py-4 text-md hover:bg-black hover:text-white transition-all duration-500">
            {t("Explore Jobs")}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Contact;
