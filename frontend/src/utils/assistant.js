// AI assistant helpers (Phase A1): streaming chat over server-sent events,
// starter questions and small storage helpers. Phase A4 adds voice
// questions, reading answers aloud and saving a chat as PDF.

export const consentStorageKey = "srths-assistant-consent-v3";
export const themeStorageKey = "srths-assistant-theme";
export const maxVoiceQuestionSeconds = 60;
export const guestStorageKey = "srths-assistant-guest-chat";
export const maxMessageLength = 2000;
const maxGuestHistory = 10;
const maxGuestHistoryLength = 2000;

export const assistantSuggestions = {
  general: [
    "Help me write a short CV for a first job",
    "Make a weekly study timetable for exams",
    "Explain the difference between a virus and bacteria",
    "Translate 'How are you feeling today?' into Urdu",
  ],
  medical: [
    "What are the warning signs of dengue fever?",
    "How can I keep my blood pressure healthy?",
    "What should I ask my doctor about diabetes?",
    "Bachon ko bukhar ho to kab doctor ko dikhana chahiye?",
  ],
  // Phase A6.
  wellness: [
    "I feel stressed about my exams",
    "I can't sleep well at night",
    "I have been feeling lonely lately",
    "Mujhe bohat ghabrahat hoti hai, kya karun?",
  ],
};

// Phase A6: what a patient may let one chat see from their account.
export const shareItemLabels = {
  profile: "My health profile",
  appointments: "My upcoming visits",
};

// Browser storage can be unavailable (private windows, blocked storage).
export const readStorage = (storage, key) => {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

export const writeStorage = (storage, key, value) => {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Not saving is acceptable: the chat still works.
  }
};

let keyCounter = 0;
export const newMessageKey = () => `local-${Date.now()}-${(keyCounter += 1)}`;

// Recent turns a guest sends with each message (guests have no saved chat).
export const guestHistory = (messages) =>
  messages
    .filter((message) => message.content && ["complete", "stopped"].includes(message.status))
    .slice(-maxGuestHistory)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(-maxGuestHistoryLength),
    }));

const sessionEndedCodes = new Set(["AUTH_INVALID", "SESSION_EXPIRED", "ACCOUNT_DISABLED"]);

// Same rule as utils/apiErrors.js for axios: a refused stored token ends
// the session.
const handleSessionEnd = (data, token) => {
  if (token && sessionEndedCodes.has(data?.code) && token === readStorage(localStorage, "token")) {
    writeStorage(localStorage, "token", null);
    if (window.location.pathname !== "/login") window.location.assign("/login");
  }
};

const parseBlock = (block) => {
  let event = "message";
  const data = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  if (!data.length) return null;
  try {
    return { event, data: JSON.parse(data.join("\n")) };
  } catch {
    return null;
  }
};

// Sends one message and calls onEvent(event, data) for every server event.
// Resolves { ok: true } when the stream ends, or { ok: false, data } when the
// server answered with a JSON error before streaming. Rejects with an
// AbortError when `signal` is aborted.
export const streamAssistantChat = async ({ backendUrl, token, body, signal, onEvent }) => {
  const response = await fetch(`${backendUrl}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { token } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("text/event-stream") || !response.body) {
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    handleSessionEnd(data, token);
    return { ok: false, data: data?.message ? data : { message: "An unexpected server error occurred" } };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "");
    let index;
    while ((index = buffer.indexOf("\n\n")) >= 0) {
      const parsed = parseBlock(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
      if (parsed) onEvent(parsed.event, parsed.data);
    }
  }
  const last = parseBlock(buffer);
  if (last) onEvent(last.event, last.data);
  return { ok: true };
};

// Phase A4: Urdu script is read with an Urdu voice, everything else
// (English and Roman Urdu) with an English one.
export const speechLanguage = (text) => (/[؀-ۿ]/.test(text) ? "ur" : "en");

// Plain sentences from a Markdown answer, for reading aloud.
export const speakableText = (markdown) =>
  String(markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[S\d\]/g, "")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/[|*_#>~]+/g, " ")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const trustedSourceHosts = ["medlineplus.gov", "dailymed.nlm.nih.gov"];
const isTrustedSource = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && trustedSourceHosts.includes(url.hostname);
  } catch {
    return false;
  }
};

// A self-contained printable page of the chat (no scripts, every value
// escaped). The browser's print dialog saves it as a PDF on the device; it is
// never uploaded.
export const chatPrintHtml = ({ title, subtitle, notice, labels, messages, dir = "ltr", lang = "en" }) => {
  const items = messages
    .filter((message) => message.content)
    .map((message) => {
      const sources = (message.sources || []).filter((source) => isTrustedSource(source.url));
      const sourceList = sources.length
        ? `<ol class="sources">${sources
            .map((source) => `<li>[${escapeHtml(source.id)}] ${escapeHtml(source.title)} — ${escapeHtml(source.url)}</li>`)
            .join("")}</ol>`
        : "";
      return `<section class="${message.role === "user" ? "user" : "assistant"}"><h2>${escapeHtml(
        message.role === "user" ? labels.you : labels.assistant
      )}</h2><p dir="auto">${escapeHtml(message.content)}</p>${sourceList}</section>`;
    })
    .join("");
  return `<!doctype html><html lang="${escapeHtml(lang)}" dir="${dir === "rtl" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${escapeHtml(
    title
  )}</title><style>
body{font-family:"Segoe UI",Arial,"Noto Naskh Arabic",sans-serif;color:#173B4D;margin:24px;font-size:12pt;line-height:1.5}
header{border-bottom:2px solid #087E8B;margin-bottom:16px;padding-bottom:8px}
h1{font-size:16pt;margin:0}.meta{color:#64748b;font-size:10pt;margin:4px 0 0}
section{margin:0 0 14px;page-break-inside:avoid}h2{font-size:10pt;margin:0 0 2px;color:#087E8B;text-transform:uppercase;letter-spacing:.05em}
section.user h2{color:#475569}p{white-space:pre-wrap;margin:0}
.sources{font-size:9pt;color:#475569;margin:6px 0 0;padding-inline-start:18px;word-break:break-all}
footer{border-top:1px solid #cbd5e1;margin-top:20px;padding-top:8px;font-size:9pt;color:#64748b}
</style></head><body><header><h1>${escapeHtml(title)}</h1><p class="meta">${escapeHtml(subtitle)}</p></header>${items}<footer>${escapeHtml(
    notice
  )}</footer></body></html>`;
};

// Opens the print dialog for the page above inside a hidden frame.
export const printChat = (html) => {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  frame.srcdoc = html;
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } finally {
      setTimeout(() => frame.remove(), 60000);
    }
  };
  document.body.appendChild(frame);
};

// Phase A5: uploads one document after consent; resolves the document view,
// rejects with the server's response data so tm() can translate it.
export const maxDocumentBytes = 10 * 1024 * 1024;
export const documentAccept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

export const uploadAssistantDocument = async ({ backendUrl, token, file, kind, privateMode }) => {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("kind", kind);
  form.append("consent", "true");
  form.append("private", privateMode ? "true" : "false");
  const response = await fetch(`${backendUrl}/api/assistant/documents`, { method: "POST", headers: { token }, body: form });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data?.success) {
    handleSessionEnd(data, token);
    throw data?.message ? data : { message: "The document could not be read right now. Please try again in a few minutes." };
  }
  return data.document;
};

// Sends a recorded question; resolves the text, rejects with the server's
// response data ({ message, messageCode }) so tm() can translate it.
export const transcribeVoice = async ({ backendUrl, token, blob, seconds, language }) => {
  const form = new FormData();
  const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", blob, `question.${extension}`);
  form.append("durationSeconds", String(seconds));
  form.append("language", language);
  const response = await fetch(`${backendUrl}/api/assistant/transcribe`, {
    method: "POST",
    headers: token ? { token } : {},
    body: form,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data?.success) {
    handleSessionEnd(data, token);
    throw data?.message ? data : { message: "Voice input could not turn this into text. Please type your question." };
  }
  return data.text;
};
