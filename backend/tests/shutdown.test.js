import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { createShutdown, defaultShutdownTimeoutMs, shutdownTimeoutMs } from "../utils/shutdown.js";

const quietLog = { log() {}, error() {} };

test("shutdown lets a running request finish, then closes sockets and the database", async () => {
  const order = [];
  let release;
  const server = createServer((req, res) => {
    order.push("request started");
    release = () => {
      res.end("done");
      order.push("request finished");
    };
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const response = fetch(`http://127.0.0.1:${port}/`).then((res) => res.text());
  while (!release) await new Promise((resolve) => setTimeout(resolve, 5));

  const timer = setInterval(() => {}, 100000);
  const codes = [];
  const shutdown = createShutdown({
    server,
    io: { close: (done) => { order.push("sockets closed"); done(); } },
    database: { close: async () => order.push("database closed") },
    timers: [timer, null],
    exit: (code) => codes.push(code),
    log: quietLog,
  });
  const done = shutdown("SIGTERM");
  assert.equal(shutdown("SIGTERM"), done, "a second signal does not start again");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(codes, [], "waits for the running request");
  release();
  assert.equal(await response, "done");
  await done;
  assert.deepEqual(order, ["request started", "request finished", "sockets closed", "database closed"]);
  assert.deepEqual(codes, [0]);
  assert.equal(server.listening, false);
});

test("shutdown exits with a failure code when closing fails or takes too long", async () => {
  const failed = [];
  await createShutdown({
    database: { close: async () => { throw new Error("cannot close"); } },
    exit: (code) => failed.push(code),
    log: quietLog,
  })("SIGINT");
  assert.deepEqual(failed, [1]);

  const slow = [];
  createShutdown({
    database: { close: () => new Promise(() => {}) },
    timeoutMs: 30,
    exit: (code) => slow.push(code),
    log: quietLog,
  })("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(slow, [1]);
});

test("the shutdown time limit comes from SHUTDOWN_TIMEOUT_MS within safe bounds", () => {
  assert.equal(shutdownTimeoutMs({}), defaultShutdownTimeoutMs);
  assert.equal(shutdownTimeoutMs({ SHUTDOWN_TIMEOUT_MS: "20000" }), 20000);
  assert.equal(shutdownTimeoutMs({ SHUTDOWN_TIMEOUT_MS: "5" }), defaultShutdownTimeoutMs);
  assert.equal(shutdownTimeoutMs({ SHUTDOWN_TIMEOUT_MS: "abc" }), defaultShutdownTimeoutMs);
});
