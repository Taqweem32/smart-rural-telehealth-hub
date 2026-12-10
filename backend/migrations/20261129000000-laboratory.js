// Migration 7 — Phase 6A laboratory module.
//
// Indexes for the new `labstaffs`, `labtests` (a lab's catalog) and
// `laborders` collections. The unique indexes only apply to these new
// collections. No existing data is changed. `down` drops only these indexes.

const indexes = [
  ["labstaffs", { email: 1 }, "email_1", { unique: true }],
  ["labstaffs", { providerId: 1 }, "providerId_1"],
  ["labtests", { providerId: 1, nameKey: 1 }, "providerId_1_nameKey_1", { unique: true }],
  ["labtests", { providerId: 1, active: 1 }, "providerId_1_active_1"],
  ["laborders", { userId: 1, createdAt: -1 }, "userId_1_createdAt_-1"],
  ["laborders", { providerId: 1, status: 1, createdAt: -1 }, "providerId_1_status_1_createdAt_-1"],
  ["laborders", { "referral.appointmentId": 1 }, "referral.appointmentId_1"],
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
