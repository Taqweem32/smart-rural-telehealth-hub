import { useCallback, useContext, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import axios from "axios";
import { toast } from "react-toastify";
import {
  Bot,
  Check,
  Copy,
  FileDown,
  FileText,
  HeartPulse,
  Leaf,
  Lock,
  Monitor,
  Moon,
  Paperclip,
  Pencil,
  RefreshCw,
  SendHorizontal,
  Sparkles,
  Square,
  Sun,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AppContext } from "../../context/AppContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import AssistantMarkdown from "./AssistantMarkdown.jsx";
import EmergencyCard from "./EmergencyCard.jsx";
import AssistantCards from "./AssistantCards.jsx";
import AssistantSources from "./AssistantSources.jsx";
import AssistantVoiceInput from "./AssistantVoiceInput.jsx";
import AssistantDocumentDialog from "./AssistantDocumentDialog.jsx";
import AssistantShareDialog from "./AssistantShareDialog.jsx";
import { assistantThemes, setAssistantTheme, useAssistantTheme } from "./assistantTheme.js";
import {
  assistantSuggestions,
  chatPrintHtml,
  consentStorageKey,
  documentAccept,
  maxDocumentBytes,
  printChat,
  shareItemLabels,
  speakableText,
  speechLanguage,
  guestHistory,
  guestStorageKey,
  maxMessageLength,
  newMessageKey,
  readStorage,
  streamAssistantChat,
  writeStorage,
} from "../../utils/assistant.js";

// The AI assistant conversation (Phase A1), used by the full page and the
// floating widget. Signed-in patients' chats are saved on the server; a
// guest's chat stays in this browser tab only.
const modes = [
  { value: "general", label: "General", icon: Sparkles },
  { value: "medical", label: "Medical", icon: HeartPulse },
  { value: "wellness", label: "Wellness", icon: Leaf },
];

const modeHints = {
  general: "Ask about anything",
  medical: "Health information, not a diagnosis",
  wellness: "Support for stress and worry, not therapy",
};
const modeIntros = {
  general: "Ask about studies, writing, coding, languages or daily life. Switch to Medical for health questions.",
  medical: "Ask about symptoms, medicines or staying healthy. I give general information and tell you when to see a doctor.",
  wellness:
    "Talk about stress, worry, sleep or low mood. I listen and share simple self-care ideas. I am not a therapist: if it has lasted a while, please see a psychologist.",
};
const modePlaceholders = {
  general: "Ask anything...",
  medical: "Ask a health question...",
  wellness: "Share what is on your mind...",
};

const fromServer = (message, helplines) => ({
  key: message._id,
  id: message._id,
  role: message.role,
  content: message.content,
  status: message.status || "complete",
  feedback: message.feedback || null,
  emergency: message.emergency ? { kind: message.emergency, helplines } : null,
  cards: Array.isArray(message.cards) ? message.cards : [],
  sources: Array.isArray(message.sources) ? message.sources : [],
  documents: Array.isArray(message.documents) ? message.documents : [],
});

const documentKindLabels = { report: "Lab or test report", prescription: "Prescription", other: "Other medical document" };

const themeIcons = { system: Monitor, light: Sun, dark: Moon };
const themeLabels = { system: "Theme: same as this device", light: "Theme: light", dark: "Theme: dark" };

// Reading aloud uses the browser's own voices. Voices on the device are
// preferred because online voices send the text to the browser maker.
const speechChunks = (text) => text.match(/[^.!?۔؟]+[.!?۔؟]*\s*/g)?.map((part) => part.trim()).filter(Boolean) || [];
const pickVoice = (voices, language) => {
  const matching = voices.filter((voice) => voice.lang?.toLowerCase().startsWith(language));
  return matching.find((voice) => voice.localService) || matching[0] || null;
};

const AssistantChat = ({
  compact = false,
  conversationId = null,
  onConversationChange,
  onConversationsChanged,
  prepareVisit = false,
  onPrepared,
}) => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const theme = useAssistantTheme();
  const [speakingKey, setSpeakingKey] = useState(null);
  // Phase A5: documents uploaded for the next message, and the file waiting
  // for the consent dialog.
  const [pendingDocuments, setPendingDocuments] = useState([]);
  const [chosenFile, setChosenFile] = useState(null);
  const [openDocumentText, setOpenDocumentText] = useState(null);
  const fileRef = useRef(null);
  // Phase A6: what this chat may see from the account (as the server last
  // confirmed), a change waiting to go with the next message, and the dialog.
  const [sharing, setSharing] = useState([]);
  const [shareChange, setShareChange] = useState(null);
  const [shareDialog, setShareDialog] = useState(null);
  const [mode, setMode] = useState("general");
  const [messages, setMessages] = useState(() => {
    if (token) return [];
    try {
      return JSON.parse(readStorage(sessionStorage, guestStorageKey) || "[]");
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [consented, setConsented] = useState(() => readStorage(localStorage, consentStorageKey) === "yes");
  const [editing, setEditing] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const activeIdRef = useRef(conversationId);
  const abortRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    axios
      .get(`${backendUrl}/api/assistant/status`)
      .then(({ data }) => setStatus(data))
      .catch(() => setStatus({ enabled: false }));
  }, [backendUrl]);

  const loadConversation = useCallback(
    async (id) => {
      setLoading(true);
      try {
        const { data } = await axios.get(`${backendUrl}/api/assistant/conversations/${id}`, { headers: { token } });
        setMessages(data.messages.map((message) => fromServer(message, data.helplines)));
        setMode(data.conversation.mode || "general");
        setSharing(Array.isArray(data.conversation.sharing) ? data.conversation.sharing : []);
      } catch (error) {
        toast.error(tm(error.response?.data || { message: error.message }));
        setMessages([]);
      } finally {
        setLoading(false);
      }
    },
    [backendUrl, tm, token]
  );

  // The parent chose another conversation (or a new chat).
  useEffect(() => {
    if (conversationId === activeIdRef.current) return;
    abortRef.current?.abort();
    activeIdRef.current = conversationId;
    setEditing(null);
    // Sharing belongs to one chat: the chat being opened loads its own.
    setSharing([]);
    setShareChange(null);
    if (conversationId && token) loadConversation(conversationId);
    else setMessages([]);
  }, [conversationId, loadConversation, token]);

  useEffect(() => {
    if (token && activeIdRef.current && !messages.length) loadConversation(activeIdRef.current);
    // Only on first mount with a chosen conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A guest's chat survives a page refresh in this tab, nowhere else.
  useEffect(() => {
    if (token || streaming) return;
    writeStorage(sessionStorage, guestStorageKey, messages.length ? JSON.stringify(messages.slice(-40)) : null);
  }, [messages, streaming, token]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Stop reading aloud when the chat changes or closes. Documents waiting to
  // be sent belong to the chat that was open.
  useEffect(() => {
    window.speechSynthesis?.cancel();
    setSpeakingKey(null);
    setPendingDocuments([]);
    setOpenDocumentText(null);
  }, [conversationId]);

  // "Prepare for this visit" on My appointments opens a new chat with the
  // sharing choice ready to confirm and a starting question to edit.
  useEffect(() => {
    if (!prepareVisit || !token) return;
    setMode("medical");
    setInput(t("Help me prepare for my upcoming doctor visit."));
    setShareDialog(["profile", "appointments"]);
    onPrepared?.();
  }, [onPrepared, prepareVisit, t, token]);

  const sharedItems = shareChange ? shareChange.items : sharing;

  // Stops at once on the server for a saved chat; a choice not yet sent is
  // simply dropped.
  const stopSharing = async () => {
    setShareChange(null);
    if (!sharing.length || !activeIdRef.current) return;
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/assistant/conversations/sharing/stop`,
        { conversationId: activeIdRef.current },
        { headers: { token } }
      );
      setSharing([]);
      toast.success(tm(data));
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const chooseFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > maxDocumentBytes) {
      toast.error(tm({ message: "Upload a PDF, JPG or PNG file of up to 10 MB", messageCode: "UPLOAD_A_PDF_JPG_OR_PNG_FILE" }));
      return;
    }
    setChosenFile(file);
  };

  const removePendingDocument = async (doc) => {
    setPendingDocuments((list) => list.filter((item) => item._id !== doc._id));
    try {
      await axios.post(`${backendUrl}/api/assistant/documents/delete`, { documentId: doc._id }, { headers: { token } });
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const readAloud = (message) => {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      toast.error(t("This browser cannot read answers aloud."));
      return;
    }
    synth.cancel();
    if (speakingKey === message.key) {
      setSpeakingKey(null);
      return;
    }
    const text = speakableText(message.content);
    const lang = speechLanguage(text);
    const voice = pickVoice(synth.getVoices(), lang);
    if (lang === "ur" && !voice) {
      toast.error(t("No Urdu voice is installed on this device."));
      return;
    }
    const parts = speechChunks(text);
    if (!parts.length) return;
    setSpeakingKey(message.key);
    parts.forEach((part, index) => {
      const utterance = new SpeechSynthesisUtterance(part);
      utterance.lang = lang === "ur" ? "ur-PK" : "en-US";
      if (voice) utterance.voice = voice;
      if (index === parts.length - 1) {
        utterance.onend = () => setSpeakingKey((key) => (key === message.key ? null : key));
      }
      utterance.onerror = () => setSpeakingKey((key) => (key === message.key ? null : key));
      synth.speak(utterance);
    });
  };

  const saveAsPdf = () => {
    const locale = language === "ur" ? "ur-PK" : "en-PK";
    printChat(
      chatPrintHtml({
        title: t("SRTHS assistant chat"),
        subtitle: new Date().toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
        notice: t("AI answers can be wrong. It is not a doctor and does not diagnose or prescribe. In an emergency call 1122."),
        labels: { you: t("You"), assistant: t("Assistant") },
        messages,
        dir: document.documentElement.dir,
        lang: language,
      })
    );
  };

  const nextTheme = assistantThemes[(assistantThemes.indexOf(theme.choice) + 1) % assistantThemes.length];
  const ThemeIcon = themeIcons[theme.choice];

  const update = (key, changes) =>
    setMessages((list) =>
      list.map((message) =>
        message.key === key ? { ...message, ...(typeof changes === "function" ? changes(message) : changes) } : message
      )
    );

  const send = async (text, replaceKey = null) => {
    const message = text.trim();
    if (!message || streaming || !consented) return;
    let earlier = messages;
    let replaceFromMessageId;
    if (replaceKey) {
      const index = messages.findIndex((item) => item.key === replaceKey);
      if (index < 0) return;
      earlier = messages.slice(0, index);
      replaceFromMessageId = messages[index].id || undefined;
    }
    const userKey = newMessageKey();
    const replyKey = newMessageKey();
    const body = { mode, message };
    const sendingDocuments = token ? pendingDocuments : [];
    if (token) {
      if (sendingDocuments.length) body.documentIds = sendingDocuments.map((doc) => doc._id);
      // The patient ticked the consent box in the sharing dialog.
      if (shareChange) body.share = shareChange.items.length ? { items: shareChange.items, consent: true } : { items: [] };
      if (activeIdRef.current) body.conversationId = activeIdRef.current;
      if (replaceFromMessageId && activeIdRef.current) body.replaceFromMessageId = replaceFromMessageId;
    } else {
      body.history = guestHistory(earlier);
    }

    setMessages([
      ...earlier,
      {
        key: userKey,
        id: null,
        role: "user",
        content: message,
        status: "complete",
        documents: sendingDocuments.map(({ _id, kind, fileName }) => ({ _id, kind, fileName })),
      },
      { key: replyKey, id: null, role: "assistant", content: "", status: "streaming" },
    ]);
    setInput("");
    setPendingDocuments([]);
    setOpenDocumentText(null);
    setEditing(null);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await streamAssistantChat({
        backendUrl,
        token,
        body,
        signal: controller.signal,
        onEvent: (event, data) => {
          if (event === "meta") {
            update(userKey, { id: data.userMessageId, content: data.userMessage, redacted: data.redacted });
            if (token && Array.isArray(data.sharing)) {
              setSharing(data.sharing);
              setShareChange(null);
            }
            if (data.conversationId && data.conversationId !== activeIdRef.current) {
              activeIdRef.current = data.conversationId;
              onConversationChange?.(data.conversationId);
            }
          } else if (event === "emergency") {
            update(userKey, { emergency: data });
          } else if (event === "delta") {
            update(replyKey, (current) => ({ content: current.content + data.text }));
          } else if (event === "sources") {
            update(replyKey, { sources: Array.isArray(data.sources) ? data.sources : [] });
          } else if (event === "cards") {
            update(replyKey, { cards: Array.isArray(data.cards) ? data.cards : [] });
          } else if (event === "done") {
            update(replyKey, { id: data.messageId, status: "complete" });
          } else if (event === "error") {
            update(replyKey, { status: "error", error: data });
          }
        },
      });
      if (!result.ok) {
        update(replyKey, { status: "error", error: result.data });
        // Refused before any answer: the documents were not used, so they
        // go back to the message box (unless they no longer exist).
        if (sendingDocuments.length && result.data?.messageCode !== "DOCUMENT_NOT_FOUND") {
          setPendingDocuments(sendingDocuments);
        }
      }
      update(replyKey, (current) => (current.status === "streaming" ? { status: "stopped" } : {}));
    } catch (error) {
      if (error.name === "AbortError") update(replyKey, { status: "stopped" });
      else update(replyKey, { status: "error", error: { message: "The assistant stopped unexpectedly. Please try again." } });
    } finally {
      abortRef.current = null;
      setStreaming(false);
      onConversationsChanged?.();
    }
  };

  const regenerate = (replyIndex) => {
    for (let index = replyIndex - 1; index >= 0; index -= 1) {
      if (messages[index].role === "user") return send(messages[index].content, messages[index].key);
    }
    return undefined;
  };

  const copy = async (message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedKey(message.key);
      setTimeout(() => setCopiedKey((key) => (key === message.key ? null : key)), 1500);
    } catch {
      toast.error(t("Could not copy the text"));
    }
  };

  const rate = async (message, value) => {
    const feedback = message.feedback === value ? "none" : value;
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/assistant/messages/feedback`,
        { messageId: message.id, feedback },
        { headers: { token } }
      );
      update(message.key, { feedback: data.feedback });
    } catch (error) {
      toast.error(tm(error.response?.data || { message: error.message }));
    }
  };

  const acceptConsent = () => {
    writeStorage(localStorage, consentStorageKey, "yes");
    setConsented(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const lastReplyIndex = messages.map((message) => message.role).lastIndexOf("assistant");
  const suggestions = assistantSuggestions[mode].slice(0, compact ? 2 : 4);

  return (
    <div className="assistant-theme flex h-full min-h-0 flex-col bg-white" data-assistant-theme={theme.resolved}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 sm:px-4">
        <div className="inline-flex rounded-full bg-slate-100 p-1" role="group" aria-label={t("Assistant mode")}>
          {modes.map(({ value, label, icon: Icon }) => (
            <button
              aria-pressed={mode === value}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition ${
                mode === value ? "bg-white text-primary-dark shadow-sm" : "text-slate-500 hover:text-ink"
              }`}
              disabled={streaming}
              key={value}
              onClick={() => setMode(value)}
              type="button"
            >
              <Icon aria-hidden="true" className="h-4 w-4" />
              {t(label)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {!compact && (
            <p className="me-1 hidden text-xs text-slate-400 sm:block">
              {t(modeHints[mode] || modeHints.general)}
            </p>
          )}
          {messages.some((message) => message.content) && (
            <button
              aria-label={t("Save as PDF")}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink disabled:opacity-40"
              disabled={streaming}
              onClick={saveAsPdf}
              title={t("Save as PDF")}
              type="button"
            >
              <FileDown aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
          <button
            aria-label={t(themeLabels[theme.choice])}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink"
            onClick={() => setAssistantTheme(nextTheme)}
            title={t(themeLabels[theme.choice])}
            type="button"
          >
            <ThemeIcon aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      {status && status.enabled === false && (
        <p className="mx-3 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:mx-4">
          {t("The AI assistant is not switched on for this website yet. Emergency guidance still works.")}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4" aria-live="polite">
        {loading ? (
          <p className="py-10 text-center text-sm text-slate-400">{t("Loading...")}</p>
        ) : messages.length === 0 ? (
          <div className="mx-auto max-w-xl py-6 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-light text-primary-dark">
              <Bot aria-hidden="true" className="h-6 w-6" />
            </span>
            <h2 className="mt-3 text-lg font-semibold text-ink">{t("How can I help you today?")}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t(modeIntros[mode] || modeIntros.general)}
            </p>
            <div className={`mt-5 grid gap-2 text-start ${compact ? "" : "sm:grid-cols-2"}`}>
              {suggestions.map((suggestion) => (
                <button
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-600 transition hover:border-primary hover:text-primary-dark disabled:opacity-50"
                  dir="auto"
                  disabled={!consented || streaming}
                  key={suggestion}
                  onClick={() => send(t(suggestion))}
                  type="button"
                >
                  {t(suggestion)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div className="flex flex-col items-end" key={message.key}>
                  {editing?.key === message.key ? (
                    <div className="w-full max-w-[85%]">
                      <textarea
                        className="hms-control w-full resize-none"
                        dir="auto"
                        maxLength={maxMessageLength}
                        onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                        rows={3}
                        value={editing.text}
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button className="rounded-lg px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100" onClick={() => setEditing(null)} type="button">
                          {t("Cancel")}
                        </button>
                        <button
                          className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                          disabled={!editing.text.trim() || streaming}
                          onClick={() => send(editing.text, message.key)}
                          type="button"
                        >
                          {t("Send")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {message.documents?.length > 0 && (
                        <ul className="mb-1 flex max-w-[85%] flex-wrap justify-end gap-1">
                          {message.documents.map((doc) => (
                            <li
                              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                              key={doc._id}
                            >
                              <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary" />
                              <span className="truncate" dir="auto">{doc.fileName}</span>
                              <span className="text-slate-400">· {t(documentKindLabels[doc.kind] || documentKindLabels.other)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-ee-md bg-primary px-4 py-2.5 text-sm text-white" dir="auto">
                        {message.content}
                      </div>
                      {message.redacted && (
                        <p className="mt-1 text-xs text-slate-400">{t("Identity numbers were removed before sending.")}</p>
                      )}
                      {!streaming && (
                        <button
                          aria-label={t("Edit message")}
                          className="mt-1 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-ink"
                          onClick={() => setEditing({ key: message.key, text: message.content })}
                          title={t("Edit message")}
                          type="button"
                        >
                          <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                  {message.emergency && <div className="w-full"><EmergencyCard emergency={message.emergency} /></div>}
                </div>
              ) : (
                <div className="flex gap-3" key={message.key}>
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary-dark">
                    <Bot aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {message.content ? (
                      <AssistantMarkdown text={message.content} />
                    ) : message.status === "streaming" ? (
                      <p className="flex items-center gap-1 py-2" aria-label={t("Writing an answer")}>
                        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:150ms]" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:300ms]" />
                      </p>
                    ) : null}
                    {message.status === "error" && (
                      <p className="mt-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                        {tm(message.error || { message: "The assistant stopped unexpectedly. Please try again." })}
                      </p>
                    )}
                    {message.status === "stopped" && <p className="mt-1 text-xs text-slate-400">{t("Stopped")}</p>}
                    {message.sources?.length > 0 && message.status !== "streaming" && (
                      <AssistantSources sources={message.sources} />
                    )}
                    {message.cards?.length > 0 && <AssistantCards cards={message.cards} />}
                    {message.status !== "streaming" && (
                      <div className="mt-1 flex items-center gap-1 text-slate-400">
                        {message.content && (
                          <button
                            aria-label={t("Copy")}
                            className="rounded-md p-1.5 hover:bg-slate-100 hover:text-ink"
                            onClick={() => copy(message)}
                            title={t("Copy")}
                            type="button"
                          >
                            {copiedKey === message.key ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                          </button>
                        )}
                        {message.content && (
                          <button
                            aria-label={t(speakingKey === message.key ? "Stop reading" : "Read aloud")}
                            aria-pressed={speakingKey === message.key}
                            className={`rounded-md p-1.5 hover:bg-slate-100 ${speakingKey === message.key ? "text-primary" : "hover:text-ink"}`}
                            onClick={() => readAloud(message)}
                            title={t(speakingKey === message.key ? "Stop reading" : "Read aloud")}
                            type="button"
                          >
                            {speakingKey === message.key ? (
                              <VolumeX aria-hidden="true" className="h-4 w-4" />
                            ) : (
                              <Volume2 aria-hidden="true" className="h-4 w-4" />
                            )}
                          </button>
                        )}
                        {index === lastReplyIndex && !streaming && (
                          <button
                            aria-label={t("Regenerate answer")}
                            className="rounded-md p-1.5 hover:bg-slate-100 hover:text-ink"
                            onClick={() => regenerate(index)}
                            title={t("Regenerate answer")}
                            type="button"
                          >
                            <RefreshCw aria-hidden="true" className="h-4 w-4" />
                          </button>
                        )}
                        {token && message.id && message.content && (
                          <>
                            <button
                              aria-label={t("Helpful")}
                              aria-pressed={message.feedback === "up"}
                              className={`rounded-md p-1.5 hover:bg-slate-100 ${message.feedback === "up" ? "text-primary" : "hover:text-ink"}`}
                              onClick={() => rate(message, "up")}
                              title={t("Helpful")}
                              type="button"
                            >
                              <ThumbsUp aria-hidden="true" className="h-4 w-4" />
                            </button>
                            <button
                              aria-label={t("Not helpful")}
                              aria-pressed={message.feedback === "down"}
                              className={`rounded-md p-1.5 hover:bg-slate-100 ${message.feedback === "down" ? "text-rose-600" : "hover:text-ink"}`}
                              onClick={() => rate(message, "down")}
                              title={t("Not helpful")}
                              type="button"
                            >
                              <ThumbsDown aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 px-3 pb-3 pt-2 sm:px-4">
        {!consented ? (
          <div className="rounded-2xl border border-primary/20 bg-primary-light/60 p-3 text-sm text-ink">
            <p className="leading-6">
              {t(
                "Your messages are sent to an AI service outside this website to write the answers. In Medical mode, a few health words from your question are also searched in public medical libraries (MedlinePlus and the U.S. FDA). If you ask by voice, the recording is sent to the AI service to turn it into text and is not kept. Do not share your name, CNIC, phone number or other personal details. Answers are general information, not a diagnosis or prescription."
              )}
            </p>
            <button className="hms-button-primary mt-3 px-4 py-2" onClick={acceptConsent} type="button">
              {t("I understand")}
            </button>
          </div>
        ) : (
          <>
          {token && sharedItems.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-primary/20 bg-primary-light/50 px-3 py-2 text-xs text-ink">
              <UserRound aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                {t("This chat can see:")} {sharedItems.map((item) => t(shareItemLabels[item])).join(", ")}
                {shareChange && ` (${t("from your next message")})`}
              </span>
              <button
                className="rounded-md px-2 py-1 font-medium text-primary hover:bg-white/60"
                disabled={streaming}
                onClick={() => setShareDialog(sharedItems)}
                type="button"
              >
                {t("Change")}
              </button>
              <button
                className="rounded-md px-2 py-1 font-medium text-rose-700 hover:bg-white/60"
                disabled={streaming}
                onClick={stopSharing}
                type="button"
              >
                {t("Stop sharing")}
              </button>
            </div>
          )}
          {pendingDocuments.length > 0 && (
            <ul className="mb-2 space-y-1.5" aria-label={t("Documents for your next message")}>
              {pendingDocuments.map((doc) => (
                <li className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600" key={doc._id}>
                  <div className="flex items-center gap-2">
                    <FileText aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink" dir="auto">{doc.fileName}</span>
                      <span>
                        {t(documentKindLabels[doc.kind] || documentKindLabels.other)}
                        {doc.private && (
                          <>
                            {" · "}
                            <Lock aria-hidden="true" className="inline h-3 w-3" /> {t("Private")}
                          </>
                        )}
                        {doc.removedDetails && ` · ${t("Personal details removed")}`}
                      </span>
                    </span>
                    <button
                      aria-expanded={openDocumentText === doc._id}
                      className="shrink-0 rounded-md px-2 py-1 font-medium text-primary hover:bg-slate-100"
                      onClick={() => setOpenDocumentText((id) => (id === doc._id ? null : doc._id))}
                      type="button"
                    >
                      {t(openDocumentText === doc._id ? "Hide" : "What the assistant read")}
                    </button>
                    <button
                      aria-label={t("Remove document")}
                      className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                      onClick={() => removePendingDocument(doc)}
                      title={t("Remove document")}
                      type="button"
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                  {openDocumentText === doc._id && (
                    <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-2 font-sans text-xs leading-5 text-slate-600" dir="auto">
                      {doc.text}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15"
            onSubmit={(event) => {
              event.preventDefault();
              send(input);
            }}
          >
            {token && status?.documents?.enabled && !streaming && (
              <>
                <input accept={documentAccept} className="hidden" onChange={chooseFile} ref={fileRef} type="file" />
                <button
                  aria-label={t("Ask about a document")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-primary-dark disabled:opacity-40"
                  disabled={pendingDocuments.length >= (status.documents.maxPerChat || 3)}
                  onClick={() => fileRef.current?.click()}
                  title={t("Ask about a document")}
                  type="button"
                >
                  <Paperclip aria-hidden="true" className="h-5 w-5" />
                </button>
              </>
            )}
            {token && !streaming && (
              <button
                aria-label={t("Use my health details in this chat")}
                aria-pressed={sharedItems.length > 0}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-slate-100 ${
                  sharedItems.length ? "text-primary" : "text-slate-500 hover:text-primary-dark"
                }`}
                onClick={() => setShareDialog(sharedItems.length ? sharedItems : ["profile"])}
                title={t("Use my health details in this chat")}
                type="button"
              >
                <UserRound aria-hidden="true" className="h-5 w-5" />
              </button>
            )}
            <textarea
              aria-label={t("Message the assistant")}
              className="max-h-40 min-h-[2.5rem] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-ink outline-none placeholder:text-slate-400"
              dir="auto"
              maxLength={maxMessageLength}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(input);
                }
              }}
              placeholder={t(
                pendingDocuments.length
                  ? "Ask about this document, e.g. Explain this report"
                  : modePlaceholders[mode] || modePlaceholders.general
              )}
              ref={inputRef}
              rows={Math.min(5, Math.max(1, input.split("\n").length))}
              value={input}
            />
            {status?.voiceInput && !streaming && (
              <AssistantVoiceInput
                disabled={!status?.enabled}
                onText={(text) => {
                  setInput((current) => `${current.trim() ? `${current.trim()} ` : ""}${text}`.slice(0, maxMessageLength));
                  setTimeout(() => inputRef.current?.focus(), 0);
                }}
              />
            )}
            {streaming ? (
              <button
                aria-label={t("Stop answer")}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-white"
                onClick={() => abortRef.current?.abort()}
                title={t("Stop answer")}
                type="button"
              >
                <Square aria-hidden="true" className="h-4 w-4" />
              </button>
            ) : (
              <button
                aria-label={t("Send")}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white disabled:opacity-40"
                disabled={!input.trim()}
                title={t("Send")}
                type="submit"
              >
                <SendHorizontal aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
              </button>
            )}
          </form>
          </>
        )}
        <p className="mt-2 text-center text-[11px] leading-4 text-slate-400">
          {t("AI answers can be wrong. It is not a doctor and does not diagnose or prescribe. In an emergency call 1122.")}
          {!token && ` ${t("Sign in to save your chats.")}`}
        </p>
      </div>
      {chosenFile && status?.documents && (
        <AssistantDocumentDialog
          file={chosenFile}
          onClose={() => setChosenFile(null)}
          onUploaded={(doc) => {
            setChosenFile(null);
            setPendingDocuments((list) => [...list, doc]);
            setMode("medical");
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          options={status.documents}
        />
      )}
      {shareDialog && (
        <AssistantShareDialog
          initialItems={shareDialog}
          onClose={() => setShareDialog(null)}
          onShare={(items) => {
            setShareDialog(null);
            setShareChange({ items });
            if (mode === "general") setMode("medical");
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
        />
      )}
    </div>
  );
};

AssistantChat.propTypes = {
  compact: PropTypes.bool,
  conversationId: PropTypes.string,
  onConversationChange: PropTypes.func,
  onConversationsChanged: PropTypes.func,
  prepareVisit: PropTypes.bool,
  onPrepared: PropTypes.func,
};

export default AssistantChat;
