/* eslint react/prop-types: off, react-refresh/only-export-components: off */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { serverMessages } from "./serverMessages.js";

const readStored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStored = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows can block storage; the choice then lasts for this visit.
  }
};

// Builds the language context for one web app. `translations` maps English UI
// text to Urdu (English text is the key for UI strings). Server messages are
// translated by their stable `messageCode` first, then by their text.
export const createI18n = ({ translations, storageKey }) => {
  const LanguageContext = createContext(null);

  const translateText = (language, text) =>
    language === "ur" && typeof text === "string" ? translations[text] || text : text;

  // `source` is a response body / error ({ messageCode, message }) or a string.
  const translateMessage = (language, source) => {
    if (source && typeof source === "object") {
      const { messageCode, message } = source;
      if (language === "ur" && typeof messageCode === "string" && Object.hasOwn(serverMessages, messageCode)) {
        return serverMessages[messageCode];
      }
      return translateText(language, message);
    }
    return translateText(language, source);
  };

  const LanguageProvider = ({ children }) => {
    const [language, setLanguage] = useState(() =>
      readStored(storageKey) === "ur" ? "ur" : "en"
    );

    useEffect(() => {
      document.documentElement.lang = language;
      document.documentElement.dir = language === "ur" ? "rtl" : "ltr";
      writeStored(storageKey, language);
    }, [language]);

    const value = useMemo(
      () => ({
        language,
        setLanguage,
        t: (text) => translateText(language, text),
        tm: (source) => translateMessage(language, source),
      }),
      [language]
    );
    return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
  };

  const useLanguage = () => {
    const context = useContext(LanguageContext);
    if (!context) throw new Error("useLanguage must be used within LanguageProvider");
    return context;
  };

  const LanguageSwitcher = ({ className = "" }) => {
    const { language, setLanguage } = useLanguage();
    return (
      <button
        aria-label={language === "en" ? "اردو میں تبدیل کریں" : "Switch to English"}
        className={`rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:border-primary hover:text-primary ${className}`}
        onClick={() => setLanguage(language === "en" ? "ur" : "en")}
        type="button"
      >
        {language === "en" ? "اردو" : "English"}
      </button>
    );
  };

  return { LanguageProvider, useLanguage, LanguageSwitcher, translateMessage };
};
