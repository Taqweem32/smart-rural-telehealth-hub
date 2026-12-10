// Migration 15 — AI assistant documents (Phase A5).
//
// Indexes for `assistantdocuments`: the patient's own list, lookup by
// conversation, and a TTL index that removes the text read from a document
// 30 days after upload (the same retention as the chat). No existing data is
// changed. `down` drops these indexes only.

const day = 24 * 60 * 60;

const indexes = [
  ["assistantdocuments", { userId: 1, createdAt: -1 }, { name: "userId_1_createdAt_-1" }],
  ["assistantdocuments", { conversationId: 1 }, { name: "conversationId_1" }],
  ["assistantdocuments", { createdAt: 1 }, { name: "createdAt_1", expireAfterSeconds: 30 * day }],
];

export const up = async (db) => {
  for (const [collection, keys, options] of indexes) {
    await db.collection(collection).createIndex(keys, options);
  }
};

export const down = async (db) => {
  for (const [collection, , { name }] of indexes) {
    try {
      await db.collection(collection).dropIndex(name);
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
