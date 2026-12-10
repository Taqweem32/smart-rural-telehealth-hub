import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createApp } from "../app.js";
import { getAllowedOrigins, isOriginAllowed } from "../config/cors.js";
import { removeOperatorKeys } from "../middleware/security.js";
import hubStaffModel from "../model/hubStaffModel.js";
import userModel from "../model/userModel.js";
import * as coreIndexes from "../migrations/20261123000000-core-indexes.js";

const withEnv = async (values, run) => {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]])
  );
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const startApp = async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${server.address().port}`;
};

test("CORS allowlist: configured origins, local defaults in development, none in production", async () => {
  await withEnv(
    { CLIENT_ORIGINS: "https://app.example.pk, https://portal.example.pk/", NODE_ENV: "production" },
    () => {
      assert.deepEqual(getAllowedOrigins(), [
        "https://app.example.pk",
        "https://portal.example.pk",
      ]);
      assert.equal(isOriginAllowed("https://portal.example.pk"), true);
      assert.equal(isOriginAllowed("https://evil.example"), false);
      assert.equal(isOriginAllowed(undefined), true);
    }
  );
  await withEnv({ CLIENT_ORIGINS: undefined, NODE_ENV: "development" }, () => {
    assert.equal(isOriginAllowed("http://localhost:5173"), true);
    assert.equal(isOriginAllowed("https://evil.example"), false);
  });
  await withEnv({ CLIENT_ORIGINS: undefined, NODE_ENV: "production" }, () => {
    assert.deepEqual(getAllowedOrigins(), []);
    assert.equal(isOriginAllowed("http://localhost:5173"), false);
  });
});

test("API sends security headers and CORS headers only for allowed origins", async (t) => {
  await withEnv({ CLIENT_ORIGINS: "https://app.example.pk" }, async () => {
    const base = await startApp(t);
    const allowed = await fetch(`${base}/health`, {
      headers: { Origin: "https://app.example.pk" },
    });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { status: "ok" });
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      "https://app.example.pk"
    );
    assert.equal(allowed.headers.get("x-powered-by"), null);
    assert.equal(allowed.headers.get("x-content-type-options"), "nosniff");
    assert.ok(allowed.headers.get("strict-transport-security"));

    const blocked = await fetch(`${base}/health`, {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
  });
});

test("liveness shows the release tag only when it is a plain tag", async (t) => {
  await withEnv({ APP_VERSION: "v1.4.0" }, async () => {
    const base = await startApp(t);
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: "ok", version: "v1.4.0" });
  });
  await withEnv({ APP_VERSION: "<script>" }, async () => {
    const base = await startApp(t);
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: "ok" });
  });
});

test("readiness reports the database as unavailable when it is not connected", async (t) => {
  const base = await startApp(t);
  const response = await fetch(`${base}/health/ready`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "unavailable",
    database: false,
  });
});

test("query operators and dotted keys are stripped from request data", async (t) => {
  assert.deepEqual(
    removeOperatorKeys({
      email: { $ne: null },
      nested: { list: [{ $where: "1", ok: 1 }], "a.b": 2 },
      name: "Ali",
    }),
    { email: {}, nested: { list: [{ ok: 1 }] }, name: "Ali" }
  );

  const originalFindOne = userModel.findOne;
  const filters = [];
  userModel.findOne = async (filter) => {
    filters.push(filter);
    return null;
  };
  try {
    await withEnv({ JWT_SECRET: "hardening-test" }, async () => {
      const base = await startApp(t);
      const response = await fetch(`${base}/api/user/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: { $gt: "" },
          password: { $ne: null },
        }),
      });
      assert.equal((await response.json()).success, false);
    });
    // The operator object is stripped to {}, which is not a string email, so
    // no lookup happens at all; any lookup that did happen must be operator-free.
    assert.ok(filters.every((filter) => !JSON.stringify(filter).includes("$")));
  } finally {
    userModel.findOne = originalFindOne;
  }
});

test("sign-in attempts are rate limited per IP and email", async (t) => {
  const originalFindOne = hubStaffModel.findOne;
  hubStaffModel.findOne = async () => null;
  try {
    await withEnv({ JWT_SECRET: "hardening-test" }, async () => {
      const base = await startApp(t);
      const attempt = (email) =>
        fetch(`${base}/api/hub-staff/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: "wrong-password" }),
        });
      for (let index = 0; index < 10; index += 1) {
        assert.equal((await attempt("limited@example.pk")).status, 401);
      }
      const limited = await attempt("limited@example.pk");
      assert.equal(limited.status, 429);
      assert.match((await limited.json()).message, /Too many sign-in attempts/);

      // A colleague at the same hub (same IP) can still sign in.
      assert.equal((await attempt("colleague@example.pk")).status, 401);
    });
  } finally {
    hubStaffModel.findOne = originalFindOne;
  }
});

test("oversized and malformed JSON bodies get clear errors", async (t) => {
  const base = await startApp(t);
  const tooLarge = await fetch(`${base}/api/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "x".repeat(200 * 1024) }),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).message, "The request is too large");

  const malformed = await fetch(`${base}/api/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(malformed.status, 400);
  assert.equal(
    (await malformed.json()).message,
    "The request body is not valid JSON"
  );
});

test("core index migration is idempotent and only rolls back query indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, keys, options]),
      dropIndex: async (indexName) => {
        dropped.push([name, indexName]);
        if (name === "hubs") {
          const error = new Error("index not found");
          error.code = 27;
          throw error;
        }
      },
    }),
  };

  await coreIndexes.up(db);
  assert.equal(
    created.length,
    coreIndexes.schemaIndexes.length + coreIndexes.queryIndexes.length
  );
  assert.ok(
    created.some(
      ([name, keys, options]) =>
        name === "users" && keys.email === 1 && options.unique === true
    )
  );

  await coreIndexes.down(db);
  assert.deepEqual(
    dropped.map(([name]) => name),
    coreIndexes.queryIndexes.map(([name]) => name)
  );
  assert.ok(dropped.some(([, indexName]) => indexName === "docId_1_scheduledAt_1"));
  assert.ok(!dropped.some(([name]) => name === "users"));
});

test("migrate-mongo can read the configuration through require()", () => {
  const require = createRequire(import.meta.url);
  const config = require("../migrate-mongo-config.js");
  assert.equal(config.migrationsDir, "migrations");
  assert.equal(config.moduleSystem, "esm");
  assert.ok("url" in config.mongodb);
});
