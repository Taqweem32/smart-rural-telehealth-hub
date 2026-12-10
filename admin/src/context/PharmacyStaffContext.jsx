/* eslint react/prop-types: off */
import { createContext, useState } from "react";

// Phase 6B: pharmacy portal sign-in (token sent as the `phtoken` header).
export const PharmacyStaffContext = createContext();

const PharmacyStaffContextProvider = ({ children }) => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [phToken, setPhTokenState] = useState(() => localStorage.getItem("phToken") || "");

  const setPhToken = (token) => {
    if (token) localStorage.setItem("phToken", token);
    else localStorage.removeItem("phToken");
    setPhTokenState(token || "");
  };

  return (
    <PharmacyStaffContext.Provider value={{ backendUrl, phToken, setPhToken }}>
      {children}
    </PharmacyStaffContext.Provider>
  );
};

export default PharmacyStaffContextProvider;
