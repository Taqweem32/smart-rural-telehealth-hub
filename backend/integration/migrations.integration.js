import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { databaseUri, integrationSkipReason } from "./harness.js";

const { MongoClient } = mongoose.mongo;

// Phase 8B: every migration runs on a real database: up, down in reverse,
// then up twice more (idempotent). No application code is involved.
const skip = integrationSkipReason || false;
const folder = fileURLToPath(new URL("../migrations/", import.meta.url));
let client;
let db;
let migrations = [];

const indexSnapshot = async () => {
  const result = {};
  for (const { name } of await db.listCollections().toArray()) {
    const indexes = await db.collection(name).indexes();
    result[name] = indexes.map((index) => index.name).sort();
  }
  return result;
};

const indexNames = (snapshot) =>
  Object.entries(snapshot).flatMap(([collection, names]) =>
    names.filter((name) => name !== "_id_").map((name) => `${collection}.${name}`)
  ).sort();

before(async () => {
  if (skip) return;
  client = new MongoClient(databaseUri("migrations"));
  await client.connect();
  db = client.db();
  await db.dropDatabase();
  const files = (await readdir(folder)).filter((file) => file.endsWith(".js")).sort();
  migrations = await Promise.all(
    files.map(async (file) => ({ file, ...(await import(pathToFileURL(folder + file).href)) }))
  );
});

after(async () => {
  if (!client) return;
  await db.dropDatabase();
  await client.close();
});

test("every migration has up and down", { skip }, () => {
  assert.ok(migrations.length >= 10);
  for (const migration of migrations) {
    assert.equal(typeof migration.up, "function", migration.file);
    assert.equal(typeof migration.down, "function", migration.file);
  }
});

test("migrations apply, roll back and re-apply cleanly", { skip }, async () => {
  for (const migration of migrations) await migration.up(db, client);
  const applied = indexNames(await indexSnapshot());
  assert.ok(applied.length > 0);

  // Running up again changes nothing (idempotent).
  for (const migration of migrations) await migration.up(db, client);
  assert.deepEqual(indexNames(await indexSnapshot()), applied);

  // Down removes the query indexes. By design it keeps integrity indexes
  // (unique emails, session TTL, core Part A): dropping those could let
  // duplicates in. So what stays must be a strict subset of what up made.
  for (const migration of [...migrations].reverse()) await migration.down(db, client);
  const kept = indexNames(await indexSnapshot());
  assert.ok(kept.length < applied.length);
  assert.ok(kept.every((name) => applied.includes(name)));
  assert.ok(kept.includes("users.email_1"));

  // Down twice is safe too.
  for (const migration of [...migrations].reverse()) await migration.down(db, client);
  assert.deepEqual(indexNames(await indexSnapshot()), kept);

  for (const migration of migrations) await migration.up(db, client);
  assert.deepEqual(indexNames(await indexSnapshot()), applied);
});
