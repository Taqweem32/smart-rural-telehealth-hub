import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { createApp } from "../app.js";
import auditLogModel from "../model/auditLogModel.js";
import sessionModel from "../model/sessionModel.js";
import { recordAudit } from "../utils/audit.js";
import {
  changeOwnPassword,
  maxPasswordBytes,
  passwordChangeBlocked,
  passwordProblem,
} from "../utils/passwords.js";
import { verifyAccessToken } from "../utils/sessions.js";
import { configurationFindings, checkConfiguration } from "../config/startupChecks.js";
import { createEventLimiter } from "../socket/meetingSocket.js";
import { passwordChangeBody } from "../validation/schemas.js";
import { labStaffCreateBody } from "../validation/schemas.js";
import authUser from "../middleware/authUser.js";
import authDoctor from "../middleware/authDoctor.js";
import authAdmin from "../middleware/authAdmin.js";
import authHubStaff from "../middleware/authHubStaff.js";
import authLabStaff from "../middleware/authLabStaff.js";
import authPharmacyStaff from "../middleware/authPharmacyStaff.js";
import userRouter from "../routes/userRoute.js";
import doctorRouter from "../routes/doctorRoute.js";
import adminRouter from "../routes/adminRoute.js";
import hubStaffRouter from "../routes/hubStaffRoute.js";
import labStaffRouter from "../routes/labStaffRoute.js";
import pharmacyStaffRouter from "../routes/pharmacyStaffRoute.js";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  try {
    await run();
  } finally {
    for (const [target, key, value] of originals) target[key] = value;
  }
};

test("password policy: role minimums and the 72-byte bcrypt limit", () => {
  assert.equal(passwordProblem(undefined), "Please Fill All Fields");
  assert.equal(passwordProblem("short"), "Password should be at least 8 characters long");
  assert.equal(passwordProblem("eight888"), "");
  assert.equal(passwordProblem("eleven-char", "admin"), "Administrator passwords must be at least 12 characters long");
  assert.equal(passwordProblem("twelve-chars", "admin"), "");
  assert.equal(passwordProblem("        "), "Password should be at least 8 characters long");
  assert.equal(passwordProblem("a".repeat(maxPasswordBytes)), "");
  assert.equal(passwordProblem("a".repeat(maxPasswordBytes + 1)), "Password is too long");
  // 30 Urdu letters are 60 bytes; 40 are 80 bytes (over the limit).
  assert.equal(passwordProblem("پ".repeat(30)), "");
  assert.equal(passwordProblem("پ".repeat(40)), "Password is too long");

  assert.equal(labStaffCreateBody.safeParse({ providerId: "65f5000000000000000000c1", name: "A", email: "a@b.pk", password: "پ".repeat(40) }).success, false);
  assert.equal(passwordChangeBody.safeParse({ currentPassword: "x", newPassword: "y" }).success, true);
  assert.equal(passwordChangeBody.safeParse({ currentPassword: "", newPassword: "y" }).success, false);
  assert.equal(passwordChangeBody.safeParse({ currentPassword: "x", newPassword: { $ne: "" } }).success, false);
});

const fakeModel = (account) => {
  const model = { updates: [] };
  model.findById = (id) => ({
    select: async () => (String(id) === String(account._id) ? account : null),
  });
  model.findOneAndUpdate = async (filter, update) => {
    model.updates.push({ filter, update });
    return model.guardFails ? null : { ...account };
  };
  return model;
};

test("changing a password checks the current one, is guarded, and ends other sessions", async () => {
  const oldHash = await bcrypt.hash("old-password-1", 4);
  const account = { _id: "staff-1", password: oldHash };
  const sessionUpdates = [];
  const audits = [];
  const originalAllow = recordAudit.allowWithoutConnection;
  recordAudit.allowWithoutConnection = true;
  await withStubs(
    [
      [sessionModel, "updateMany", async (filter, update) => sessionUpdates.push({ filter, update })],
      [auditLogModel, "create", async (entry) => audits.push(entry)],
    ],
    async () => {
      const model = fakeModel(account);
      const req = { sessionId: "current-session", headers: {} };
      const call = (currentPassword, newPassword) =>
        changeOwnPassword({ req, model, role: "lab-staff", subjectId: "staff-1", currentPassword, newPassword });

      const wrong = await call("not-it", "new-password-1");
      assert.equal(wrong.status, 400);
      assert.equal(wrong.body.message, "Your current password is incorrect");
      assert.equal(model.updates.length, 0);

      const same = await call("old-password-1", "old-password-1");
      assert.equal(same.body.message, "Choose a new password that is different from the current one");

      const weak = await call("old-password-1", "short");
      assert.equal(weak.body.message, "Password should be at least 8 characters long");
      assert.equal(model.updates.length, 0);

      const ok = await call("old-password-1", "new-password-1");
      assert.equal(ok.status, 200);
      assert.equal(ok.body.message, "Password changed. Other devices were signed out.");
      const [{ filter, update }] = model.updates;
      assert.deepEqual(filter, { _id: "staff-1", password: oldHash });
      assert.equal(await bcrypt.compare("new-password-1", update.$set.password), true);
      assert.ok(update.$set.passwordChangedAt instanceof Date);
      assert.deepEqual(update.$unset, { mustChangePassword: 1 });
      assert.deepEqual(sessionUpdates[0].filter, {
        role: "lab-staff",
        subjectId: "staff-1",
        revokedAt: { $exists: false },
        sessionId: { $ne: "current-session" },
      });

      model.guardFails = true;
      const raced = await call("old-password-1", "another-password-2");
      assert.equal(raced.status, 409);

      const missing = await changeOwnPassword({ req, model, role: "lab-staff", subjectId: "nobody", currentPassword: "x", newPassword: "y" });
      assert.equal(missing.status, 404);
    }
  );
  recordAudit.allowWithoutConnection = originalAllow;
  await new Promise((resolve) => setImmediate(resolve));
  const actions = audits.map((entry) => `${entry.action}:${entry.outcome}`);
  assert.ok(actions.includes("auth.password-change:failure"));
  assert.ok(actions.includes("auth.password-change:success"));
  // Audit entries never carry passwords or hashes.
  const text = JSON.stringify(audits);
  for (const secret of ["old-password-1", "new-password-1", oldHash]) assert.equal(text.includes(secret), false);
});

test("accounts that must change their password can only reach change-password, logout and me", () => {
  const blocked = (url, account = { mustChangePassword: true }) => {
    const res = createResponse();
    return { result: passwordChangeBlocked({ originalUrl: url }, res, account), res };
  };
  assert.equal(blocked("/api/lab-staff/change-password").result, false);
  assert.equal(blocked("/api/admin/logout").result, false);
  assert.equal(blocked("/api/admin/me?x=1").result, false);
  assert.equal(blocked("/api/lab-staff/orders", { mustChangePassword: false }).result, false);
  assert.equal(blocked("/api/lab-staff/orders", null).result, false);
  const { result, res } = blocked("/api/lab-staff/orders");
  assert.equal(result, true);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    success: false,
    code: "PASSWORD_CHANGE_REQUIRED",
    message: "Change your password to continue",
  });
  // A path that merely contains an allowed word is still blocked.
  assert.equal(blocked("/api/admin/me/../dashboard").result, true);
});

test("every role has a change-password route behind its own authentication and validation", () => {
  const routers = [
    [userRouter, authUser],
    [doctorRouter, authDoctor],
    [adminRouter, authAdmin],
    [hubStaffRouter, authHubStaff],
    [labStaffRouter, authLabStaff],
    [pharmacyStaffRouter, authPharmacyStaff],
  ];
  for (const [router, auth] of routers) {
    const layer = router.stack.find((item) => item.route?.path === "/change-password");
    assert.ok(layer, "change-password route missing");
    assert.equal(layer.route.methods.post, true);
    const handlers = layer.route.stack.map((item) => item.handle);
    assert.equal(handlers[0], auth);
    assert.equal(handlers.length, 3);
  }
});

test("tokens are accepted only when signed with HS256 and the server secret", () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-that-is-long-enough-123456";
  try {
    const good = jwt.sign({ id: "u1", role: "patient" }, process.env.JWT_SECRET);
    assert.equal(verifyAccessToken(good).id, "u1");
    const otherAlgorithm = jwt.sign({ id: "u1" }, process.env.JWT_SECRET, { algorithm: "HS512" });
    assert.throws(() => verifyAccessToken(otherAlgorithm), /invalid algorithm/);
    const unsigned = jwt.sign({ id: "u1" }, null, { algorithm: "none" });
    assert.throws(() => verifyAccessToken(unsigned));
    const wrongSecret = jwt.sign({ id: "u1" }, "another-secret");
    assert.throws(() => verifyAccessToken(wrongSecret), /invalid signature/);
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

test("API responses are never cached and do not reveal the framework", async () => {
  const server = createApp().listen(0);
  await once(server, "listening");
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/admin/me`);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const body = await response.json();
    assert.equal(body.code, "AUTH_REQUIRED");

    const removed = await fetch(`http://127.0.0.1:${port}/api/user/payment/easypaisa/demo`, { method: "POST" });
    assert.equal(removed.status, 404);
  } finally {
    server.close();
  }
});

test("start-up configuration: unsafe production settings stop the server", () => {
  const safe = {
    NODE_ENV: "production",
    JWT_SECRET: "x".repeat(40),
    MONGODB_URI: "mongodb://db/hms",
    CLIENT_ORIGINS: "https://app.example.pk",
  };
  assert.deepEqual(configurationFindings(safe), { errors: [], warnings: [] });

  const weak = configurationFindings({ ...safe, JWT_SECRET: "short-secret", CLIENT_ORIGINS: "" });
  assert.deepEqual(weak.errors, ["JWT_SECRET is shorter than 32 characters", "CLIENT_ORIGINS is not set"]);

  const risky = configurationFindings({ ...safe, PAYMENT_MODE: "demo", ACCEPT_LEGACY_TOKENS: "true", ADMIN_PASSWORD: "p" });
  assert.equal(risky.errors.length, 0);
  assert.equal(risky.warnings.length, 3);

  const development = configurationFindings({ NODE_ENV: "development", JWT_SECRET: "short-secret", MONGODB_URI: "mongodb://localhost/hms" });
  assert.deepEqual(development.errors, []);
  assert.deepEqual(development.warnings, ["JWT_SECRET is shorter than 32 characters"]);
  assert.deepEqual(configurationFindings({}).errors, ["JWT_SECRET is not set", "MONGODB_URI is not set"]);

  const printed = [];
  const log = { warn: (line) => printed.push(line), error: (line) => printed.push(line) };
  assert.equal(checkConfiguration({ ...safe, JWT_SECRET: "short-secret-value" }, log), false);
  assert.equal(printed.join(" ").includes("short-secret-value"), false);
  assert.equal(checkConfiguration(safe, log), true);
});

test("meeting socket event limiter allows bursts and stops floods", () => {
  let now = 0;
  const allow = createEventLimiter({ max: 3, windowMs: 1000 }, () => now);
  assert.deepEqual([allow(), allow(), allow(), allow()], [true, true, true, false]);
  now = 999;
  assert.equal(allow(), false);
  now = 1000;
  assert.equal(allow(), true);
});
