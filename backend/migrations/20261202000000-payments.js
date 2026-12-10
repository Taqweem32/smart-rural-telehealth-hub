// Migration 10 — Phase 7B payments ledger.
//
// Indexes for the new `payments` collection: a patient's payments, open
// attempts per item, the admin list by status, and refunds due. No existing
// data is changed. `down` drops only these indexes.

const indexes = [
  ["payments", { userId: 1, createdAt: -1 }, "userId_1_createdAt_-1"],
  ["payments", { purpose: 1, targetId: 1, status: 1 }, "purpose_1_targetId_1_status_1"],
  ["payments", { status: 1, createdAt: -1 }, "status_1_createdAt_-1"],
  ["payments", { "refund.status": 1, createdAt: -1 }, "refund.status_1_createdAt_-1"],
];

export const up = async (db) => {
  for (const [collection, keys, name, options = {}] of indexes) {
    await db.collection(collection).createIndex(keys, { name, ...options });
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
