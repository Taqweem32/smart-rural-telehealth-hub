// Migration 3 — accounts registry (Phase 3B).
//
// Creates the `accounts` indexes and fills the registry with one entry per
// existing patient, doctor, administrator and hub staff member. Source
// collections are only read, never changed; passwords are not copied.
// Safe to run again: entries are upserted by (role, subjectId) and keep their
// lastLoginAt and createdAt.
//
// Emails used by more than one role are counted and reported (count only, so
// no personal data reaches the logs). They are allowed today; look them up in
// the admin portal before ever making email unique across roles.
//
// `down` drops the email query index and leaves the registry in place: it
// holds only data derived from the role collections plus sign-in times, and
// the app works with or without it. Removing the collection is a manual,
// approved step (db.accounts.drop()).

export const sources = [
  {
    collection: "users",
    role: "patient",
    status: () => "active",
  },
  {
    collection: "doctors",
    role: "doctor",
    // Legacy doctors without approvalStatus count as approved.
    status: (doc) =>
      doc.approvalStatus === "pending"
        ? "pending"
        : doc.approvalStatus === "rejected"
          ? "disabled"
          : "active",
  },
  {
    collection: "admins",
    role: "admin",
    status: (doc) => (doc.active === false ? "disabled" : "active"),
  },
  {
    collection: "hubstaffs",
    role: "hub-staff",
    status: (doc) => (doc.active === false ? "disabled" : "active"),
  },
];

const batchSize = 500;

export const accountUpsert = (role, doc, status, now) => ({
  updateOne: {
    filter: { role, subjectId: String(doc._id) },
    update: {
      $set: { email: String(doc.email).trim().toLowerCase(), status, updatedAt: now },
      $setOnInsert: { createdAt: doc.createdAt instanceof Date ? doc.createdAt : now },
    },
    upsert: true,
  },
});

export const up = async (db) => {
  const accounts = db.collection("accounts");
  await accounts.createIndex({ role: 1, subjectId: 1 }, { unique: true });
  await accounts.createIndex({ email: 1 });

  const now = new Date();
  const counts = {};
  for (const source of sources) {
    counts[source.role] = 0;
    const cursor = db
      .collection(source.collection)
      .find(
        { email: { $type: "string", $ne: "" } },
        { projection: { email: 1, approvalStatus: 1, active: 1, createdAt: 1 } }
      );
    let batch = [];
    for await (const doc of cursor) {
      batch.push(accountUpsert(source.role, doc, source.status(doc), now));
      if (batch.length === batchSize) {
        await accounts.bulkWrite(batch, { ordered: false });
        counts[source.role] += batch.length;
        batch = [];
      }
    }
    if (batch.length) {
      await accounts.bulkWrite(batch, { ordered: false });
      counts[source.role] += batch.length;
    }
  }

  const [shared] = await accounts
    .aggregate([
      { $match: { status: { $ne: "removed" } } },
      { $group: { _id: "$email", roles: { $addToSet: "$role" } } },
      { $match: { "roles.1": { $exists: true } } },
      { $count: "emails" },
    ])
    .toArray();
  console.log(
    `accounts registry: ${JSON.stringify(counts)}; emails used by more than one role: ${shared?.emails || 0}`
  );
};

export const down = async (db) => {
  try {
    await db.collection("accounts").dropIndex("email_1");
  } catch (error) {
    // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
    if (![26, 27].includes(error?.code)) throw error;
  }
};
