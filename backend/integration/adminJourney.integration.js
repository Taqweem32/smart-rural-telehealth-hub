import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { integrationSkipReason, settle, startTestServer, testValues } from "./harness.js";

// Phase 8B: the first administrator through the real HTTP API: bootstrap,
// forced password change, permissions per role, audit trail.
const skip = integrationSkipReason || false;
let api;
let close;
const bootstrap = { email: testValues.ADMIN_EMAIL, password: testValues.ADMIN_PASSWORD };
const newSuperPassword = "Super-Admin-Changed-1";
const viewer = { name: "Viewer Admin", email: "viewer@integration.test", password: "Viewer-Initial-Pass-1", role: "viewer" };
const state = {};

before(async () => {
  if (skip) return;
  ({ api, close } = await startTestServer("admin"));
});

after(async () => {
  if (close) await close();
});

test("the first sign-in creates the super admin, who must change the password", { skip }, async () => {
  const login = await api.post("/api/admin/login", bootstrap);
  assert.equal(login.body.success, true, login.body.message);
  assert.equal(login.body.mustChangePassword, true);
  state.superToken = login.body.token;
  const headers = { atoken: state.superToken };

  const me = await api.get("/api/admin/me", { headers });
  assert.equal(me.status, 200);
  assert.equal(me.body.admin.role, "super_admin");

  const blocked = await api.get("/api/admin/dashboard", { headers });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, "PASSWORD_CHANGE_REQUIRED");
});

test("admin passwords need 12+ characters; changing unlocks the portal", { skip }, async () => {
  const headers = { atoken: state.superToken };
  const tooShort = await api.post(
    "/api/admin/change-password",
    { currentPassword: bootstrap.password, newPassword: "Short-Pass1" },
    { headers }
  );
  assert.equal(tooShort.body.success, false);

  const wrongCurrent = await api.post(
    "/api/admin/change-password",
    { currentPassword: "not-the-password", newPassword: newSuperPassword },
    { headers }
  );
  assert.equal(wrongCurrent.body.success, false);
  assert.equal(wrongCurrent.body.message, "Your current password is incorrect");

  const changed = await api.post(
    "/api/admin/change-password",
    { currentPassword: bootstrap.password, newPassword: newSuperPassword },
    { headers }
  );
  assert.equal(changed.body.success, true, changed.body.message);

  const dashboard = await api.get("/api/admin/dashboard", { headers });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.success, true);

  const analytics = await api.get("/api/admin/analytics", { headers });
  assert.equal(analytics.status, 200);
  assert.equal(analytics.body.success, true);

  const badRange = await api.get("/api/admin/analytics?from=2026-01-10&to=2026-01-01", { headers });
  assert.equal(badRange.status, 400);
});

test("the environment password stops working once an admin exists", { skip }, async () => {
  const again = await api.post("/api/admin/login", bootstrap);
  assert.equal(again.body.success, false);
  const other = await api.post("/api/admin/login", { email: "someone.else@integration.test", password: bootstrap.password });
  assert.equal(other.body.success, false);
});

test("a viewer admin must change the password and can only read", { skip }, async () => {
  const created = await api.post("/api/admin/admins", viewer, { headers: { atoken: state.superToken } });
  assert.equal(created.status, 201, created.body.message);

  const duplicate = await api.post("/api/admin/admins", viewer, { headers: { atoken: state.superToken } });
  assert.equal(duplicate.status, 409);

  const login = await api.post("/api/admin/login", { email: viewer.email, password: viewer.password });
  assert.equal(login.body.mustChangePassword, true);
  const headers = { atoken: login.body.token };
  const changed = await api.post(
    "/api/admin/change-password",
    { currentPassword: viewer.password, newPassword: "Viewer-Changed-Pass-1" },
    { headers }
  );
  assert.equal(changed.body.success, true, changed.body.message);

  const analytics = await api.get("/api/admin/analytics", { headers });
  assert.equal(analytics.status, 200);

  const createAdmin = await api.post(
    "/api/admin/admins",
    { ...viewer, email: "second@integration.test", role: "super_admin" },
    { headers }
  );
  assert.equal(createAdmin.status, 403);
  assert.equal(createAdmin.body.code, "FORBIDDEN");

  const audit = await api.get("/api/admin/audit-logs", { headers });
  assert.equal(audit.status, 403);
});

test("the audit trail records the actions without passwords", { skip }, async () => {
  await settle();
  const audit = await api.get("/api/admin/audit-logs?limit=100", { headers: { atoken: state.superToken } });
  assert.equal(audit.body.success, true);
  const actions = audit.body.entries.map((entry) => entry.action);
  for (const action of ["admin.bootstrap", "auth.login", "auth.password-change"]) {
    assert.ok(actions.includes(action), `missing ${action}`);
  }
  const text = JSON.stringify(audit.body.entries);
  for (const secret of [bootstrap.password, newSuperPassword, viewer.password, "Viewer-Changed-Pass-1"]) {
    assert.equal(text.includes(secret), false);
  }
});

test("signing out ends the admin session", { skip }, async () => {
  const headers = { atoken: state.superToken };
  const out = await api.post("/api/admin/logout", {}, { headers });
  assert.equal(out.body.success, true);
  const after = await api.get("/api/admin/me", { headers });
  assert.equal(after.status, 401);
});
