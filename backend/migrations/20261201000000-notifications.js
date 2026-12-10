// Migration 9 — Phase 7A notifications.
//
// Indexes for the new `notifications` collection: a recipient's newest first,
// their unread count, and a unique dedupe key so one event (for example a
// visit reminder) is never notified twice, even from several servers. Also an
// index that lets the reminder job find approved visits starting soon. No
// existing data is changed. `down` drops only these indexes.

const indexes = [
  ["notifications", { recipientRole: 1, recipientId: 1, createdAt: -1 }, "recipientRole_1_recipientId_1_createdAt_-1"],
  ["notifications", { recipientRole: 1, recipientId: 1, readAt: 1 }, "recipientRole_1_recipientId_1_readAt_1"],
  [
    "notifications",
    { dedupeKey: 1 },
    "dedupeKey_1",
    { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } },
  ],
  ["appointments", { approvalStatus: 1, scheduledAt: 1 }, "approvalStatus_1_scheduledAt_1"],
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
