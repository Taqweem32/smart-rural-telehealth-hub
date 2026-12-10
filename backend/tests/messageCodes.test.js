import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { codeForMessage, messageCodes } from "../utils/messageCodes.js";
import { addMessageCodes, withMessageCode } from "../middleware/messageCodes.js";
import { serverMessages } from "../../shared/serverMessages.js";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Finds the user-facing messages in backend source: `message: "..."`, the
// small fail/failure helpers, auth failures, rate-limit and upload errors.
const findSourceMessages = () => {
  const files = [path.join(backendRoot, "app.js")];
  for (const dir of ["controllers", "middleware", "utils", "socket", "validation"]) {
    for (const name of fs.readdirSync(path.join(backendRoot, dir))) {
      if (name.endsWith(".js") && name !== "messageCodes.js") {
        files.push(path.join(backendRoot, dir, name));
      }
    }
  }
  const str = String.raw`"((?:\\.|[^"\\])*)"`;
  const patterns = [
    new RegExp(String.raw`message:\s*` + str, "g"),
    new RegExp(String.raw`\b(?:fail|recordError)\(\s*res,\s*\d+,\s*` + str, "g"),
    new RegExp(String.raw`\b(?:failure|limitReached|accessError|new Error)\(\s*` + str, "g"),
    new RegExp(String.raw`\b(?:sendAuthFailure|authFailure)\(\s*res,\s*` + str, "g"),
    new RegExp(String.raw`\bmessage = ` + str, "g"),
    // zod schema messages: fields.email("..."), { error: "..." }
    new RegExp(String.raw`\bfields\.\w+\(\s*` + str, "g"),
    new RegExp(String.raw`\berror:\s*` + str, "g"),
  ];
  // message: condition ? "first" : "second"
  const ternary = new RegExp(
    String.raw`message:\s*(?:[^"\n?]|"[^"\n]*")*\?\s*` + str + String.raw`\s*:\s*` + str,
    "g"
  );
  const found = new Map();
  const add = (raw, file) => found.set(JSON.parse(`"${raw}"`), path.basename(file));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const re of patterns) {
      for (const match of text.matchAll(re)) add(match[1], file);
    }
    for (const match of text.matchAll(ternary)) {
      add(match[1], file);
      add(match[2], file);
    }
  }
  return found;
};

test("every backend message has a stable code", () => {
  const missing = [...findSourceMessages()]
    .filter(([message]) => !codeForMessage(message))
    .map(([message, file]) => `${file}: ${message}`);
  assert.deepEqual(missing, [], "Add these to utils/messageCodes.js and shared/serverMessages.js");
});

test("codes are unique and every code has an Urdu translation", () => {
  const codes = Object.values(messageCodes);
  assert.equal(new Set(codes).size, codes.length, "a code is used for two messages");
  for (const code of codes) {
    assert.match(code, /^[A-Z0-9_]+$/);
    assert.equal(typeof serverMessages[code], "string", `no Urdu for ${code}`);
    assert.ok(serverMessages[code].length > 0);
  }
  const unused = Object.keys(serverMessages).filter((code) => !codes.includes(code));
  assert.deepEqual(unused, [], "Urdu entries without a backend message");
});

test("responses gain messageCode without losing the existing code or status", () => {
  let sent;
  const res = { json: (body) => (sent = body) };
  addMessageCodes({}, res, () => {});

  res.json({ success: false, message: "Appointment booked" });
  assert.deepEqual(sent, {
    success: false,
    message: "Appointment booked",
    messageCode: "APPOINTMENT_BOOKED",
  });

  res.json({
    success: false,
    code: "SESSION_EXPIRED",
    message: "Your session has expired. Please sign in again.",
  });
  assert.equal(sent.code, "SESSION_EXPIRED");
  assert.equal(sent.messageCode, codeForMessage("Your session has expired. Please sign in again."));

  res.json({ success: true, message: { text: "chat" } });
  assert.equal(sent.messageCode, undefined);

  // Phase 8A: raw internal text (e.g. a database error) never reaches the
  // client; it becomes the generic message.
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(" "));
  try {
    res.json({ success: false, message: "E11000 duplicate key error collection: hms.users" });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(sent, {
    success: false,
    message: "An unexpected server error occurred",
    messageCode: "AN_UNEXPECTED_SERVER_ERROR_OCCURRED",
  });
  assert.match(logged[0], /E11000/);
  res.json({ success: true, message: "Profile loaded for you" });
  assert.equal(sent.message, "Profile loaded for you");

  const list = [{ message: "Appointment booked" }];
  assert.equal(withMessageCode(list), list);
  assert.equal(withMessageCode(null), null);
  // Prototype keys are not messages.
  assert.equal(codeForMessage("constructor"), undefined);
});
