import test from "node:test";
import assert from "node:assert/strict";
import accountModel from "../model/accountModel.js";
import auditLogModel from "../model/auditLogModel.js";
import {
  accountRegistry,
  activeStatus,
  doctorAccountStatus,
  findAccountsByEmail,
  syncAccount,
} from "../utils/accounts.js";
import { recordAudit } from "../utils/audit.js";
import { lookupAccounts } from "../controllers/adminAccountController.js";
import { validate } from "../middleware/validate.js";
import { accountLookupQuery } from "../validation/schemas.js";
import * as migration from "../migrations/20261125000000-accounts-registry.js";

const withRegistry = async (stubs, run) => {
  const originals = {
    isAvailable: accountRegistry.isAvailable,
    updateOne: accountModel.updateOne,
    find: accountModel.find,
  };
  accountRegistry.isAvailable = () => true;
  Object.assign(accountModel, stubs);
  try {
    await run();
  } finally {
    accountRegistry.isAvailable = originals.isAvailable;
    accountModel.updateOne = originals.updateOne;
    accountModel.find = originals.find;
  }
};

test("account status follows doctor approval and active flags", () => {
  assert.equal(doctorAccountStatus("pending"), "pending");
  assert.equal(doctorAccountStatus("rejected"), "disabled");
  assert.equal(doctorAccountStatus("approved"), "active");
  // Legacy doctors without approvalStatus count as approved.
  assert.equal(doctorAccountStatus(undefined), "active");
  assert.equal(activeStatus(false), "disabled");
  assert.equal(activeStatus(true), "active");
  assert.equal(activeStatus(undefined), "active");
});

test("syncAccount upserts by role and id, and status-only changes never create entries", async () => {
  const calls = [];
  await withRegistry(
    { updateOne: async (...args) => calls.push(args) },
    async () => {
      await syncAccount({
        role: "patient",
        subjectId: { toString: () => "u1" },
        email: "  Asha@Example.PK ",
        status: "active",
        signedIn: true,
      });
      await syncAccount({ role: "doctor", subjectId: "d1", status: "disabled" });
    }
  );
  const [filter, update, options] = calls[0];
  assert.deepEqual(filter, { role: "patient", subjectId: "u1" });
  assert.equal(update.$set.email, "asha@example.pk");
  assert.equal(update.$set.status, "active");
  assert.ok(update.$set.lastLoginAt instanceof Date);
  assert.deepEqual(options, { upsert: true });
  // No password or profile data is ever written.
  assert.deepEqual(Object.keys(update.$set).sort(), ["email", "lastLoginAt", "status"]);

  assert.deepEqual(calls[1], [{ role: "doctor", subjectId: "d1" }, { $set: { status: "disabled" } }]);
});

test("registry failures never break the request, and it is skipped without a database", async () => {
  const errors = [];
  const originalError = console.error;
  console.error = (error) => errors.push(error);
  try {
    await withRegistry(
      {
        updateOne: async () => {
          throw new Error("write failed");
        },
      },
      async () => {
        await assert.doesNotReject(
          syncAccount({ role: "admin", subjectId: "a1", email: "a@b.pk", status: "active" })
        );
      }
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(errors.length, 1);

  let called = false;
  const originalUpdate = accountModel.updateOne;
  accountModel.updateOne = async () => {
    called = true;
  };
  try {
    // accountRegistry.isAvailable() is false here: no database in tests.
    await syncAccount({ role: "admin", subjectId: "a1", email: "a@b.pk", status: "active" });
  } finally {
    accountModel.updateOne = originalUpdate;
  }
  assert.equal(called, false);
});

test("admin account lookup validates the email and returns no passwords", async () => {
  const middleware = validate({ query: accountLookupQuery });
  let status;
  let body;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json(value) {
      body = value;
      return this;
    },
  };
  let nextCalled = false;
  middleware({ query: { email: "not-an-email" } }, res, () => (nextCalled = true));
  assert.equal(nextCalled, false);
  assert.equal(status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, "Please Enter a valid Email");
  assert.deepEqual(body.fields, [{ path: "email", message: "Please Enter a valid Email" }]);

  middleware({ query: { email: { $ne: "" } } }, res, () => (nextCalled = true));
  assert.equal(nextCalled, false, "operator objects are rejected");

  const req = { query: { email: " Asha@Example.PK " }, admin: { id: "admin-1" }, headers: {} };
  middleware(req, res, () => (nextCalled = true));
  assert.equal(nextCalled, true);
  assert.deepEqual(req.validQuery, { email: "asha@example.pk" });

  let searched;
  const audits = [];
  const originalCreate = auditLogModel.create;
  recordAudit.allowWithoutConnection = true;
  auditLogModel.create = async (entry) => audits.push(entry);
  try {
    await withRegistry(
      {
        find: (filter) => {
          searched = filter;
          const rows = [
            {
              role: "patient",
              subjectId: "u1",
              email: "asha@example.pk",
              status: "active",
              password: "never-returned",
            },
          ];
          const chain = {
            select: () => chain,
            sort: () => chain,
            lean: async () => rows,
          };
          return chain;
        },
      },
      async () => {
        body = undefined;
        await lookupAccounts(req, res);
      }
    );
  } finally {
    auditLogModel.create = originalCreate;
    recordAudit.allowWithoutConnection = false;
  }
  assert.deepEqual(searched, { email: "asha@example.pk" });
  assert.equal(body.success, true);
  assert.deepEqual(body.accounts, [
    {
      role: "patient",
      subjectId: "u1",
      email: "asha@example.pk",
      status: "active",
      lastLoginAt: null,
      createdAt: null,
    },
  ]);
  assert.equal(audits[0].action, "accounts.lookup");
  assert.deepEqual(audits[0].details, { results: 1 });
  assert.equal(typeof findAccountsByEmail, "function");
});

test("accounts migration backfills every role without touching source data", async () => {
  const sourceDocs = {
    users: [{ _id: "u1", email: "Asha@Example.pk", createdAt: new Date("2025-01-01") }],
    doctors: [
      { _id: "d1", email: "doc@example.pk", approvalStatus: "pending" },
      { _id: "d2", email: "legacy@example.pk" },
      { _id: "d3", email: "asha@example.pk", approvalStatus: "rejected" },
    ],
    admins: [{ _id: "a1", email: "admin@example.pk", active: false }],
    hubstaffs: [{ _id: "h1", email: "nurse@example.pk", active: true }],
  };
  const writes = [];
  const indexes = [];
  const projections = [];
  const db = {
    collection: (name) => {
      if (name === "accounts") {
        return {
          createIndex: async (keys, options) => indexes.push([keys, options]),
          bulkWrite: async (ops) => writes.push(...ops),
          aggregate: () => ({ toArray: async () => [{ emails: 1 }] }),
        };
      }
      return {
        find: (filter, options) => {
          projections.push(options.projection);
          return (async function* () {
            yield* sourceDocs[name];
          })();
        },
        // Any write to a source collection fails the test.
        updateOne: () => assert.fail(`wrote to ${name}`),
        updateMany: () => assert.fail(`wrote to ${name}`),
        bulkWrite: () => assert.fail(`wrote to ${name}`),
      };
    },
  };
  const logs = [];
  const originalLog = console.log;
  console.log = (line) => logs.push(line);
  try {
    await migration.up(db);
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(indexes, [
    [{ role: 1, subjectId: 1 }, { unique: true }],
    [{ email: 1 }, undefined],
  ]);
  const summary = writes.map(({ updateOne }) => [
    updateOne.filter.role,
    updateOne.filter.subjectId,
    updateOne.update.$set.email,
    updateOne.update.$set.status,
  ]);
  assert.deepEqual(summary, [
    ["patient", "u1", "asha@example.pk", "active"],
    ["doctor", "d1", "doc@example.pk", "pending"],
    ["doctor", "d2", "legacy@example.pk", "active"],
    ["doctor", "d3", "asha@example.pk", "disabled"],
    ["admin", "a1", "admin@example.pk", "disabled"],
    ["hub-staff", "h1", "nurse@example.pk", "active"],
  ]);
  for (const { updateOne } of writes) {
    assert.equal(updateOne.upsert, true);
    assert.ok(updateOne.update.$setOnInsert.createdAt instanceof Date);
    assert.equal("lastLoginAt" in updateOne.update.$set, false, "re-runs keep sign-in times");
  }
  for (const projection of projections) {
    assert.equal("password" in projection, false, "passwords are never read");
  }
  // Only a count is logged, never an email address.
  assert.match(logs[0], /emails used by more than one role: 1/);
  assert.doesNotMatch(logs[0], /@/);

  const dropped = [];
  await migration.down({
    collection: () => ({ dropIndex: async (name) => dropped.push(name) }),
  });
  assert.deepEqual(dropped, ["email_1"]);
});
