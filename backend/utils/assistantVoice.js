// AI assistant: spoken questions (Phase A4).
//
// The browser records a short clip; the server checks it and asks a speech
// service to turn it into text. The text goes back into the message box so
// the person can read and change it before sending. The clip is never
// stored and nothing is sent to the chat until the person presses Send.
//
// Provider: Groq's Whisper speech-to-text (OpenAI-compatible endpoint), using
// the same GROQ_API_KEY as the chat. Without the key voice input stays off.
//
// Settings (backend/.env, optional):
//   ASSISTANT_VOICE_INPUT        "groq" (default) or "none"
//   ASSISTANT_TRANSCRIBE_MODEL   default "whisper-large-v3-turbo"
//   GROQ_BASE_URL                shared with the chat provider

import { AssistantError } from "./assistantProviders.js";

export const maxVoiceQuestionSeconds = 60;
const transcribeTimeoutMs = 30000;
const defaultTranscribeModel = "whisper-large-v3-turbo";

const trimSlash = (value) => String(value).replace(/\/+$/, "");

export const voiceInputEnabled = (env = process.env) =>
  String(env.ASSISTANT_VOICE_INPUT ?? "groq").trim().toLowerCase() === "groq" && Boolean(env.GROQ_API_KEY);

// Duration reported by the recorder, in whole seconds (1 to 60), or null.
export const voiceQuestionDuration = (value) => {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > maxVoiceQuestionSeconds) return null;
  return seconds;
};

// Whisper's language codes for the app's languages; anything else lets the
// service detect the language itself.
export const transcribeLanguage = (value) => (["en", "ur"].includes(value) ? value : null);

const extensions = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a" };

export const transcribeAudio = async ({
  buffer,
  type,
  language = null,
  env = process.env,
  fetchImpl = globalThis.fetch,
}) => {
  if (!voiceInputEnabled(env)) throw new AssistantError("Voice input is not available yet", 503);
  const form = new FormData();
  form.append("file", new Blob([buffer], { type }), `question.${extensions[type] || "webm"}`);
  form.append("model", String(env.ASSISTANT_TRANSCRIBE_MODEL || defaultTranscribeModel).trim());
  form.append("response_format", "json");
  form.append("temperature", "0");
  if (language) form.append("language", language);

  let response;
  try {
    response = await fetchImpl(`${trimSlash(env.GROQ_BASE_URL || "https://api.groq.com/openai/v1")}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(transcribeTimeoutMs),
    });
  } catch (error) {
    console.error("Assistant transcription failed:", error?.name || "error");
    throw new AssistantError("Voice input could not turn this into text. Please type your question.", 502);
  }
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    console.error("Assistant transcription failed: status", response.status);
    throw new AssistantError("Voice input could not turn this into text. Please type your question.", 502);
  }
  const data = await response.json().catch(() => null);
  const text = typeof data?.text === "string" ? data.text.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new AssistantError("Nothing was heard. Please try again.", 422);
  return text;
};
