// Migration 12 — health forum (patients ask, verified doctors answer).
//
// Indexes for two new collections:
// - `forumquestions`: the community list, a patient's own questions and the
//   doctors' "unanswered" list.
// - `forumanswers`: one answer per doctor per question (unique), and a
//   doctor's own answers.
// No existing data is changed.
//
// `down` drops only the query indexes and keeps the unique index, like the
// earlier migrations: dropping it could let duplicate answers in while the
// code is running.

const queryIndexes = [
  ["forumquestions", { visibility: 1, createdAt: -1 }, "visibility_1_createdAt_-1"],
  ["forumquestions", { userId: 1, createdAt: -1 }, "userId_1_createdAt_-1"],
  ["forumquestions", { answerCount: 1, createdAt: -1 }, "answerCount_1_createdAt_-1"],
  ["forumanswers", { doctorId: 1, createdAt: -1 }, "doctorId_1_createdAt_-1"],
];

const uniqueIndexes = [
  ["forumanswers", { questionId: 1, doctorId: 1 }, "questionId_1_doctorId_1", { unique: true }],
];

export const up = async (db) => {
  for (const [collection, keys, name, options = {}] of [...uniqueIndexes, ...queryIndexes]) {
    await db.collection(collection).createIndex(keys, { name, ...options });
  }
};

export const down = async (db) => {
  for (const [collection, , name] of queryIndexes) {
    try {
      await db.collection(collection).dropIndex(name);
    } catch (error) {
      // 27 = IndexNotFound, 26 = NamespaceNotFound: already absent.
      if (![26, 27].includes(error?.code)) throw error;
    }
  }
};
