// Migration 14 — AI assistant (Phase A1).
//
// Indexes for the three new collections. The TTL indexes remove assistant
// conversations and messages 30 days after their last activity and usage
// counters after two days (data minimisation). No existing data is changed.
// `down` drops these indexes only.

const day = 24 * 60 * 60;

const indexes = [
  ["assistantconversations", { userId: 1, lastMessageAt: -1 }, { name: "userId_1_lastMessageAt_-1" }],
  ["assistantconversations", { lastMessageAt: 1 }, { name: "lastMessageAt_1", expireAfterSeconds: 30 * day }],
  ["assistantmessages", { conversationId: 1, createdAt: 1 }, { name: "conversationId_1_createdAt_1" }],
  ["assistantmessages", { createdAt: 1 }, { name: "createdAt_1", expireAfterSeconds: 30 * day }],
  ["assistantusages", { key: 1, day: 1 }, { name: "key_1_day_1", unique: true }],
  ["assistantusages", { createdAt: 1 }, { name: "createdAt_1", expireAfterSeconds: 2 * day }],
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
