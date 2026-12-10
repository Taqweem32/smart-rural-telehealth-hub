// Migration 13 — voice messages in the appointment chat.
//
// One query index on the new `voicenotes` collection (a sender's clips in one
// appointment, used for the per-visit limit). No existing data is changed:
// chat messages without a `voice` field are text or file messages as before.
// `down` drops the index.

const indexes = [["voicenotes", { appointmentId: 1, senderId: 1 }, "appointmentId_1_senderId_1"]];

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
