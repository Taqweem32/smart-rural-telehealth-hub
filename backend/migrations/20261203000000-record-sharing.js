// Migration 11 — Phase 8C record history and consent-based sharing.
//
// Indexes for two new collections:
// - `recordshares`: one consent per appointment (unique), a patient's
//   consents, and the doctor's lookup.
// - `clinicalrecordrevisions`: one revision per record version (unique), so
//   two simultaneous edits cannot both succeed.
// No existing data is changed. Records saved before this phase have no
// `version` field; the code treats that as version 1.
//
// `down` drops only the query indexes. Like the earlier migrations it keeps
// the unique indexes: dropping them could let duplicate consents or
// revisions in while the code is running.

const queryIndexes = [
  ["recordshares", { userId: 1, updatedAt: -1 }, "userId_1_updatedAt_-1"],
  ["recordshares", { doctorId: 1, appointmentId: 1 }, "doctorId_1_appointmentId_1"],
];

const uniqueIndexes = [
  ["recordshares", { appointmentId: 1 }, "appointmentId_1", { unique: true }],
  ["clinicalrecordrevisions", { recordId: 1, version: 1 }, "recordId_1_version_1", { unique: true }],
];

export const up = async (db) => {
  for (const [collection, keys, name, options = {}] of [...uniqueIndexes, ...queryIndexes]) {
    await db.collection(collection).createIndex(keys, { name, ...options });
  }
};

export const down = async (db) => {
  for (const [collection, , name] of queryIndexes) {
    try {
      await db.collection(collection).dropIndex(name);
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
