import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bot, Maximize2, X } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";
import AssistantChat from "./AssistantChat.jsx";
import { useAssistantTheme } from "./assistantTheme.js";

// Floating "Ask AI" button on every page except the assistant page itself
// and online visits (where it would cover the call controls).
const AssistantWidget = () => {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const theme = useAssistantTheme();

  if (location.pathname.startsWith("/assistant") || location.pathname.startsWith("/meeting")) return null;

  return (
    <>
      {open && (
        <section
          aria-label={t("AI assistant")}
          data-assistant-theme={theme.resolved}
          className="assistant-theme fixed bottom-20 end-3 z-40 flex h-[min(620px,calc(100vh-7rem))] w-[min(410px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:end-5"
        >
          <header className="flex items-center justify-between gap-2 bg-gradient-to-r from-primary-dark to-primary px-4 py-3 text-white">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Bot aria-hidden="true" className="h-4 w-4" />
              {t("SRTHS assistant")}
            </p>
            <div className="flex items-center gap-1">
              <button
                aria-label={t("Open full page")}
                className="rounded-md p-1.5 hover:bg-white/15"
                onClick={() => {
                  setOpen(false);
                  navigate(conversationId ? `/assistant?c=${conversationId}` : "/assistant");
                }}
                title={t("Open full page")}
                type="button"
              >
                <Maximize2 aria-hidden="true" className="h-4 w-4" />
              </button>
              <button aria-label={t("Close")} className="rounded-md p-1.5 hover:bg-white/15" onClick={() => setOpen(false)} title={t("Close")} type="button">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </header>
          <div className="min-h-0 flex-1">
            <AssistantChat compact conversationId={conversationId} onConversationChange={setConversationId} />
          </div>
        </section>
      )}
      <button
        aria-expanded={open}
        aria-label={t(open ? "Close AI assistant" : "Ask AI")}
        className="fixed bottom-4 end-3 z-40 inline-flex h-14 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white shadow-lg transition hover:bg-primary-dark sm:end-5"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {open ? <X aria-hidden="true" className="h-5 w-5" /> : <Bot aria-hidden="true" className="h-5 w-5" />}
        <span className="hidden sm:inline">{t(open ? "Close" : "Ask AI")}</span>
      </button>
    </>
  );
};

export default AssistantWidget;
