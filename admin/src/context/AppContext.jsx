/* eslint react/prop-types: off */
import { createContext } from "react";
import { useLanguage } from "../i18n.jsx";

export const AppContext = createContext();

const AppContextProvider = (props) => {
  const { language } = useLanguage();
  const currency = "PKR";
  const slotDateFormat = (slotDate) => {
    const [day, month, year] = slotDate.split("_").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(
      language === "ur" ? "ur-PK" : "en-PK",
      { day: "numeric", month: "short", year: "numeric" }
    );
  };
  // Returns null when no usable date of birth was given (e.g. "Not Selected").
  const calculateAge = (dob) => {
    const today = new Date();
    const birthDate = new Date(dob);
    if (!dob || Number.isNaN(birthDate.getTime()) || birthDate > today) return null;
    let age = today.getFullYear() - birthDate.getFullYear();
    const month = today.getMonth() - birthDate.getMonth();
    if (month < 0 || (month === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };
  const value = {
    calculateAge,
    slotDateFormat,
    currency,
  };
  return (
    <AppContext.Provider value={value}>{props.children}</AppContext.Provider>
  );
};

export default AppContextProvider;
