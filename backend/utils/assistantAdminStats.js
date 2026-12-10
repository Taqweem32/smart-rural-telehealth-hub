// AI assistant totals for the admin page (Phase A7). Counts only: never a
// patient id, a message's text, a document's text or what a patient shared.

const usageKinds = {
  guest: "guestMessages",
  user: "patientMessages",
  voice: "voiceQuestions",
  document: "documentUploads",
};

// Daily usage counters (assistantusage) → totals and a per-day series of
// messages. Keys look like "user:<id>", "guest:<hash>", "voice:user:<id>",
// "document:user:<id>"; only the first part is used.
export const summariseUsage = (rows, days) => {
  const totals = { guestMessages: 0, patientMessages: 0, voiceQuestions: 0, documentUploads: 0 };
  const byDay = Object.fromEntries(days.map((day) => [day, { day, guest: 0, patient: 0 }]));
  const patients = new Set();
  for (const row of rows) {
    const kind = String(row.key || "").split(":")[0];
    const count = Number(row.count) || 0;
    if (!usageKinds[kind]) continue;
    totals[usageKinds[kind]] += count;
    if (kind === "user") patients.add(row.key);
    if (byDay[row.day] && (kind === "guest" || kind === "user")) byDay[row.day][kind === "guest" ? "guest" : "patient"] += count;
  }
  // Number of different signed-in patients who chatted; their ids are not returned.
  return { totals: { ...totals, activePatients: patients.size }, byDay: Object.values(byDay) };
};

const countBy = (items, pick) => {
  const result = {};
  for (const item of items) {
    const key = pick(item);
    if (key) result[key] = (result[key] || 0) + 1;
  }
  return result;
};

// Saved messages (signed-in patients only; guests' chats are not stored).
export const summariseMessages = (messages) => {
  const replies = messages.filter((message) => message.role === "assistant");
  const questions = messages.filter((message) => message.role === "user");
  return {
    questions: questions.length,
    replies: replies.length,
    byMode: countBy(questions, (message) => message.mode || "general"),
    byProvider: countBy(replies, (message) => (message.provider ? `${message.provider}:${message.model || ""}` : null)),
    feedback: {
      up: replies.filter((message) => message.feedback === "up").length,
      down: replies.filter((message) => message.feedback === "down").length,
    },
    stopped: replies.filter((message) => message.status === "stopped").length,
    emergencies: countBy(questions, (message) => message.emergency || null),
    withSources: replies.filter((message) => Array.isArray(message.sources) && message.sources.length).length,
    withCards: replies.filter((message) => Array.isArray(message.cards) && message.cards.length).length,
  };
};

export const summariseDocuments = (documents) => ({
  total: documents.length,
  byKind: countBy(documents, (doc) => doc.kind),
  byMethod: countBy(documents, (doc) => doc.method),
  private: documents.filter((doc) => doc.private).length,
});

// "YYYY-MM-DD" (UTC, as stored in assistantusage) for the last `count` days.
export const lastDays = (count, now = new Date()) =>
  Array.from({ length: count }, (_, index) =>
    new Date(now.getTime() - (count - 1 - index) * 86400000).toISOString().slice(0, 10)
  );
