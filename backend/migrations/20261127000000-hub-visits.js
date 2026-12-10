// Migration 5 — Phase 5A hub visits.
//
// Creates the indexes of the new `hubvisits` collection: one visit per
// appointment (unique, so two devices syncing at once cannot create two
// visits) and the hub's recent visits. Hub staff without `staffRole` keep
// working as coordinators, so no backfill is needed.
//
// `down` drops only these indexes; no data is changed in either direction.

const indexes = [
  { keys: { appointmentId: 1 }, options: { name: "appointmentId_1", unique: true } },
  { keys: { hubId: 1, createdAt: -1 }, options: { name: "hubId_1_createdAt_-1" } },
];

export const up = async (db) => {
  const collection = db.collection("hubvisits");
  for (const { keys, options } of indexes) {
    await collection.createIndex(keys, options);
  }
};

export const down = async (db) => {
  for (const { options } of indexes) {
    try {
      await db.collection("hubvisits").dropIndex(options.name);
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
