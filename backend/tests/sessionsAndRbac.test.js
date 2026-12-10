import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import sessionModel from "../model/sessionModel.js";
import adminModel from "../model/adminModel.js";
import userModel from "../model/userModel.js";
import auditLogModel from "../model/auditLogModel.js";
import authAdmin, { requirePermission } from "../middleware/authAdmin.js";
import authUser from "../middleware/authUser.js";
import {
  loginAdmin,
  logoutAdmin,
  updateAdmin,
} from "../controllers/adminAccountController.js";
import { loginUser, logoutUser } from "../controllers/userController.js";
import { recordAudit } from "../utils/audit.js";
import adminRouter from "../routes/adminRoute.js";
import userRouter from "../routes/userRoute.js";
import doctorRouter from "../routes/doctorRoute.js";
import hubStaffRouter from "../routes/hubStaffRoute.js";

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

// A Mongoose-like query result that can be awaited directly or via .lean().
const query = (value) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});

const env = {
  JWT_SECRET: "sessions-rbac-test",
  ADMIN_EMAIL: "Root@Example.pk",
  ADMIN_PASSWORD: "bootstrap-password-123",
  NODE_ENV: "development",
  ACCEPT_LEGACY_TOKENS: undefined,
};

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

// In-memory stand-ins for the session, admin and audit collections.
const installStores = (t) => {
  const sessions = new Map();
  const admins = new Map();
  const audits = [];
  const originals = {
    sessionCreate: sessionModel.create,
    sessionFindOne: sessionModel.findOne,
    sessionUpdateOne: sessionModel.updateOne,
    sessionUpdateMany: sessionModel.updateMany,
    adminFindOne: adminModel.findOne,
    adminExists: adminModel.exists,
    adminCreate: adminModel.create,
    adminUpdateOne: adminModel.updateOne,
    adminFindById: adminModel.findById,
    adminFindByIdAndUpdate: adminModel.findByIdAndUpdate,
    adminCountDocuments: adminModel.countDocuments,
    auditCreate: auditLogModel.create,
    allowAudit: recordAudit.allowWithoutConnection,
  };
  sessionModel.create = async (doc) => {
    sessions.set(doc.sessionId, { ...doc });
    return doc;
  };
  sessionModel.findOne = ({ sessionId }) => query(sessions.get(sessionId) || null);
  sessionModel.updateOne = async ({ sessionId }, { $set }) => {
    const session = sessions.get(sessionId);
    if (session && !session.revokedAt) Object.assign(session, $set);
  };
  sessionModel.updateMany = async ({ role, subjectId }, { $set }) => {
    for (const session of sessions.values()) {
      if (session.role === role && session.subjectId === subjectId && !session.revokedAt) {
        Object.assign(session, $set);
      }
    }
  };
  const matches = (admin, filter) =>
    Object.entries(filter).every(([key, value]) => String(admin[key]) === String(value));
  adminModel.findOne = (filter) =>
    query([...admins.values()].find((admin) => matches(admin, filter)) || null);
  adminModel.exists = async () => (admins.size ? { _id: "x" } : null);
  adminModel.create = async (doc) => {
    if ([...admins.values()].some((admin) => admin.email === doc.email)) {
      const error = new Error("duplicate");
      error.code = 11000;
      throw error;
    }
    const admin = { _id: `admin-${admins.size + 1}`, active: true, ...doc };
    admins.set(admin._id, admin);
    return admin;
  };
  adminModel.updateOne = async () => ({});
  adminModel.findById = (id) => query(admins.get(id) || null);
  adminModel.findByIdAndUpdate = (id, update) => {
    const admin = admins.get(id);
    if (admin) Object.assign(admin, update);
    return query(admin || null);
  };
  adminModel.countDocuments = async (filter) =>
    [...admins.values()].filter((admin) => matches(admin, filter)).length;
  auditLogModel.create = async (entry) => {
    audits.push(entry);
    return entry;
  };
  recordAudit.allowWithoutConnection = true;
  t.after(() => {
    sessionModel.create = originals.sessionCreate;
    sessionModel.findOne = originals.sessionFindOne;
    sessionModel.updateOne = originals.sessionUpdateOne;
    sessionModel.updateMany = originals.sessionUpdateMany;
    adminModel.findOne = originals.adminFindOne;
    adminModel.exists = originals.adminExists;
    adminModel.create = originals.adminCreate;
    adminModel.updateOne = originals.adminUpdateOne;
    adminModel.findById = originals.adminFindById;
    adminModel.findByIdAndUpdate = originals.adminFindByIdAndUpdate;
    adminModel.countDocuments = originals.adminCountDocuments;
    auditLogModel.create = originals.auditCreate;
    recordAudit.allowWithoutConnection = originals.allowAudit;
  });
  return { sessions, admins, audits };
};

const run = async (middleware, req) => {
  const res = createResponse();
  let nextCalled = false;
  await middleware(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
};

const login = async (body) => {
  const res = createResponse();
  await loginAdmin({ body, headers: {} }, res);
  return res;
};

test("first admin sign-in with environment credentials creates a super admin with a session token", async (t) => {
  const { sessions, admins, audits } = installStores(t);
  await withEnv(env, async () => {
    const response = await login({
      email: "root@example.pk",
      password: env.ADMIN_PASSWORD,
    });
    assert.equal(response.body.success, true);
    const claims = jwt.decode(response.body.token);
    assert.equal(claims.role, "admin");
    assert.equal(claims.adminRole, "super_admin");
    assert.ok(claims.sid);
    assert.equal(claims.exp - claims.iat, 8 * 60 * 60);
    const payload = JSON.stringify(claims);
    assert.ok(!payload.includes(env.ADMIN_PASSWORD));
    assert.ok(!payload.toLowerCase().includes("root@example.pk"));

    const [admin] = admins.values();
    assert.equal(admin.role, "super_admin");
    assert.equal(admin.email, "root@example.pk");
    assert.equal(await bcrypt.compare(env.ADMIN_PASSWORD, admin.password), true);
    assert.equal(sessions.get(claims.sid).role, "admin");
    assert.ok(audits.some((entry) => entry.action === "admin.bootstrap"));
  });
});

test("admin sessions are checked on every request and end on logout", async (t) => {
  installStores(t);
  await withEnv(env, async () => {
    const { body } = await login({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    // Phase 8A: the environment password must be replaced first; only
    // /me, /logout and /change-password work until then.
    assert.equal(body.mustChangePassword, true);
    const blocked = await run(authAdmin, { headers: { atoken: body.token }, originalUrl: "/api/admin/dashboard" });
    assert.equal(blocked.nextCalled, false);
    assert.equal(blocked.res.statusCode, 403);
    assert.equal(blocked.res.body.code, "PASSWORD_CHANGE_REQUIRED");
    const req = { headers: { atoken: body.token }, originalUrl: "/api/admin/me" };
    const first = await run(authAdmin, req);
    assert.equal(first.nextCalled, true);
    assert.equal(req.admin.role, "super_admin");
    assert.ok(req.admin.permissions.includes("admins:manage"));

    await logoutAdmin(req, createResponse());
    const afterLogout = await run(authAdmin, { headers: { atoken: body.token } });
    assert.equal(afterLogout.nextCalled, false);
    assert.equal(afterLogout.res.statusCode, 401);
    assert.equal(afterLogout.res.body.code, "SESSION_EXPIRED");
  });
});

test("environment credentials stop working once an admin account exists", async (t) => {
  const { admins } = installStores(t);
  await withEnv(env, async () => {
    admins.set("admin-9", {
      _id: "admin-9",
      email: "ops@example.pk",
      password: await bcrypt.hash("ops-password-123", 4),
      role: "admin",
      active: true,
    });
    const viaEnv = await login({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    assert.equal(viaEnv.body.success, false);
    assert.equal(admins.size, 1);

    const viaAccount = await login({ email: "OPS@example.pk", password: "ops-password-123" });
    assert.equal(viaAccount.body.success, true);

    admins.get("admin-9").active = false;
    const inactive = await login({ email: "ops@example.pk", password: "ops-password-123" });
    assert.equal(inactive.body.success, false);
  });
});

test("admin middleware rejects legacy credential tokens and other roles", async (t) => {
  installStores(t);
  await withEnv(env, async () => {
    const tokens = [
      jwt.sign(env.ADMIN_EMAIL + env.ADMIN_PASSWORD, env.JWT_SECRET),
      jwt.sign({ role: "admin", credential: "fingerprint" }, env.JWT_SECRET),
      jwt.sign({ id: "user-1", role: "patient", sid: "s" }, env.JWT_SECRET),
    ];
    for (const atoken of tokens) {
      const result = await run(authAdmin, { headers: { atoken } });
      assert.equal(result.nextCalled, false);
      assert.equal(result.res.statusCode, 401);
    }
  });
});

test("permissions restrict viewers to read-only actions", async (t) => {
  const { audits } = installStores(t);
  const viewer = { admin: { id: "admin-2", role: "viewer", permissions: ["doctors:read"] } };
  assert.equal((await run(requirePermission("doctors:read"), viewer)).nextCalled, true);
  const denied = await run(requirePermission("doctors:write"), {
    ...viewer,
    originalUrl: "/api/admin/delete-doctor",
  });
  assert.equal(denied.nextCalled, false);
  assert.equal(denied.res.statusCode, 403);
  assert.equal(denied.res.body.code, "FORBIDDEN");
  assert.ok(audits.some((entry) => entry.action === "authz.denied" && entry.outcome === "denied"));
});

test("every admin route except login requires authentication and a permission", () => {
  for (const layer of adminRouter.stack) {
    const { path, stack } = layer.route;
    const handlers = stack.map((item) => item.handle);
    if (path === "/login") continue;
    assert.equal(handlers[0], authAdmin, `${path} is not authenticated`);
    // Self-service routes act only on the signed-in administrator's own account.
    if (!["/logout", "/me", "/change-password"].includes(path)) {
      assert.equal(handlers[1].name, "", `${path} has no permission guard`);
      assert.ok(handlers.length >= 3, `${path} has no permission guard`);
    }
  }
  for (const router of [userRouter, doctorRouter, hubStaffRouter]) {
    assert.ok(router.stack.some((layer) => layer.route?.path === "/logout"));
  }
});

test("administrators cannot lock themselves out or remove the last super admin", async (t) => {
  const { admins, sessions } = installStores(t);
  admins.set("admin-1", { _id: "admin-1", email: "a@x.pk", role: "super_admin", active: true });
  admins.set("admin-2", { _id: "admin-2", email: "b@x.pk", role: "admin", active: true });
  sessions.set("s2", { sessionId: "s2", role: "admin", subjectId: "admin-2" });
  const actor = { admin: { id: "admin-2", role: "super_admin" }, headers: {} };

  const self = createResponse();
  await updateAdmin({ ...actor, body: { adminId: "admin-2", active: false } }, self);
  assert.equal(self.statusCode, 400);

  const lastSuper = createResponse();
  await updateAdmin({ ...actor, body: { adminId: "admin-1", role: "viewer" } }, lastSuper);
  assert.equal(lastSuper.statusCode, 400);
  assert.match(lastSuper.body.message, /At least one active super administrator/);

  const other = createResponse();
  await updateAdmin(
    { admin: { id: "admin-1", role: "super_admin" }, headers: {}, body: { adminId: "admin-2", role: "viewer" } },
    other
  );
  assert.equal(other.body.success, true);
  assert.equal(admins.get("admin-2").role, "viewer");
  assert.ok(sessions.get("s2").revokedAt, "privilege change must end existing sessions");
});

test("patient sessions expire, can be revoked, and failed sign-ins are audited without secrets", async (t) => {
  const { sessions, audits } = installStores(t);
  const originalFindOne = userModel.findOne;
  const passwordHash = await bcrypt.hash("patient-password", 4);
  userModel.findOne = async ({ email }) =>
    email === "patient@example.pk" ? { _id: "user-1", password: passwordHash } : null;
  t.after(() => {
    userModel.findOne = originalFindOne;
  });

  await withEnv(env, async () => {
    const wrong = createResponse();
    await loginUser({ body: { email: "patient@example.pk", password: "nope" }, headers: {} }, wrong);
    const unknown = createResponse();
    await loginUser({ body: { email: "ghost@example.pk", password: "nope" }, headers: {} }, unknown);
    // Same message either way: sign-in cannot reveal which emails exist.
    assert.equal(wrong.body.message, "Invalid Credentials");
    assert.equal(unknown.body.message, "Invalid Credentials");
    const failures = audits.filter((entry) => entry.outcome === "failure");
    assert.equal(failures.length, 2);
    assert.ok(!JSON.stringify(failures).includes("nope"));

    const ok = createResponse();
    await loginUser({ body: { email: "patient@example.pk", password: "patient-password" }, headers: {} }, ok);
    const claims = jwt.decode(ok.body.token);
    assert.equal(claims.exp - claims.iat, 7 * 24 * 60 * 60);

    const req = { headers: { token: ok.body.token }, body: {} };
    assert.equal((await run(authUser, req)).nextCalled, true);
    await logoutUser(req, createResponse());
    const revoked = await run(authUser, { headers: { token: ok.body.token }, body: {} });
    assert.equal(revoked.nextCalled, false);
    assert.equal(revoked.res.body.code, "SESSION_EXPIRED");

    // A session belonging to another role cannot back a patient token.
    sessions.set("doctor-session", {
      sessionId: "doctor-session",
      role: "doctor",
      subjectId: "user-1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const crossRole = jwt.sign({ id: "user-1", role: "patient", sid: "doctor-session" }, env.JWT_SECRET);
    assert.equal((await run(authUser, { headers: { token: crossRole }, body: {} })).nextCalled, false);
  });
});

test("tokens issued before sessions are refused in production unless explicitly allowed", async (t) => {
  installStores(t);
  const legacy = jwt.sign({ id: "user-1", role: "patient" }, env.JWT_SECRET);
  await withEnv({ ...env, NODE_ENV: "development" }, async () => {
    assert.equal((await run(authUser, { headers: { token: legacy }, body: {} })).nextCalled, true);
  });
  await withEnv({ ...env, NODE_ENV: "production" }, async () => {
    const refused = await run(authUser, { headers: { token: legacy }, body: {} });
    assert.equal(refused.nextCalled, false);
    assert.equal(refused.res.statusCode, 401);
    assert.equal(refused.res.body.code, "SESSION_EXPIRED");
  });
  await withEnv({ ...env, NODE_ENV: "production", ACCEPT_LEGACY_TOKENS: "true" }, async () => {
    assert.equal((await run(authUser, { headers: { token: legacy }, body: {} })).nextCalled, true);
  });
});
