// Migration 1 — core indexes.
//
// Part A re-declares the indexes the Mongoose schemas already define (unique
// emails, one clinical record / review per appointment, ...). Until now they
// were only created by Mongoose autoIndex, which is disabled in production, so
// a fresh production database needs them from here. createIndex is idempotent
// when the index already exists. A unique index fails (and nothing is changed)
// if duplicate data exists — resolve duplicates manually, never by deleting
// data automatically.
//
// Part B adds query indexes for the hot appointment and directory lookups.
// `down` removes only Part B; Part A protects data integrity and predates this
// migration in existing databases, so it is intentionally left in place.

export const schemaIndexes = [
  ["users", { email: 1 }, { unique: true }],
  ["doctors", { email: 1 }, { unique: true }],
  ["hubstaffs", { email: 1 }, { unique: true }],
  ["hubstaffs", { hubId: 1 }, {}],
  ["clinicalrecords", { appointmentId: 1 }, { unique: true }],
  ["clinicalrecords", { patientId: 1 }, {}],
  ["clinicalrecords", { doctorId: 1 }, {}],
  ["hubreviews", { appointmentId: 1 }, { unique: true }],
  ["hubreviews", { hubId: 1 }, {}],
  ["appointmentmessages", { appointmentId: 1 }, {}],
  ["appointmentmessages", { appointmentId: 1, createdAt: 1 }, {}],
  ["serviceproviders", { type: 1 }, {}],
  ["serviceproviders", { active: 1 }, {}],
];

export const queryIndexes = [
  ["appointments", { docId: 1, scheduledAt: 1 }, {}],
  ["appointments", { userId: 1, scheduledAt: -1 }, {}],
  ["appointments", { hubId: 1, bookingSource: 1, scheduledAt: 1 }, {}],
  ["doctors", { approvalStatus: 1 }, {}],
  ["hubs", { active: 1 }, {}],
];

const indexName = (keys) =>
  Object.entries(keys)
    .map(([field, direction]) => `${field}_${direction}`)
    .join("_");

export const up = async (db) => {
  for (const [collection, keys, options] of [...schemaIndexes, ...queryIndexes]) {
    await db.collection(collection).createIndex(keys, options);
  }
};

export const down = async (db) => {
  for (const [collection, keys] of queryIndexes) {
    try {
      await db.collection(collection).dropIndex(indexName(keys));
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
