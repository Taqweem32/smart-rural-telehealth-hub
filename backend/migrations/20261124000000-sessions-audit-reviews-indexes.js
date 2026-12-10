// Migration 2 — indexes for the Phase 2B and Phase 3 collections.
//
// sessions, auditlogs and admins (Phase 2B) and doctorreviews (Phase 3) have
// indexes declared in their Mongoose schemas, but autoIndex is off in
// production, so they are created here. The sessions TTL index is what removes
// expired sessions; the unique indexes protect integrity (one admin per email,
// one review per appointment). Unique index creation fails without changing
// anything if duplicates exist; resolve them manually.
//
// `down` drops only the non-unique query indexes. The unique and TTL indexes
// protect data integrity and session expiry, so they stay in place.

export const integrityIndexes = [
  ["sessions", { sessionId: 1 }, { unique: true }],
  ["sessions", { expiresAt: 1 }, { expireAfterSeconds: 0 }],
  ["admins", { email: 1 }, { unique: true }],
  ["doctorreviews", { appointmentId: 1 }, { unique: true }],
];

export const queryIndexes = [
  ["sessions", { role: 1, subjectId: 1 }, {}],
  ["auditlogs", { at: -1 }, {}],
  ["auditlogs", { actorRole: 1, actorId: 1, at: -1 }, {}],
  ["auditlogs", { targetType: 1, targetId: 1, at: -1 }, {}],
  ["auditlogs", { action: 1, at: -1 }, {}],
  ["doctorreviews", { doctorId: 1, status: 1, createdAt: -1 }, {}],
  ["doctors", { credentialStatus: 1 }, {}],
];

const indexName = (keys) =>
  Object.entries(keys)
    .map(([field, direction]) => `${field}_${direction}`)
    .join("_");

export const up = async (db) => {
  for (const [collection, keys, options] of [...integrityIndexes, ...queryIndexes]) {
    await db.collection(collection).createIndex(keys, options);
  }
};

export const down = async (db) => {
  for (const [collection, keys] of queryIndexes) {
    try {
      await db.collection(collection).dropIndex(indexName(keys));
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
