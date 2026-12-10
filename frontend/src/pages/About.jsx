import { assets } from "../assets/assets";
import { useLanguage } from "../i18n.jsx";

const About = () => {
  const { t } = useLanguage();
  return (
    <div>
      <div className="text-center text-2xl pt-10 text-gray-500">
        <p>
          {t("ABOUT")} <span className="text-gray-700 font-medium">{t("US")}</span>
        </p>
      </div>
      <div className="my-10 flex flex-col md:flex-row gap-12">
        <img
          src={assets.about_image}
          alt=""
          className="w-full md:max-w-[360px]"
        />
        <div className="flex flex-col justify-center gap-6 md:w-2/4 text-lg text-gray-600">
          <p>
            {t("Welcome to SRTHS, your trusted partner in managing your healthcare needs conveniently and efficiently. We understand the challenges people face when scheduling doctor appointments and managing health records.")}
          </p>
          <p>
            {t("SRTHS is committed to excellence in healthcare technology. We continuously improve our platform to make healthcare easier to access. Whether you are booking your first appointment or managing ongoing care, we are here to support you.")}
          </p>
          <strong className="text-gray-800">{t("Our Vision")}</strong>
          <p>
            {t("Our vision is to create a seamless healthcare experience for everyone. We aim to connect patients and healthcare providers so people can access care when they need it.")}
          </p>
        </div>
      </div>

      <div className="text-xl my-4 text-gray-400">
        <p>
          {t("WHY")} <span className="text-gray-700 font-semibold">{t("CHOOSE US")}</span>
        </p>
      </div>
      <div className="flex flex-col md:flex-row mb-20">
        <div className="hover:text-white hover:bg-primary border px-10 md:px16 py-8 sm:py-16 flex flex-col gap-5 text-[15px] transition-all duration-300 text-gray-600 cursor-pointer">
          <strong>{t("EFFICIENCY:")}</strong>
          <p>
            {t("Simple appointment scheduling that fits your busy lifestyle.")}
          </p>
        </div>
        <div className="hover:text-white hover:bg-primary border px-10 md:px16 py-8 sm:py-16 flex flex-col gap-5 text-[15px] transition-all duration-300 text-gray-600 cursor-pointer">
          <strong>{t("CONVENIENCE:")}</strong>
          <p>
            {t("Access trusted healthcare professionals in your area.")}
          </p>
        </div>
        <div className="hover:text-white hover:bg-primary border px-10 md:px16 py-8 sm:py-16 flex flex-col gap-5 text-[15px] transition-all duration-300 text-gray-600 cursor-pointer">
          <strong>{t("PERSONALIZATION:")}</strong>
          <p>
            {t("Personalized recommendations and reminders to help you manage your health.")}
          </p>
        </div>
      </div>
    </div>
  );
};

export default About;
