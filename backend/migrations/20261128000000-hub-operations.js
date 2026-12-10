// Migration 6 — Phase 5B hub operations.
//
// Indexes for the new `hubresources` (a hub's active equipment) and
// `hubdocuments` (documents of one appointment) collections. No existing
// data is changed. `down` drops only these indexes.

const indexes = [
  ["hubresources", { hubId: 1, active: 1 }, "hubId_1_active_1"],
  ["hubdocuments", { appointmentId: 1, createdAt: 1 }, "appointmentId_1_createdAt_1"],
];

export const up = async (db) => {
  for (const [collection, keys, name] of indexes) {
    await db.collection(collection).createIndex(keys, { name });
  }
};

export const down = async (db) => {
  for (const [collection, , name] of indexes) {
    try {
      await db.collection(collection).dropIndex(name);
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
