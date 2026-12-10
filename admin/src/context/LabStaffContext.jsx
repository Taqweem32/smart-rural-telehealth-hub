/* eslint react/prop-types: off */
import { createContext, useState } from "react";

// Phase 6A: laboratory portal sign-in (token sent as the `ltoken` header).
export const LabStaffContext = createContext();

const LabStaffContextProvider = ({ children }) => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [lToken, setLTokenState] = useState(() => localStorage.getItem("lToken") || "");

  const setLToken = (token) => {
    if (token) localStorage.setItem("lToken", token);
    else localStorage.removeItem("lToken");
    setLTokenState(token || "");
  };

  return (
    <LabStaffContext.Provider value={{ backendUrl, lToken, setLToken }}>
      {children}
    </LabStaffContext.Provider>
  );
};

export default LabStaffContextProvider;
