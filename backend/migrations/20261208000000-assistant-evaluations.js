// Migration 16 — AI assistant test runs (Phase A7).
//
// Indexes for `assistantevalruns` (newest first; at most one run "running"
// at a time) and `assistantevalresults` (one answer per question per run).
// No existing data is changed. `down` drops these indexes only.

const indexes = [
  ["assistantevalruns", { startedAt: -1 }, { name: "startedAt_-1" }],
  [
    "assistantevalruns",
    { status: 1 },
    { name: "status_1", unique: true, partialFilterExpression: { status: "running" } },
  ],
  ["assistantevalresults", { runId: 1, questionId: 1 }, { name: "runId_1_questionId_1", unique: true }],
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
