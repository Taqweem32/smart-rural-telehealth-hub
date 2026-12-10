// Migration 4 — Phase 4A appointment engine.
//
// Adds the index used to find follow-up visits of an appointment. The new
// Phase 4A fields (doctor working hours, consultation types, no-show,
// follow-up) need no backfill: missing values mean "hours not set" and
// "video visit", which is how existing doctors and appointments behave.
//
// `down` drops only this index; no data is changed in either direction.

const followUpIndex = {
  keys: { followUpOf: 1 },
  options: {
    name: "followUpOf_1",
    partialFilterExpression: { followUpOf: { $exists: true } },
  },
};

export const up = async (db) => {
  await db
    .collection("appointments")
    .createIndex(followUpIndex.keys, followUpIndex.options);
};

export const down = async (db) => {
  try {
    await db.collection("appointments").dropIndex(followUpIndex.options.name);
  } catch (error) {
    // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
    if (![26, 27].includes(error?.code)) throw error;
  }
};
