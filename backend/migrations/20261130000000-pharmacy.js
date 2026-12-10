// Migration 8 — Phase 6B pharmacy module.
//
// Indexes for the new `pharmacystaffs`, `pharmacymedicines` (a pharmacy's
// catalog and stock) and `pharmacyorders` collections. The unique indexes only
// apply to these new collections. No existing data is changed. `down` drops
// only these indexes.

const indexes = [
  ["pharmacystaffs", { email: 1 }, "email_1", { unique: true }],
  ["pharmacystaffs", { providerId: 1 }, "providerId_1"],
  ["pharmacymedicines", { providerId: 1, nameKey: 1 }, "providerId_1_nameKey_1", { unique: true }],
  ["pharmacymedicines", { providerId: 1, active: 1 }, "providerId_1_active_1"],
  ["pharmacyorders", { userId: 1, createdAt: -1 }, "userId_1_createdAt_-1"],
  ["pharmacyorders", { providerId: 1, status: 1, createdAt: -1 }, "providerId_1_status_1_createdAt_-1"],
  ["pharmacyorders", { "prescription.appointmentId": 1 }, "prescription.appointmentId_1"],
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
