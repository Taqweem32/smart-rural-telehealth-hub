// AI assistant: provider chain (Phase A1).
//
// Free-tier cloud models (Google Gemini, Groq) and a self-hosted Ollama model
// behind one interface. A provider is used only when its settings are in the
// backend environment; with none configured the assistant is switched off and
// says so. Nothing here invents an answer.
//
// Settings (backend/.env, all optional):
//   ASSISTANT_PROVIDERS  order to try (default "groq,gemini,ollama")
//   GEMINI_API_KEY, GEMINI_MODEL, GEMINI_BASE_URL
//   GROQ_API_KEY, GROQ_MODEL, GROQ_BASE_URL
//   OLLAMA_URL (e.g. http://localhost:11434), OLLAMA_MODEL
// A *_MODEL setting may list several models ("a,b"); the next one is tried
// when one is busy, e.g. a free model under high demand.
//
// Settings are read on every request, so a key added to the environment and
// a restart are all that is needed. Keys never leave the server.

// 2048: reasoning models (gpt-oss) count their hidden reasoning in this
// limit, and a full report explanation was cut off at 1024 (A5 live check).
export const assistantMaxOutputTokens = 2048;
const requestTimeoutMs = 90 * 1000;
// A model that has not started answering by then is treated as busy, so the
// patient is not left waiting while the next model could answer.
export const firstTextTimeoutMs = 25 * 1000;
const defaultCooldownMs = 60 * 1000;
const maxCooldownMs = 10 * 60 * 1000;

export class AssistantError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

class ProviderError extends Error {
  constructor(status, retryAfterSeconds) {
    super(`Provider answered HTTP ${status}`);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// Reads a streamed HTTP body line by line.
async function* readLines(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, "");
      buffer = buffer.slice(index + 1);
      yield line;
    }
  }
  buffer += decoder.decode();
  if (buffer) yield buffer;
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const postJson = async (fetchImpl, url, headers, body, signal) => {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    // The body may echo the prompt; only the status is kept.
    await response.body?.cancel?.().catch(() => {});
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new ProviderError(response.status, Number.isFinite(retryAfter) ? retryAfter : undefined);
  }
  if (!response.body) throw new ProviderError(502);
  return response;
};

const trimSlash = (value) => String(value).replace(/\/+$/, "");

// Google Gemini (Generative Language API), server-sent events.
async function* streamGemini({ env, model, system, messages, signal, fetchImpl }) {
  const base = trimSlash(env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com");
  const response = await postJson(
    fetchImpl,
    `${base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    { "x-goog-api-key": env.GEMINI_API_KEY },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
      generationConfig: { maxOutputTokens: assistantMaxOutputTokens, temperature: 0.4 },
    },
    signal
  );
  for await (const line of readLines(response.body)) {
    if (!line.startsWith("data:")) continue;
    const data = parseJson(line.slice(5).trim());
    // Overload errors can arrive inside a 200 stream; never treat them as a
    // finished answer.
    if (data?.error) throw new ProviderError(Number(data.error.code) || 503);
    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      const text = parts.map((part) => (typeof part.text === "string" ? part.text : "")).join("");
      if (text) yield text;
    }
  }
}

// OpenAI-compatible chat streaming (Groq).
async function* streamOpenAiCompatible({ url, apiKey, model, system, messages, signal, fetchImpl }) {
  const response = await postJson(
    fetchImpl,
    url,
    { Authorization: `Bearer ${apiKey}` },
    {
      model,
      stream: true,
      max_tokens: assistantMaxOutputTokens,
      temperature: 0.4,
      messages: [{ role: "system", content: system }, ...messages],
    },
    signal
  );
  for await (const line of readLines(response.body)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") return;
    const data = parseJson(payload);
    if (data?.error) throw new ProviderError(Number(data.error.code) || 503);
    const text = data?.choices?.[0]?.delta?.content;
    if (typeof text === "string" && text) yield text;
  }
}

const streamGroq = ({ env, ...rest }) =>
  streamOpenAiCompatible({
    url: `${trimSlash(env.GROQ_BASE_URL || "https://api.groq.com/openai/v1")}/chat/completions`,
    apiKey: env.GROQ_API_KEY,
    ...rest,
  });

// Ollama on our own machine: newline-delimited JSON.
async function* streamOllama({ env, model, system, messages, signal, fetchImpl }) {
  const response = await postJson(
    fetchImpl,
    `${trimSlash(env.OLLAMA_URL)}/api/chat`,
    {},
    {
      model,
      stream: true,
      messages: [{ role: "system", content: system }, ...messages],
      options: { num_predict: assistantMaxOutputTokens, temperature: 0.4 },
    },
    signal
  );
  for await (const line of readLines(response.body)) {
    const data = parseJson(line.trim());
    if (!data) continue;
    if (data.error) throw new ProviderError(503);
    const text = data.message?.content;
    if (typeof text === "string" && text) yield text;
    if (data.done) return;
  }
}

// Default order is the key order below. Groq comes first: in the live check
// (2026-11-24) it answered in about 2 seconds, while the free Gemini tier
// often failed mid-answer under high demand (which cannot fall back).
const providers = {
  groq: {
    configured: (env) => Boolean(env.GROQ_API_KEY),
    // llama-3.3-70b-versatile is retired; these were checked live.
    defaultModel: "openai/gpt-oss-120b,qwen/qwen3.8-27b",
    modelVariable: "GROQ_MODEL",
    stream: streamGroq,
  },
  gemini: {
    configured: (env) => Boolean(env.GEMINI_API_KEY),
    // "latest" aliases follow Google's current models; older fixed names are
    // retired for new keys. Lite answers when Flash is under high demand.
    defaultModel: "gemini-flash-latest,gemini-flash-lite-latest",
    modelVariable: "GEMINI_MODEL",
    stream: streamGemini,
  },
  ollama: {
    configured: (env) => Boolean(env.OLLAMA_URL),
    defaultModel: "gemma3:4b",
    modelVariable: "OLLAMA_MODEL",
    stream: streamOllama,
  },
};

export const assistantProviderNames = Object.keys(providers);

// Models to try for a provider, in order (comma-separated setting).
export const providerModels = (name, env = process.env) => {
  const listed = String(env[providers[name].modelVariable] || providers[name].defaultModel)
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  const unique = [...new Set(listed)];
  return unique.length ? unique : [providers[name].defaultModel.split(",")[0]];
};

export const providerModel = (name, env = process.env) => providerModels(name, env)[0];

export const providerOrder = (env = process.env) => {
  const listed = String(env.ASSISTANT_PROVIDERS || assistantProviderNames.join(","))
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => providers[name]);
  return [...new Set(listed)];
};

export const configuredProviders = (env = process.env) =>
  providerOrder(env).filter((name) => providers[name].configured(env));

// A provider model that ran out of free quota or failed rests for a while, so
// each message does not wait on it again. Kept in memory per server process,
// keyed "provider:model".
const cooldowns = new Map();

export const resetProviderCooldowns = () => cooldowns.clear();

const coolingDown = (key, now) => (cooldowns.get(key) || 0) > now;

const startCooldown = (key, error, now) => {
  const seconds = error?.retryAfterSeconds;
  const wait =
    error?.status === 429 && seconds > 0
      ? Math.min(seconds * 1000, maxCooldownMs)
      : error?.status === 429
        ? defaultCooldownMs
        : defaultCooldownMs / 2;
  cooldowns.set(key, now + wait);
};

const attemptsFor = (env) =>
  configuredProviders(env).flatMap((name) =>
    providerModels(name, env).map((model) => ({ name, model, key: `${name}:${model}` }))
  );

export const providerSummary = (env = process.env, now = Date.now()) =>
  configuredProviders(env).map((name) => ({
    name,
    model: providerModel(name, env),
    available: providerModels(name, env).some((model) => !coolingDown(`${name}:${model}`, now)),
  }));

// Streams one answer. Yields { type: "provider", name, model } once, then
// { type: "text", text } chunks. Tries the next provider when one fails
// before sending any text (quota used up, outage, timeout).
export async function* streamAssistantReply({
  system,
  messages,
  signal,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  firstTextMs = firstTextTimeoutMs,
}) {
  const all = attemptsFor(env);
  if (!all.length) throw new AssistantError("The assistant is not available yet");
  const ready = all.filter(({ key }) => !coolingDown(key, now()));
  // When every model is resting, still try them rather than refuse.
  const attempts = ready.length ? ready : all;

  for (const { name, model, key } of attempts) {
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    const firstText = new AbortController();
    const firstTextTimer = setTimeout(() => firstText.abort(), firstTextMs);
    const combined = AbortSignal.any([timeout, firstText.signal, ...(signal ? [signal] : [])]);
    let started = false;
    try {
      for await (const text of providers[name].stream({
        env,
        model,
        system,
        messages,
        signal: combined,
        fetchImpl,
      })) {
        if (!started) {
          started = true;
          clearTimeout(firstTextTimer);
          yield { type: "provider", name, model };
        }
        yield { type: "text", text };
      }
      if (!started) yield { type: "provider", name, model };
      return;
    } catch (error) {
      if (signal?.aborted) throw error;
      startCooldown(key, error, now());
      const reason = firstText.signal.aborted && !started ? "no answer in time" : error?.status || error?.name || "error";
      console.error(`Assistant provider ${name} (${model}) failed:`, reason);
      if (started) throw new AssistantError("The assistant stopped unexpectedly. Please try again.");
    } finally {
      clearTimeout(firstTextTimer);
    }
  }
  throw new AssistantError("The assistant is busy right now. Please try again in a few minutes.");
}
