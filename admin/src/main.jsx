import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { BrowserRouter } from "react-router-dom";
import AdminContextProvider from "./context/AdminContext.jsx";
import DoctorContextProvider from "./context/DoctorContext.jsx";
import AppContextProvider from "./context/AppContext.jsx";
import "./index.css";
import { LanguageProvider } from "./i18n.jsx";
import HubStaffContextProvider from "./context/HubStaffContext.jsx";
import LabStaffContextProvider from "./context/LabStaffContext.jsx";
import PharmacyStaffContextProvider from "./context/PharmacyStaffContext.jsx";
import { installApiErrorMessages } from "./utils/apiErrors.js";

installApiErrorMessages();

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <LanguageProvider>
      <AdminContextProvider>
        <HubStaffContextProvider>
          <LabStaffContextProvider>
            <PharmacyStaffContextProvider>
              <DoctorContextProvider>
                <AppContextProvider>
                  <App />
                </AppContextProvider>
              </DoctorContextProvider>
            </PharmacyStaffContextProvider>
          </LabStaffContextProvider>
        </HubStaffContextProvider>
      </AdminContextProvider>
    </LanguageProvider>
  </BrowserRouter>
);
