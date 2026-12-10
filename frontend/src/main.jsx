import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import AppContextProvider from "./context/AppContext.jsx";
import { LanguageProvider } from "./i18n.jsx";
import { installApiErrorMessages } from "./utils/apiErrors.js";

installApiErrorMessages();

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <LanguageProvider>
      <AppContextProvider>
        <App />
      </AppContextProvider>
    </LanguageProvider>
  </BrowserRouter>
);
