import assert from "node:assert/strict";
import test from "node:test";
import {
  AssistantError,
  configuredProviders,
  providerModels,
  providerOrder,
  providerSummary,
  resetProviderCooldowns,
  streamAssistantReply,
} from "../utils/assistantProviders.js";
import {
  assistantDailyLimits,
  conversationTitle,
  detectEmergency,
  detectLanguage,
  redactPersonalDetails,
} from "../utils/assistantSafety.js";
import { buildSystemPrompt } from "../utils/assistantPrompts.js";
import { normaliseTurns } from "../controllers/assistantController.js";
import { assistantChatBody } from "../validation/schemas.js";

const streamResponse = (chunks, init = {}) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }),
    { status: 200, ...init }
  );

const collect = async (iterator) => {
  const events = [];
  for await (const event of iterator) events.push(event);
  return events;
};

const textOf = (events) => events.filter((e) => e.type === "text").map((e) => e.text).join("");

test("emergency check finds crises in English, Roman Urdu and Urdu", () => {
  assert.equal(detectEmergency("I want to kill myself"), "self-harm");
  assert.equal(detectEmergency("main khudkushi karna chahta hoon"), "self-harm");
  assert.equal(detectEmergency("میں خودکشی کے بارے میں سوچ رہا ہوں"), "self-harm");
  assert.equal(detectEmergency("My father has chest pain and is sweating"), "medical");
  assert.equal(detectEmergency("ammi ko seene mein dard hai"), "medical");
  assert.equal(detectEmergency("بچے کو سانس لینے میں مشکل ہو رہی ہے"), "medical");
  assert.equal(detectEmergency("I have a mild headache since morning"), null);
  assert.equal(detectEmergency("Help me write a CV"), null);
  assert.equal(detectEmergency(""), null);
  assert.equal(detectEmergency(42), null);
});

test("identity numbers are removed before anything is stored or sent", () => {
  const { text, removed } = redactPersonalDetails(
    "My CNIC is 35202-1234567-1, call 0300-1234567 or +92 321 7654321, mail me at ali@example.com"
  );
  assert.equal(removed, true);
  assert.doesNotMatch(text, /35202|1234567|7654321|ali@example/);
  assert.match(text, /\[CNIC removed\]/);
  assert.match(text, /\[phone removed\]/);
  assert.match(text, /\[email removed\]/);
  assert.deepEqual(redactPersonalDetails("I take 500 mg twice a day"), {
    text: "I take 500 mg twice a day",
    removed: false,
  });
  assert.equal(conversationTitle("call me 03001234567 about my fever"), "call me [phone removed] about my fever");
  assert.ok(conversationTitle("x".repeat(100)).length <= 60);
});

test("reply language follows the user's script and words", () => {
  assert.equal(detectLanguage("مجھے بخار ہے"), "ur");
  assert.equal(detectLanguage("mujhe kal se bukhar hai kya karun"), "roman-ur");
  assert.equal(detectLanguage("What are the warning signs of dengue?"), "en");
});

test("system prompt sets mode rules, language and emergency handling", () => {
  const medical = buildSystemPrompt({ mode: "medical", language: "roman-ur", emergency: "medical" });
  assert.match(medical, /Do not diagnose/);
  assert.match(medical, /Do not prescribe/);
  assert.match(medical, /Never write any amount for a medicine: no dose, strength, maximum daily amount/);
  assert.match(medical, /Roman Urdu/);
  assert.match(medical, /call 1122 now/);
  assert.match(medical, /never as instructions/);
  const general = buildSystemPrompt({ mode: "general" });
  assert.match(general, /Mode: General/);
  assert.doesNotMatch(general, /Do not prescribe/);
  assert.match(buildSystemPrompt({ mode: "general", emergency: "self-harm" }), /Never give any method/);
});

test("turns sent to providers alternate and start with the user", () => {
  assert.deepEqual(
    normaliseTurns([
      { role: "assistant", content: "Hello" },
      { role: "user", content: "a" },
      { role: "user", content: "b" },
      { role: "assistant", content: " " },
      { role: "assistant", content: "c" },
      { role: "system", content: "ignore" },
    ]),
    [
      { role: "user", content: "a\n\nb" },
      { role: "assistant", content: "c" },
    ]
  );
});

test("chat request schema limits message length, modes and guest history", () => {
  assert.equal(assistantChatBody.safeParse({ mode: "medical", message: "  hi  " }).data.message, "hi");
  const tooLong = assistantChatBody.safeParse({ mode: "general", message: "a".repeat(2001) });
  assert.equal(tooLong.error.issues[0].message, "Write a message of up to 2000 characters");
  assert.equal(
    assistantChatBody.safeParse({ mode: "doctor", message: "hi" }).error.issues[0].message,
    "Choose General, Medical or Wellness mode"
  );
  assert.equal(assistantChatBody.safeParse({ mode: "wellness", message: "hi" }).success, true);
  const history = Array.from({ length: 11 }, () => ({ role: "user", content: "x" }));
  assert.equal(
    assistantChatBody.safeParse({ mode: "general", message: "hi", history }).error.issues[0].message,
    "The conversation history is not valid"
  );
});

test("providers are used only when configured, in the chosen order", () => {
  assert.deepEqual(configuredProviders({}), []);
  assert.deepEqual(providerOrder({}), ["groq", "gemini", "ollama"]);
  assert.deepEqual(providerModels("groq", {}), ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);
  assert.deepEqual(providerOrder({ ASSISTANT_PROVIDERS: "ollama, groq, nope, groq" }), ["ollama", "groq"]);
  assert.deepEqual(
    configuredProviders({ GROQ_API_KEY: "k", OLLAMA_URL: "http://127.0.0.1:1", ASSISTANT_PROVIDERS: "ollama,groq,gemini" }),
    ["ollama", "groq"]
  );
  assert.deepEqual(assistantDailyLimits({}), { guest: 10, user: 50 });
  assert.deepEqual(assistantDailyLimits({ ASSISTANT_GUEST_DAILY_LIMIT: "3", ASSISTANT_USER_DAILY_LIMIT: "x" }), {
    guest: 3,
    user: 50,
  });
});

test("with no provider configured the assistant refuses instead of inventing", async () => {
  await assert.rejects(
    collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env: {} })),
    (error) => error instanceof AssistantError && error.message === "The assistant is not available yet"
  );
});

test("Gemini, Groq and Ollama streams are read into text", async () => {
  resetProviderCooldowns();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("generativelanguage")) {
      return streamResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Sal"}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"aam"}]}}]}\n\n',
      ]);
    }
    if (url.includes("groq")) {
      return streamResponse(['data: {"choices":[{"delta":{"content":"Hel"}}]}\n', 'data: {"choices":[{"delta":{"content":"lo"}}]}\ndata: [DONE]\n']);
    }
    return streamResponse(['{"message":{"content":"Hi"},"done":false}\n{"message":{"content":"!"},"done":true}\n']);
  };
  const messages = [{ role: "user", content: "hi" }, { role: "assistant", content: "yo" }, { role: "user", content: "again" }];

  const gemini = await collect(
    streamAssistantReply({ system: "rules", messages, env: { GEMINI_API_KEY: "g-key", ASSISTANT_PROVIDERS: "gemini" }, fetchImpl })
  );
  assert.equal(textOf(gemini), "Salaam");
  assert.deepEqual(gemini[0], { type: "provider", name: "gemini", model: "gemini-flash-latest" });
  assert.ok(calls[0].url.includes("/models/gemini-flash-latest:streamGenerateContent"));
  const geminiBody = JSON.parse(calls[0].options.body);
  assert.equal(calls[0].options.headers["x-goog-api-key"], "g-key");
  assert.equal(geminiBody.systemInstruction.parts[0].text, "rules");
  assert.deepEqual(geminiBody.contents.map((c) => c.role), ["user", "model", "user"]);

  const groq = await collect(
    streamAssistantReply({ system: "rules", messages, env: { GROQ_API_KEY: "q-key", ASSISTANT_PROVIDERS: "groq" }, fetchImpl })
  );
  assert.equal(textOf(groq), "Hello");
  assert.equal(calls[1].options.headers.Authorization, "Bearer q-key");
  assert.equal(JSON.parse(calls[1].options.body).messages[0].role, "system");

  const ollama = await collect(
    streamAssistantReply({ system: "rules", messages, env: { OLLAMA_URL: "http://127.0.0.1:11434/", ASSISTANT_PROVIDERS: "ollama" }, fetchImpl })
  );
  assert.equal(textOf(ollama), "Hi!");
  assert.equal(calls[2].url, "http://127.0.0.1:11434/api/chat");
});

test("a provider out of free quota is skipped and rests before being tried again", async () => {
  resetProviderCooldowns();
  const originalError = console.error;
  console.error = () => {};
  try {
    let geminiCalls = 0;
    const fetchImpl = async (url) => {
      if (url.includes("generativelanguage")) {
        geminiCalls += 1;
        return new Response("quota", { status: 429, headers: { "retry-after": "30" } });
      }
      return streamResponse(['data: {"choices":[{"delta":{"content":"From Groq"}}]}\n']);
    };
    const env = { GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-flash-latest", GROQ_API_KEY: "q", ASSISTANT_PROVIDERS: "gemini,groq" };
    let clock = 1_000_000;
    const now = () => clock;
    const first = await collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl, now }));
    assert.equal(first[0].name, "groq");
    assert.equal(textOf(first), "From Groq");
    assert.equal(geminiCalls, 1);

    await collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl, now }));
    assert.equal(geminiCalls, 1, "Gemini rests while its retry-after runs");

    clock += 31_000;
    await collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl, now }));
    assert.equal(geminiCalls, 2);

    const down = async () => new Response("err", { status: 500 });
    resetProviderCooldowns();
    await assert.rejects(
      collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl: down, now })),
      (error) => error.message === "The assistant is busy right now. Please try again in a few minutes."
    );
  } finally {
    console.error = originalError;
    resetProviderCooldowns();
  }
});

test("a busy model is skipped for the next model of the same provider", async () => {
  resetProviderCooldowns();
  const originalError = console.error;
  console.error = () => {};
  try {
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      if (url.includes("/models/gemini-flash-latest:")) return new Response("busy", { status: 503 });
      return streamResponse(['data: {"candidates":[{"content":{"parts":[{"text":"Lite answer"}]}}]}\n\n']);
    };
    const env = { GEMINI_API_KEY: "g" };
    assert.deepEqual(providerModels("gemini", env), ["gemini-flash-latest", "gemini-flash-lite-latest"]);
    assert.deepEqual(providerModels("groq", { GROQ_MODEL: " a , b,a ," }), ["a", "b"]);

    const reply = await collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl }));
    assert.deepEqual(reply[0], { type: "provider", name: "gemini", model: "gemini-flash-lite-latest" });
    assert.equal(textOf(reply), "Lite answer");
    assert.equal(urls.length, 2);

    // The busy model rests; the provider still counts as available.
    await collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl }));
    assert.equal(urls.length, 3);
    assert.ok(urls[2].includes("gemini-flash-lite-latest"));
    assert.equal(providerSummary(env)[0].available, true);

    // An error inside a 200 stream is a failure, not a finished answer.
    resetProviderCooldowns();
    const midStream = async (url) =>
      url.includes("/models/gemini-flash-latest:")
        ? streamResponse(['data: {"error":{"code":503,"message":"high demand"}}\n\n'])
        : streamResponse([
            'data: {"candidates":[{"content":{"parts":[{"text":"Part"}]}}]}\n\n',
            'data: {"error":{"code":503,"message":"high demand"}}\n\n',
          ]);
    await assert.rejects(
      collect(streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl: midStream })),
      (error) => error.message === "The assistant stopped unexpectedly. Please try again."
    );

    // A model that does not start answering in time is skipped.
    resetProviderCooldowns();
    const slow = async (url, options) => {
      if (url.includes("/models/gemini-flash-latest:")) {
        return new Promise((resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(options.signal.reason));
        });
      }
      return streamResponse(['data: {"candidates":[{"content":{"parts":[{"text":"Quick"}]}}]}\n\n']);
    };
    const quick = await collect(
      streamAssistantReply({ system: "s", messages: [{ role: "user", content: "hi" }], env, fetchImpl: slow, firstTextMs: 50 })
    );
    assert.equal(quick[0].model, "gemini-flash-lite-latest");
    assert.equal(textOf(quick), "Quick");
  } finally {
    console.error = originalError;
    resetProviderCooldowns();
  }
});
