import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { integrationSkipReason, startTestServer } from "./harness.js";
import { makeTestPdf } from "../tests/helpers/testPdf.js";

// AI assistant through the real HTTP API. The AI provider is a small local
// stand-in that speaks the Ollama chat protocol, started only by this test,
// so no external service or key is involved. It records what it receives,
// which lets the test check what would leave our server.
const skip = integrationSkipReason || false;
let api;
let base;
let close;
let stub;
const received = [];
const state = {};
const savedEnv = {};
const assistantEnv = [
  "ASSISTANT_PROVIDERS",
  "OLLAMA_URL",
  "OLLAMA_MODEL",
  "ASSISTANT_GUEST_DAILY_LIMIT",
  "ASSISTANT_RATE_LIMIT_PER_MINUTE",
  "ASSISTANT_KNOWLEDGE_SOURCES",
  "ASSISTANT_VOICE_INPUT",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "GROQ_BASE_URL",
];
const transcriptions = [];

const startStub = async () => {
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk.toString("latin1");
    // Stand-in for the speech-to-text service (Phase A4).
    if (req.url === "/v1/audio/transcriptions") {
      transcriptions.push({ authorization: req.headers.authorization, type: req.headers["content-type"], raw });
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ text: " What are the signs of dengue? " }));
    }
    // Stand-in for a cloud provider (OpenAI-compatible, as Groq) — Phase A5.
    if (req.url === "/v1/chat/completions") {
      received.push({ url: req.url, body: JSON.parse(raw) });
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Cloud reply." } }] })}\n\n`);
      return res.end("data: [DONE]\n\n");
    }
    received.push({ url: req.url, body: JSON.parse(raw) });
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    res.write(`${JSON.stringify({ message: { content: "Stub " }, done: false })}\n`);
    res.end(`${JSON.stringify({ message: { content: "reply." }, done: true })}\n`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
};

const parseEvents = (text) =>
  text
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const event = block.match(/^event: (.+)$/m)?.[1];
      const data = block.match(/^data: (.+)$/m)?.[1];
      return { event, data: data ? JSON.parse(data) : null };
    });

const chat = async (body, headers = {}) => {
  const response = await fetch(`${base}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  const isStream = response.headers.get("content-type")?.startsWith("text/event-stream");
  return { status: response.status, events: isStream ? parseEvents(text) : null, json: isStream ? null : JSON.parse(text) };
};

const replyText = (events) => events.filter((e) => e.event === "delta").map((e) => e.data.text).join("");

before(async () => {
  if (skip) return;
  for (const name of assistantEnv) savedEnv[name] = process.env[name];
  stub = await startStub();
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  process.env.ASSISTANT_PROVIDERS = "ollama";
  process.env.OLLAMA_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.OLLAMA_MODEL = "test-model";
  process.env.ASSISTANT_GUEST_DAILY_LIMIT = "2";
  // More requests than one real person sends in a minute.
  process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE = "60";
  // Tests never call the real medical libraries.
  process.env.ASSISTANT_KNOWLEDGE_SOURCES = "none";
  ({ api, base, close } = await startTestServer("assistant"));
  const register = async (name, email) => {
    const registered = await api.post("/api/user/register", { name, email, password: "Patient-Pass-1" });
    return registered.body.token;
  };
  state.patientToken = await register("Assistant Patient", "assistant.patient@integration.test");
  state.otherToken = await register("Other Patient", "assistant.other@integration.test");
});

after(async () => {
  if (close) await close();
  stub?.close();
  for (const name of assistantEnv) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

test("status says the assistant is on without revealing settings", { skip }, async () => {
  const status = await api.get("/api/assistant/status");
  assert.equal(status.body.enabled, true);
  assert.deepEqual(status.body.providers, [{ name: "ollama", available: true }]);
  assert.deepEqual(status.body.helplines.map((h) => h.number), ["1122", "15"]);
  assert.equal(JSON.stringify(status.body).includes("127.0.0.1"), false);
});

test("a guest gets a streamed answer and identity numbers never reach the provider", { skip }, async () => {
  const result = await chat({
    mode: "medical",
    message: "My CNIC is 35202-1234567-1. What are warning signs of dengue?",
    history: [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi, how can I help?" },
    ],
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.events.map((e) => e.event), ["meta", "delta", "delta", "done"]);
  assert.equal(result.events[0].data.conversationId, null);
  assert.equal(result.events[0].data.redacted, true);
  assert.equal(replyText(result.events), "Stub reply.");
  assert.equal(result.events.at(-1).data.provider, "ollama");

  const sent = received.at(-1).body;
  assert.equal(received.at(-1).url, "/api/chat");
  assert.equal(sent.model, "test-model");
  assert.equal(sent.messages[0].role, "system");
  assert.match(sent.messages[0].content, /Mode: Medical/);
  assert.deepEqual(sent.messages.slice(1).map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(JSON.stringify(sent).includes("35202"), false);
});

test("guests have a daily limit, but an emergency still gets the emergency card", { skip }, async () => {
  const second = await chat({ mode: "general", message: "Help me plan a study timetable" });
  assert.equal(second.status, 200);
  const limited = await chat({ mode: "general", message: "One more question" });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.messageCode, "ASSISTANT_GUEST_DAILY_LIMIT");

  const before = received.length;
  const emergency = await chat({ mode: "medical", message: "My father has chest pain and cannot breathe" });
  assert.equal(emergency.status, 200);
  assert.deepEqual(emergency.events.map((e) => e.event), ["meta", "emergency", "error"]);
  assert.equal(emergency.events[1].data.kind, "medical");
  assert.equal(emergency.events[1].data.helplines[0].number, "1122");
  assert.equal(emergency.events[2].data.messageCode, "ASSISTANT_GUEST_DAILY_LIMIT");
  assert.equal(received.length, before, "nothing was sent to the provider");
});

test("a patient's conversation is saved, continued, regenerated, rated and deleted", { skip }, async () => {
  const headers = { token: state.patientToken };
  const first = await chat({ mode: "general", message: "Explain photosynthesis simply" }, headers);
  assert.equal(first.status, 200);
  const { conversationId, userMessageId } = first.events[0].data;
  assert.match(conversationId, /^[a-f\d]{24}$/);
  const firstReplyId = first.events.at(-1).data.messageId;
  assert.match(firstReplyId, /^[a-f\d]{24}$/);

  const second = await chat({ mode: "general", message: "Now in Urdu please", conversationId }, headers);
  assert.equal(second.status, 200);
  assert.deepEqual(
    received.at(-1).body.messages.slice(1).map((m) => m.content),
    ["Explain photosynthesis simply", "Stub reply.", "Now in Urdu please"]
  );

  const list = await api.get("/api/assistant/conversations", { headers });
  assert.equal(list.body.conversations.length, 1);
  assert.equal(list.body.conversations[0].title, "Explain photosynthesis simply");

  // Edit the first message: it and everything after it are replaced.
  const edited = await chat(
    { mode: "general", message: "Explain photosynthesis for a child", conversationId, replaceFromMessageId: userMessageId },
    headers
  );
  assert.equal(edited.status, 200);
  const loaded = await api.get(`/api/assistant/conversations/${conversationId}`, { headers });
  assert.deepEqual(
    loaded.body.messages.map((m) => [m.role, m.content]),
    [
      ["user", "Explain photosynthesis for a child"],
      ["assistant", "Stub reply."],
    ]
  );

  const replyId = loaded.body.messages[1]._id;
  const rated = await api.post("/api/assistant/messages/feedback", { messageId: replyId, feedback: "up" }, { headers });
  assert.equal(rated.body.messageCode, "ASSISTANT_FEEDBACK_SAVED");
  const oldReply = await api.post("/api/assistant/messages/feedback", { messageId: firstReplyId, feedback: "up" }, { headers });
  assert.equal(oldReply.status, 404, "the replaced reply is gone");

  const otherHeaders = { token: state.otherToken };
  assert.equal((await api.get(`/api/assistant/conversations/${conversationId}`, { headers: otherHeaders })).status, 404);
  const otherContinue = await chat({ mode: "general", message: "hi", conversationId }, otherHeaders);
  assert.equal(otherContinue.status, 404);
  const otherRate = await api.post("/api/assistant/messages/feedback", { messageId: replyId, feedback: "down" }, { headers: otherHeaders });
  assert.equal(otherRate.status, 404);

  const removed = await api.post("/api/assistant/conversations/delete", { conversationId }, { headers });
  assert.equal(removed.body.messageCode, "ASSISTANT_CONVERSATION_DELETED");
  assert.equal((await api.get(`/api/assistant/conversations/${conversationId}`, { headers })).status, 404);
});

test("website guidance reaches the model and page cards are streamed and saved", { skip }, async () => {
  const headers = { token: state.patientToken };
  const result = await chat({ mode: "general", message: "How do I book a lab test on this website?" }, headers);
  assert.equal(result.status, 200);
  assert.deepEqual(result.events.map((e) => e.event), ["meta", "delta", "delta", "cards", "done"]);
  const cards = result.events.find((e) => e.event === "cards").data.cards;
  assert.deepEqual(cards.map((card) => [card.kind, card.link]), [
    ["page", "/doctors"],
    ["page", "/lab-tests"],
  ]);

  const system = received.at(-1).body.messages[0].content;
  assert.match(system, /How this website works/);
  assert.match(system, /No doctors are listed on this website right now/);
  assert.match(system, /No lab test named in the question was found/);

  const { conversationId } = result.events[0].data;
  const loaded = await api.get(`/api/assistant/conversations/${conversationId}`, { headers });
  assert.deepEqual(loaded.body.messages[1].cards, cards);

  // An emergency skips website lookups; the emergency card comes first.
  const emergency = await chat({ mode: "medical", message: "My child swallowed poison, which doctor should I book?" }, headers);
  assert.equal(emergency.events.some((e) => e.event === "cards"), false);
  assert.doesNotMatch(received.at(-1).body.messages[0].content, /How this website works/);
});

test("patients search only their own saved chats", { skip }, async () => {
  const headers = { token: state.patientToken };
  const search = async (q, token = state.patientToken) =>
    (await api.get(`/api/assistant/conversations?q=${encodeURIComponent(q)}`, { headers: { token } })).body;

  const all = (await api.get("/api/assistant/conversations", { headers })).body.conversations;
  assert.ok(all.length >= 2);
  const byTitle = await search("lab test");
  assert.deepEqual(byTitle.conversations.map((c) => c.title), ["How do I book a lab test on this website?"]);
  // Message text is searched too: every saved chat has the stub's reply.
  assert.equal((await search("stub REPLY")).conversations.length, all.length);
  assert.deepEqual((await search("(unclosed[")).conversations, [], "search words are not a pattern");
  assert.deepEqual((await search("lab test", state.otherToken)).conversations, [], "another patient's chats are never found");
  assert.equal((await api.get("/api/assistant/conversations?q=x")).status, 401);
});

test("a spoken question becomes text for the message box; the clip is not kept", { skip }, async () => {
  const clip = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]);
  const speak = async ({ bytes = clip, type = "audio/webm", duration = "3.5", headers = {} } = {}) => {
    const form = new FormData();
    form.append("audio", new Blob([bytes], { type }), "question.webm");
    form.append("durationSeconds", duration);
    form.append("language", "en");
    const response = await fetch(`${base}/api/assistant/transcribe`, { method: "POST", headers, body: form });
    return { status: response.status, body: await response.json() };
  };

  // Without the speech service key voice input is off.
  const off = await speak();
  assert.equal(off.status, 503);
  assert.equal(off.body.messageCode, "ASSISTANT_VOICE_NOT_AVAILABLE");
  assert.equal((await api.get("/api/assistant/status")).body.voiceInput, false);

  process.env.GROQ_API_KEY = "integration-test-key";
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${stub.address().port}/v1`;
  try {
    assert.equal((await api.get("/api/assistant/status")).body.voiceInput, true);
    const heard = await speak({ headers: { token: state.patientToken } });
    assert.equal(heard.status, 200);
    assert.equal(heard.body.text, "What are the signs of dengue?");
    const sent = transcriptions.at(-1);
    assert.equal(sent.authorization, "Bearer integration-test-key");
    assert.match(sent.type, /^multipart\/form-data/);
    assert.match(sent.raw, /whisper-large-v3-turbo/);
    assert.match(sent.raw, /name="language"\r\n\r\nen/);

    const guest = await speak();
    assert.equal(guest.status, 200, "guests may ask by voice too");

    const fake = await speak({ bytes: Buffer.from("not really audio at all"), headers: { token: state.patientToken } });
    assert.equal(fake.status, 400);
    assert.equal(fake.body.messageCode, "VOICE_NOTE_UNREADABLE");
    const tooLong = await speak({ duration: "95", headers: { token: state.patientToken } });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.body.messageCode, "ASSISTANT_VOICE_DURATION");
    const wrongType = await speak({ type: "text/plain", headers: { token: state.patientToken } });
    assert.equal(wrongType.status, 400);
    assert.equal(transcriptions.length, 2, "refused clips never reach the speech service");
  } finally {
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_BASE_URL;
  }
});

test("a patient's document is read with consent, explained privately and deleted with the chat", { skip }, async () => {
  const headers = { token: state.patientToken };
  // Made-up sample report (no real patient).
  const pdf = makeTestPdf([
    "City Lab - Lipid Profile",
    "Patient Name: Sample Person",
    "MR No: 778899",
    "Age/Sex: 51 / M",
    "Total Cholesterol 232 mg/dL (< 200) HIGH",
    "HDL Cholesterol 45 mg/dL (> 40)",
  ]);
  const upload = async ({ bytes = pdf, type = "application/pdf", name = "lipid.pdf", fields = {}, token = state.patientToken } = {}) => {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type }), name);
    for (const [key, value] of Object.entries({ kind: "report", consent: "true", private: "true", ...fields })) form.append(key, value);
    const response = await fetch(`${base}/api/assistant/documents`, { method: "POST", headers: token ? { token } : {}, body: form });
    return { status: response.status, body: await response.json() };
  };

  // Only this website's own AI (the Ollama stand-in) is set up, so only private mode is offered.
  const status = (await api.get("/api/assistant/status")).body.documents;
  assert.deepEqual([status.enabled, status.cloud, status.private, status.photos], [true, false, true, false]);

  assert.equal((await upload({ token: null })).status, 401);
  const noConsent = await upload({ fields: { consent: "false" } });
  assert.equal(noConsent.body.messageCode, "ASSISTANT_DOCUMENT_CONSENT");
  const cloud = await upload({ fields: { private: "false" } });
  assert.equal(cloud.body.messageCode, "ASSISTANT_DOCUMENTS_PRIVATE_ONLY");
  const photo = await upload({ bytes: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]), type: "image/jpeg", name: "p.jpg" });
  assert.equal(photo.body.messageCode, "ASSISTANT_DOCUMENT_PRIVATE_SCAN");
  const fake = await upload({ bytes: Buffer.from("not a pdf at all, just text"), name: "x.pdf" });
  assert.equal(fake.status, 400);

  const uploaded = await upload();
  assert.equal(uploaded.status, 201);
  const doc = uploaded.body.document;
  assert.deepEqual([doc.kind, doc.method, doc.private, doc.removedDetails, doc.fileName], ["report", "text", true, true, "lipid.pdf"]);
  assert.match(doc.text, /Total Cholesterol 232 mg\/dL/);
  assert.equal(doc.text.includes("Sample Person") || doc.text.includes("778899"), false);

  // Asking about it: the document text reaches only this website's own AI,
  // even when a cloud provider is first in the list.
  process.env.GROQ_API_KEY = "integration-test-key";
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${stub.address().port}/v1`;
  process.env.ASSISTANT_PROVIDERS = "groq,ollama";
  try {
    assert.equal((await chat({ mode: "medical", message: "Explain this", documentIds: [doc._id] })).status, 401, "guests cannot use documents");
    const asked = await chat({ mode: "medical", message: "Please explain this report", documentIds: [doc._id] }, headers);
    assert.equal(asked.status, 200);
    assert.equal(received.at(-1).url, "/api/chat", "a private chat never goes to the cloud provider");
    const system = received.at(-1).body.messages[0].content;
    assert.match(system, /Total Cholesterol 232 mg\/dL/);
    assert.match(system, /reference range printed on the same report/);
    assert.equal(system.includes("Sample Person"), false);
    const { conversationId } = asked.events[0].data;

    // Follow-up questions keep the document without sending it again.
    await chat({ mode: "medical", message: "What should I ask my doctor?", conversationId }, headers);
    assert.equal(received.at(-1).url, "/api/chat");
    assert.match(received.at(-1).body.messages[0].content, /Total Cholesterol 232/);

    const loaded = await api.get(`/api/assistant/conversations/${conversationId}`, { headers });
    assert.deepEqual(loaded.body.messages[0].documents, [{ _id: doc._id, kind: "report", fileName: "lipid.pdf" }]);

    // Another patient cannot use it; it cannot be moved to another chat.
    const stolen = await chat({ mode: "medical", message: "Explain", documentIds: [doc._id] }, { token: state.otherToken });
    assert.equal(stolen.status, 404);
    assert.equal((await chat({ mode: "medical", message: "Again", documentIds: [doc._id] }, headers)).status, 404);

    // A chat without private documents uses the provider order as usual.
    const plain = await chat({ mode: "general", message: "Say hello" }, headers);
    assert.equal(plain.status, 200);
    assert.equal(received.at(-1).url, "/v1/chat/completions");

    // Deleting the chat deletes the document text too.
    await api.post("/api/assistant/conversations/delete", { conversationId }, { headers });
    const gone = await api.post("/api/assistant/documents/delete", { documentId: doc._id }, { headers });
    assert.equal(gone.status, 404);
  } finally {
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_BASE_URL;
    process.env.ASSISTANT_PROVIDERS = "ollama";
  }

  const another = (await upload()).body.document;
  assert.equal((await api.post("/api/assistant/documents/delete", { documentId: another._id }, { headers: { token: state.otherToken } })).status, 404);
  const deleted = await api.post("/api/assistant/documents/delete", { documentId: another._id }, { headers });
  assert.equal(deleted.body.messageCode, "ASSISTANT_DOCUMENT_DELETED");
});

test("bad input is refused and the assistant switches off without a provider", { skip }, async () => {
  const empty = await chat({ mode: "general", message: "   " });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.messageCode, "ASSISTANT_MESSAGE_LENGTH");

  const badToken = await chat({ mode: "general", message: "hi" }, { token: "not-a-token" });
  assert.equal(badToken.status, 401);

  process.env.ASSISTANT_PROVIDERS = "none";
  try {
    const off = await chat({ mode: "general", message: "hello" }, { token: state.patientToken });
    assert.equal(off.status, 503);
    assert.equal(off.json.messageCode, "ASSISTANT_NOT_AVAILABLE");
    const status = await api.get("/api/assistant/status");
    assert.equal(status.body.enabled, false);
  } finally {
    process.env.ASSISTANT_PROVIDERS = "ollama";
  }
});

test("a patient chooses what the assistant may see from their account, per chat (Phase A6)", { skip }, async () => {
  const headers = { token: state.patientToken };
  const health = await api.post(
    "/api/user/health-profile",
    { bloodGroup: "O+", allergies: ["Penicillin"], currentMedications: ["Metformin 500 mg twice daily"], conditions: ["Diabetes"] },
    { headers }
  );
  assert.equal(health.body.success, true);
  const systemOf = () => received.at(-1).body.messages[0].content;

  // Nothing is shared by default.
  const plain = await chat({ mode: "medical", message: "What should I eat?" }, headers);
  assert.equal(plain.status, 200);
  assert.deepEqual(plain.events.find((e) => e.event === "meta").data.sharing, []);
  assert.doesNotMatch(systemOf(), /Penicillin|Health profile/);
  const conversationId = plain.events.find((e) => e.event === "meta").data.conversationId;

  // Guests cannot share; sharing needs consent.
  assert.equal((await chat({ mode: "medical", message: "hi", share: { items: ["profile"], consent: true } })).status, 401);
  const noConsent = await chat({ mode: "medical", message: "hi", conversationId, share: { items: ["profile"] } }, headers);
  assert.equal(noConsent.status, 400);
  assert.equal(noConsent.json.messageCode, "ASSISTANT_SHARE_CONSENT");

  // Turned on: the profile is read for this chat, amounts hidden.
  const shared = await chat(
    { mode: "medical", message: "What should I eat?", conversationId, share: { items: ["profile", "appointments"], consent: true } },
    headers
  );
  assert.deepEqual(shared.events.find((e) => e.event === "meta").data.sharing, ["profile", "appointments"]);
  assert.match(systemOf(), /patient-reported, not checked by a doctor/);
  assert.match(systemOf(), /Allergies: Penicillin/);
  assert.match(systemOf(), /Metformin/);
  assert.match(systemOf(), /Upcoming visits on this website: none booked/);
  assert.doesNotMatch(systemOf(), /500 mg|twice daily|Assistant Patient|assistant\.patient@/);

  // It stays on for follow-ups and is shown when the chat is opened again.
  await chat({ mode: "medical", message: "And snacks?", conversationId }, headers);
  assert.match(systemOf(), /Allergies: Penicillin/);
  const loaded = await api.get(`/api/assistant/conversations/${conversationId}`, { headers });
  assert.deepEqual(loaded.body.conversation.sharing, ["profile", "appointments"]);

  // Another chat does not see it.
  await chat({ mode: "medical", message: "Another question" }, headers);
  assert.doesNotMatch(systemOf(), /Penicillin/);

  // Stopping needs no consent and takes effect at once.
  const stopped = await chat({ mode: "medical", message: "Thanks", conversationId, share: { items: [] } }, headers);
  assert.deepEqual(stopped.events.find((e) => e.event === "meta").data.sharing, []);
  assert.doesNotMatch(systemOf(), /Penicillin/);
  assert.deepEqual((await api.get(`/api/assistant/conversations/${conversationId}`, { headers })).body.conversation.sharing, []);

  // The Stop sharing button ends it at once, only for the chat's owner.
  await chat({ mode: "medical", message: "Again", conversationId, share: { items: ["profile"], consent: true } }, headers);
  const others = await api.post("/api/assistant/conversations/sharing/stop", { conversationId }, { headers: { token: state.otherToken } });
  assert.equal(others.status, 404);
  const stop = await api.post("/api/assistant/conversations/sharing/stop", { conversationId }, { headers });
  assert.equal(stop.body.messageCode, "ASSISTANT_SHARING_STOPPED");
  assert.deepEqual((await api.get(`/api/assistant/conversations/${conversationId}`, { headers })).body.conversation.sharing, []);
  await chat({ mode: "medical", message: "One more", conversationId }, headers);
  assert.doesNotMatch(systemOf(), /Penicillin/);

  // Wellness mode is accepted and uses its own rules.
  await chat({ mode: "wellness", message: "I feel stressed about exams" }, headers);
  assert.match(systemOf(), /Mode: Wellness/);
});
