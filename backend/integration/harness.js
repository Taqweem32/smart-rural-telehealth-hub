// Phase 8B: HTTP-level integration tests. Each test file starts the real
// Express app (createApp: every middleware, validator, controller and model)
// on a random port against its own throw-away MongoDB database, and talks to
// it over HTTP exactly as the web apps do.
//
// Run: TEST_MONGODB_URI=mongodb://localhost:27017/hms_test npm run test:integration
//
// Safety: the database name must contain "_test". Each file uses
// "<name>_<suffix>" and drops it before and after its run. Without
// TEST_MONGODB_URI every integration test is skipped (unit tests still run).
import { once } from "node:events";
import mongoose from "mongoose";

const rawUri = process.env.TEST_MONGODB_URI || "";

// Test-only settings; never real secrets.
const testEnvironment = {
  NODE_ENV: "test",
  JWT_SECRET: "integration-test-secret-not-for-real-use-0123456789",
  PAYMENT_MODE: "demo",
  REMINDERS_ENABLED: "false",
  ADMIN_EMAIL: "first.admin@integration.test",
  ADMIN_PASSWORD: "Bootstrap-Admin-Pass-1",
  CLIENT_ORIGINS: "",
};

export const integrationSkipReason = rawUri
  ? ""
  : "TEST_MONGODB_URI is not set (see backend/integration/harness.js)";

// mongodb://host:port/hms_test?x=y -> mongodb://host:port/hms_test_<suffix>?x=y
export const databaseUri = (suffix) => {
  const url = new URL(rawUri);
  const name = url.pathname.replace(/^\//, "");
  if (!name || !name.includes("_test")) {
    throw new Error("TEST_MONGODB_URI must name a database containing \"_test\"");
  }
  url.pathname = `/${name}_${suffix}`;
  return url.toString();
};

export const testValues = testEnvironment;

// Starts the app on its own database. Returns { api, base, db, close }
// (`base` is the server URL, for requests the JSON client cannot send).
export const startTestServer = async (suffix) => {
  Object.assign(process.env, testEnvironment);
  const uri = databaseUri(suffix);
  // Importing the app registers every model.
  const { createApp } = await import("../app.js");
  await mongoose.connect(uri, { autoIndex: false });
  await mongoose.connection.db.dropDatabase();
  // Build indexes (unique emails, partial indexes) before the first request.
  for (const model of Object.values(mongoose.models)) await model.createIndexes();
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    api: createClient(base),
    base,
    db: mongoose.connection.db,
    close: async () => {
      server.close();
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    },
  };
};

// Small fetch wrapper: JSON in and out, role token headers.
export const createClient = (base) => {
  const request = async (method, path, { body, headers = {} } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: response.status, body: json, headers: response.headers };
  };
  return {
    get: (path, options) => request("GET", path, options),
    post: (path, body, options = {}) => request("POST", path, { ...options, body }),
  };
};

// Fire-and-forget work (notifications, audit) finishes shortly after a reply.
export const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

// A future d_m_yyyy slot date (and ISO day) in Asia/Karachi, `days` ahead.
export const futureSlot = (days = 3) => {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .split("-")
    .map(Number);
  return { slotDate: `${day}_${month}_${year}`, isoDay: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
};
