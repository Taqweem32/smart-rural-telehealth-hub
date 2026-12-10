import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { History, MessageSquarePlus, Search, Trash2, X } from "lucide-react";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import AssistantChat from "../components/assistant/AssistantChat.jsx";
import { useAssistantTheme } from "../components/assistant/assistantTheme.js";

// Full-page AI assistant with the patient's saved conversations.
const Assistant = () => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [params, setParams] = useSearchParams();
  const conversationId = params.get("c") || null;
  // Phase A6: "Prepare for this visit" on My appointments.
  const prepareVisit = params.get("prepare") === "visit";
  const [conversations, setConversations] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const theme = useAssistantTheme();

  // Search runs on the server over the patient's own chats, after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(search.trim().slice(0, 100)), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const selectConversation = useCallback(
    (id) => {
      const next = new URLSearchParams(params);
      if (id) next.set("c", id);
      else next.delete("c");
      setParams(next, { replace: true });
      setHistoryOpen(false);
    },
    [params, setParams]
  );

  const clearPrepare = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("prepare");
    setParams(next, { replace: true });
  }, [params, setParams]);

  const loadConversations = useCallback(async () => {
    if (!token) return;
    try {
      const { data } = await axios.get(`${backendUrl}/api/assistant/conversations`, {
        headers: { token },
        params: searchTerm ? { q: searchTerm } : {},
      });
      setConversations(data.conversations || []);
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  }, [backendUrl, searchTerm, tm, token]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const remove = async (id) => {
    if (!window.confirm(t("Delete this conversation? This cannot be undone."))) return;
    try {
      const { data } = await axios.post(`${backendUrl}/api/assistant/conversations/delete`, { conversationId: id }, { headers: { token } });
      toast.success(tm(data));
      if (id === conversationId) selectConversation(null);
      loadConversations();
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const removeAll = async () => {
    if (!window.confirm(t("Delete all your assistant conversations? This cannot be undone."))) return;
    try {
      const { data } = await axios.post(`${backendUrl}/api/assistant/conversations/delete-all`, {}, { headers: { token } });
      toast.success(tm(data));
      selectConversation(null);
      setConversations([]);
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const formatDate = (value) =>
    new Date(value).toLocaleDateString(language === "ur" ? "ur-PK" : "en-PK", { day: "numeric", month: "short" });

  const sidebar = (
    <div className="flex h-full flex-col">
      <button className="hms-button-primary w-full" onClick={() => selectConversation(null)} type="button">
        <MessageSquarePlus aria-hidden="true" className="h-4 w-4" />
        {t("New chat")}
      </button>
      {token ? (
        <>
          <label className="relative mt-4 block">
            <span className="sr-only">{t("Search chats")}</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pe-2 ps-8 text-sm text-ink outline-none placeholder:text-slate-400 focus:border-primary"
              dir="auto"
              maxLength={100}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search chats")}
              type="search"
              value={search}
            />
          </label>
          <p className="mt-4 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {t(searchTerm ? "Matching chats" : "Recent chats")}
          </p>
          <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto">
            {conversations.length === 0 && (
              <li className="px-1 text-sm text-slate-400">{t(searchTerm ? "No chats match your search." : "No saved chats yet.")}</li>
            )}
            {conversations.map((item) => (
              <li className="group flex items-center gap-1" key={item._id}>
                <button
                  className={`min-w-0 flex-1 rounded-lg px-2 py-2 text-start text-sm transition ${
                    item._id === conversationId ? "bg-primary-light font-medium text-primary-dark" : "text-slate-600 hover:bg-slate-100"
                  }`}
                  onClick={() => selectConversation(item._id)}
                  type="button"
                >
                  <span className="block truncate" dir="auto">{item.title}</span>
                  <span className="text-xs text-slate-400">
                    {t({ medical: "Medical", wellness: "Wellness" }[item.mode] || "General")} · {formatDate(item.lastMessageAt)}
                  </span>
                </button>
                <button
                  aria-label={t("Delete conversation")}
                  className="rounded-md p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600 group-hover:text-slate-400"
                  onClick={() => remove(item._id)}
                  title={t("Delete conversation")}
                  type="button"
                >
                  <Trash2 aria-hidden="true" className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          {conversations.length > 0 && !searchTerm && (
            <button className="mt-3 text-start text-xs text-slate-400 hover:text-rose-600" onClick={removeAll} type="button">
              {t("Delete all chats")}
            </button>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-400">{t("Chats are deleted automatically 30 days after the last message.")}</p>
        </>
      ) : (
        <p className="mt-5 text-sm leading-6 text-slate-500">
          {t("You are chatting as a guest with a small daily limit. Your chat is kept only in this browser tab.")}{" "}
          <Link className="font-medium text-primary hover:underline" to="/login">
            {t("Sign in to save your chats.")}
          </Link>
        </p>
      )}
    </div>
  );

  return (
    <main className="pb-10 pt-2">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="hms-eyebrow">{t("AI assistant")}</p>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">{t("Ask the SRTHS assistant")}</h1>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm lg:hidden"
          onClick={() => setHistoryOpen(true)}
          type="button"
        >
          <History aria-hidden="true" className="h-4 w-4" />
          {t("Chats")}
        </button>
      </div>
      <div className="assistant-theme flex h-[calc(100vh-11rem)] min-h-[520px] gap-4" data-assistant-theme={theme.resolved}>
        <aside className="hidden w-72 shrink-0 rounded-2xl border border-slate-200/80 bg-white p-3 lg:block">{sidebar}</aside>
        <section className="hms-surface min-w-0 flex-1 overflow-hidden">
          <AssistantChat
            conversationId={conversationId}
            onConversationChange={selectConversation}
            onConversationsChanged={loadConversations}
            onPrepared={clearPrepare}
            prepareVisit={prepareVisit}
          />
        </section>
      </div>
      {historyOpen && (
        <div
          className="assistant-theme fixed inset-0 z-50 flex lg:hidden"
          data-assistant-theme={theme.resolved}
          role="dialog"
          aria-modal="true"
          aria-label={t("Chats")}
        >
          <button aria-label={t("Close")} className="absolute inset-0 bg-black/30" onClick={() => setHistoryOpen(false)} type="button" />
          <div className="relative h-full w-80 max-w-[85vw] bg-white p-3 shadow-xl">
            <button
              aria-label={t("Close")}
              className="absolute end-2 top-2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              onClick={() => setHistoryOpen(false)}
              type="button"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
            <div className="h-full pt-8">{sidebar}</div>
          </div>
        </div>
      )}
    </main>
  );
};

export default Assistant;
