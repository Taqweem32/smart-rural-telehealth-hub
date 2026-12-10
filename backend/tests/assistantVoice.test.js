import assert from "node:assert/strict";
import test from "node:test";
import {
  transcribeAudio,
  transcribeLanguage,
  voiceInputEnabled,
  voiceQuestionDuration,
} from "../utils/assistantVoice.js";
import { assistantConversationListQuery, assistantVoiceBody } from "../validation/schemas.js";

const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40)]);
const env = { GROQ_API_KEY: "test-key", GROQ_BASE_URL: "https://speech.test/v1/" };

const fakeFetch = (reply) => {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, options });
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { impl, calls };
};
const ok = (data) => ({ ok: true, status: 200, json: async () => data });

test("voice input is on only with a Groq key and can be switched off", () => {
  assert.equal(voiceInputEnabled({}), false);
  assert.equal(voiceInputEnabled({ GROQ_API_KEY: "k" }), true);
  assert.equal(voiceInputEnabled({ GROQ_API_KEY: "k", ASSISTANT_VOICE_INPUT: "none" }), false);
  assert.equal(voiceInputEnabled({ GROQ_API_KEY: "k", ASSISTANT_VOICE_INPUT: " GROQ " }), true);
  assert.equal(voiceQuestionDuration(0.4), null);
  assert.equal(voiceQuestionDuration(12.4), 12);
  assert.equal(voiceQuestionDuration(61), null);
  assert.equal(transcribeLanguage("ur"), "ur");
  assert.equal(transcribeLanguage("auto"), null);
});

test("a clip is sent as a file with the model, and only the words come back", async () => {
  const { impl, calls } = fakeFetch(ok({ text: "  What are the   signs of dengue? " }));
  const text = await transcribeAudio({ buffer: webm, type: "audio/webm", language: "en", env, fetchImpl: impl });
  assert.equal(text, "What are the signs of dengue?");
  assert.equal(calls[0].url, "https://speech.test/v1/audio/transcriptions");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-key");
  const form = calls[0].options.body;
  assert.equal(form.get("model"), "whisper-large-v3-turbo");
  assert.equal(form.get("language"), "en");
  assert.equal(form.get("file").name, "question.webm");
  assert.equal(form.get("file").size, webm.length);

  const custom = fakeFetch(ok({ text: "salam" }));
  await transcribeAudio({
    buffer: webm,
    type: "audio/ogg",
    env: { ...env, ASSISTANT_TRANSCRIBE_MODEL: "whisper-large-v3" },
    fetchImpl: custom.impl,
  });
  assert.equal(custom.calls[0].options.body.get("model"), "whisper-large-v3");
  assert.equal(custom.calls[0].options.body.get("language"), null, "language detected by the service");
});

test("failures become clear messages and nothing is invented", async () => {
  const errors = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      transcribeAudio({ buffer: webm, type: "audio/webm", env: {}, fetchImpl: fakeFetch(ok({})).impl }),
      { message: "Voice input is not available yet", statusCode: 503 }
    );
    await assert.rejects(
      transcribeAudio({ buffer: webm, type: "audio/webm", env, fetchImpl: fakeFetch(ok({ text: "  " })).impl }),
      { message: "Nothing was heard. Please try again.", statusCode: 422 }
    );
    await assert.rejects(
      transcribeAudio({ buffer: webm, type: "audio/webm", env, fetchImpl: fakeFetch({ ok: false, status: 429, body: null }).impl }),
      { message: "Voice input could not turn this into text. Please type your question.", statusCode: 502 }
    );
    await assert.rejects(
      transcribeAudio({ buffer: webm, type: "audio/webm", env, fetchImpl: fakeFetch(new Error("offline")).impl }),
      { statusCode: 502 }
    );
  } finally {
    console.error = errors;
  }
});

test("voice and chat search requests are checked", () => {
  assert.equal(assistantVoiceBody.safeParse({ durationSeconds: "4.2" }).data.language, "auto");
  assert.equal(assistantVoiceBody.safeParse({ durationSeconds: "4.2", language: "ur" }).data.language, "ur");
  assert.equal(assistantVoiceBody.safeParse({ durationSeconds: "4.2", language: "fr" }).data.language, "auto");
  const long = assistantVoiceBody.safeParse({ durationSeconds: "75" });
  assert.equal(long.success, false);
  assert.equal(long.error.issues[0].message, "Voice questions must be between 1 second and 1 minute long");
  assert.equal(assistantVoiceBody.safeParse({}).success, false);

  assert.equal(assistantConversationListQuery.parse({}).q, "");
  assert.equal(assistantConversationListQuery.parse({ q: "  dengue " }).q, "dengue");
  assert.equal(assistantConversationListQuery.parse({ q: ["a", "b"] }).q, "", "arrays are ignored");
  assert.equal(assistantConversationListQuery.parse({ q: "x".repeat(200) }).q, "");
});
