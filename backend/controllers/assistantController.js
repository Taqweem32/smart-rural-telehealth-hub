import { createHmac, randomBytes } from "node:crypto";
import assistantConversationModel from "../model/assistantConversationModel.js";
import assistantMessageModel from "../model/assistantMessageModel.js";
import assistantUsageModel from "../model/assistantUsageModel.js";
import { withMessageCode } from "../middleware/messageCodes.js";
import { recordAudit } from "../utils/audit.js";
import {
  AssistantError,
  configuredProviders,
  providerSummary,
  streamAssistantReply,
} from "../utils/assistantProviders.js";
import { buildSystemPrompt } from "../utils/assistantPrompts.js";
import { cardsAfterReply, prepareSiteContext, safeCards, siteGuide } from "../utils/assistantSiteTools.js";
import { findTrustedSources, safeSources, sourcesPrompt } from "../utils/assistantKnowledge.js";
import { transcribeAudio, transcribeLanguage, voiceInputEnabled } from "../utils/assistantVoice.js";
import { detectAudioType } from "../utils/voiceNotes.js";
import assistantDocumentModel from "../model/assistantDocumentModel.js";
import { detectDocumentType } from "../utils/documentStorage.js";
import { personalContext } from "../utils/assistantPersonal.js";
import {
  cleanFileName,
  documentDailyLimit,
  documentOptions,
  documentPrompt,
  documentReminder,
  documentView,
  maxDocumentsPerConversation,
  privateProviderEnv,
  readAssistantDocument,
} from "../utils/assistantDocuments.js";
import {
  assistantContextMessages,
  assistantDailyLimits,
  assistantHelplines,
  assistantModes,
  assistantRetentionDays,
  conversationTitle,
  detectEmergency,
  detectLanguage,
  maxAssistantMessageLength,
  redactPersonalDetails,
} from "../utils/assistantSafety.js";

// AI assistant (Phase A1): general and medical chat for guests and
// signed-in patients. Answers stream back as server-sent events:
//   meta      { conversationId, userMessageId, userMessage, redacted, language, mode }
//   emergency { kind, helplines }   (from the server's own check, before any AI)
//   delta     { text }
//   sources   { sources }          (Phase A3: trusted references, before the reply)
//   cards     { cards }            (Phase A2: website links under the reply)
//   done      { messageId, provider, model }
//   error     { message, messageCode }
// Failures before streaming starts are ordinary JSON responses.

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// Guests are counted by a keyed hash of their IP address; the address itself
// is never stored.
const guestSalt = process.env.JWT_SECRET || randomBytes(32).toString("hex");
const guestKey = (req) =>
  `guest:${createHmac("sha256", guestSalt).update(String(req.ip || "")).digest("hex").slice(0, 32)}`;

const today = () => new Date().toISOString().slice(0, 10);

// Counts one message against the daily limit in a single guarded update.
// When the row is already at the limit, the upsert hits the unique index.
export const useDailyMessage = async (key, limit) => {
  const day = today();
  try {
    await assistantUsageModel.findOneAndUpdate(
      { key, day, count: { $lt: limit } },
      { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true, new: true }
    );
    return { allowed: true, day };
  } catch (error) {
    if (error?.code === 11000) return { allowed: false, day };
    throw error;
  }
};

const refundDailyMessage = (key, day) =>
  assistantUsageModel
    .updateOne({ key, day, count: { $gt: 0 } }, { $inc: { count: -1 } })
    .catch((error) => console.error("Assistant usage refund failed:", error.message));

// Providers expect turns that alternate and start with the user.
export const normaliseTurns = (turns) => {
  const result = [];
  for (const turn of turns) {
    const content = typeof turn.content === "string" ? turn.content.trim() : "";
    if (!content || !["user", "assistant"].includes(turn.role)) continue;
    if (!result.length && turn.role !== "user") continue;
    const last = result.at(-1);
    if (last && last.role === turn.role) last.content += `\n\n${content}`;
    else result.push({ role: turn.role, content });
  }
  return result;
};

const touchConversation = (conversationId, added, mode) =>
  assistantConversationModel.updateOne(
    { _id: conversationId },
    { $inc: { messageCount: added }, $set: { lastMessageAt: new Date(), mode } }
  );

// GET /api/assistant/status — public: whether the assistant is switched on,
// the limits and the emergency numbers. Never returns keys.
const getAssistantStatus = (req, res) => {
  const providers = providerSummary();
  res.json({
    success: true,
    enabled: providers.length > 0,
    providers: providers.map(({ name, available }) => ({ name, available })),
    modes: assistantModes,
    limits: { ...assistantDailyLimits(), maxMessageLength: maxAssistantMessageLength },
    voiceInput: voiceInputEnabled(),
    documents: { ...documentOptions(), dailyLimit: documentDailyLimit(), maxPerChat: maxDocumentsPerConversation },
    retentionDays: assistantRetentionDays,
    helplines: assistantHelplines,
  });
};

// POST /api/assistant/chat — guests and signed-in patients (optional sign-in).
const chatWithAssistant = async (req, res) => {
  const { mode, message, conversationId, replaceFromMessageId, history } = req.body;
  const documentIds = [...new Set(req.body.documentIds || [])];
  const share = req.body.share || null;
  const userId = req.userId || null;
  let usageKey = null;
  let usage = null;
  try {
    let conversation = null;
    let replaceFrom = null;
    if (userId && conversationId) {
      conversation = await assistantConversationModel.findOne({ _id: conversationId, userId });
      if (!conversation) return fail(res, 404, "Conversation not found");
    }
    if (userId && replaceFromMessageId) {
      replaceFrom = conversation
        ? await assistantMessageModel.findOne({
            _id: replaceFromMessageId,
            conversationId: conversation._id,
            role: "user",
          })
        : null;
      if (!replaceFrom) return fail(res, 400, "This message cannot be changed");
    }

    // Phase A5: documents the patient attached now or earlier in this chat.
    // Only the patient's own, and only ones not yet used in another chat.
    if (documentIds.length && !userId) return fail(res, 401, "Sign in to ask about a document");
    if (share?.items.length && !userId) return fail(res, 401, "Sign in to share your health details with the assistant");
    let documents = [];
    let newDocumentIds = [];
    if (userId && (documentIds.length || conversation)) {
      const attached = documentIds.length
        ? await assistantDocumentModel
            .find({
              _id: { $in: documentIds },
              userId,
              conversationId: { $in: [null, ...(conversation ? [conversation._id] : [])] },
            })
            .lean()
        : [];
      if (attached.length !== documentIds.length) return fail(res, 404, "Document not found");
      const earlier = conversation
        ? await assistantDocumentModel.find({ conversationId: conversation._id, userId }).sort({ createdAt: 1 }).lean()
        : [];
      const seen = new Set();
      documents = [...earlier, ...attached].filter((doc) => !seen.has(String(doc._id)) && seen.add(String(doc._id)));
      if (documents.length > maxDocumentsPerConversation) return fail(res, 400, "A chat can include up to 3 documents");
      newDocumentIds = attached.filter((doc) => !doc.conversationId).map((doc) => doc._id);
    }
    // A chat with a private document uses only this website's own AI.
    const privateChat = documents.some((doc) => doc.private);
    const providerEnv = privateChat ? privateProviderEnv() : process.env;
    if (privateChat && !documentOptions().private) {
      return fail(res, 503, "This chat uses private mode, which is not available right now");
    }

    // Server-side checks first; none of them needs the AI.
    const { text: cleanMessage, removed } = redactPersonalDetails(message);
    const emergency = detectEmergency(message);
    const language = detectLanguage(message);

    let blocked = null;
    if (!configuredProviders(providerEnv).length) {
      blocked = { status: 503, message: "The assistant is not available yet" };
    } else {
      const limits = assistantDailyLimits();
      usageKey = userId ? `user:${userId}` : guestKey(req);
      usage = await useDailyMessage(usageKey, userId ? limits.user : limits.guest);
      if (!usage.allowed) {
        usage = null;
        blocked = {
          status: 429,
          message: userId
            ? "You have used today's free assistant messages. Please try again tomorrow."
            : "You have used today's free guest messages. Sign in to send more.",
        };
      }
    }
    // Without an emergency a blocked request is a plain error. With one, the
    // emergency card is still sent before the error.
    if (blocked && !emergency) return fail(res, blocked.status, blocked.message);

    let context = [];
    let userMessageId = null;
    if (!blocked && userId) {
      if (replaceFrom) {
        // Edit or regenerate: the chosen message and everything after it go.
        await assistantMessageModel.deleteMany({
          conversationId: conversation._id,
          $or: [
            { createdAt: { $gt: replaceFrom.createdAt } },
            { createdAt: replaceFrom.createdAt, _id: { $gte: replaceFrom._id } },
          ],
        });
      }
      if (!conversation) {
        conversation = await assistantConversationModel.create({
          userId,
          title: conversationTitle(message),
          mode,
        });
      }
      const earlier = await assistantMessageModel
        .find({ conversationId: conversation._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(assistantContextMessages)
        .select("role content")
        .lean();
      context = earlier.reverse();
      const firstUse = documents.filter((doc) => newDocumentIds.some((id) => String(id) === String(doc._id)));
      const saved = await assistantMessageModel.create({
        conversationId: conversation._id,
        userId,
        role: "user",
        content: cleanMessage,
        mode,
        emergency,
        ...(firstUse.length
          ? { documents: firstUse.map((doc) => ({ _id: String(doc._id), kind: doc.kind, fileName: doc.fileName })) }
          : {}),
      });
      userMessageId = String(saved._id);
      if (newDocumentIds.length) {
        await assistantDocumentModel.updateMany(
          { _id: { $in: newDocumentIds }, userId, conversationId: null },
          { $set: { conversationId: conversation._id } }
        );
      }
      await touchConversation(conversation._id, 1, mode);
      // Phase A6: a change to what this chat may see from the account.
      const before = conversation.sharing?.items || [];
      if (share && share.items.join(",") !== before.join(",")) {
        await assistantConversationModel.updateOne(
          { _id: conversation._id, userId },
          share.items.length ? { $set: { sharing: { items: share.items, since: new Date() } } } : { $unset: { sharing: 1 } }
        );
        // Which kinds of details, never the details themselves.
        recordAudit(req, {
          actorRole: "patient",
          actorId: userId,
          action: share.items.length ? "assistant.sharing.on" : "assistant.sharing.off",
          targetType: "assistantConversation",
          targetId: conversation._id,
          details: { items: share.items, before },
        });
      }
    } else if (!blocked) {
      context = (history || []).map((turn) => ({
        role: turn.role,
        content: redactPersonalDetails(turn.content).text,
      }));
    }

    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    const send = (event, data) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const sharedItems = userId ? (share ? share.items : conversation?.sharing?.items || []) : [];
    send("meta", {
      conversationId: conversation ? String(conversation._id) : null,
      userMessageId,
      userMessage: cleanMessage,
      redacted: removed,
      language,
      mode,
      sharing: sharedItems,
    });
    if (emergency) send("emergency", { kind: emergency, helplines: assistantHelplines });
    if (blocked) {
      send("error", withMessageCode({ success: false, message: blocked.message }));
      return res.end();
    }

    const controller = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) controller.abort();
    });

    let text = "";
    let provider = null;
    let cards = [];
    let sources = [];
    const saveReply = async (status) => {
      if (!userId || !text.trim()) return null;
      const reply = await assistantMessageModel.create({
        conversationId: conversation._id,
        userId,
        role: "assistant",
        content: text.slice(0, 20000),
        mode,
        provider: provider?.name,
        model: provider?.model,
        status,
        ...(cards.length ? { cards } : {}),
        ...(sources.length ? { sources } : {}),
      });
      await touchConversation(conversation._id, 1, mode);
      return reply;
    };

    // Website facts for this question. A failed lookup never stops the chat;
    // the model then answers without them. Skipped in an emergency, where the
    // emergency card already points to care.
    let siteContext = null;
    let sourceLines = [];
    let personalLines = [];
    if (!emergency) {
      siteContext = await prepareSiteContext({ message: cleanMessage, mode }).catch((lookupError) => {
        console.error("Assistant site lookup failed:", lookupError?.message || lookupError);
        return null;
      });
      // Trusted references (Medical mode). Only search words are sent; a
      // slow or failed library is skipped. Never in a private chat, where
      // nothing may leave this server.
      const fullSources = privateChat ? [] : await findTrustedSources({
        message: cleanMessage,
        mode,
        medicineGenericNames: (siteContext?.cards || [])
          .filter((card) => card.kind === "medicine")
          .map((card) => card.genericName),
      }).catch((lookupError) => {
        console.error("Assistant sources failed:", lookupError?.message || lookupError);
        return [];
      });
      sources = safeSources(fullSources);
      if (sources.length) send("sources", { sources });
      sourceLines = sourcesPrompt(fullSources);
      // Phase A6: only what the patient chose for this chat, read now.
      personalLines = await personalContext({ userId, items: sharedItems }).catch((lookupError) => {
        console.error("Assistant personal details failed:", lookupError?.message || lookupError);
        return [];
      });
    }

    try {
      for await (const event of streamAssistantReply({
        system: buildSystemPrompt({
          mode,
          language,
          emergency,
          site: emergency
            ? []
            : [...siteGuide, ...(siteContext?.facts || []), ...sourceLines, ...personalLines, ...documentPrompt(documents)],
          final: documents.length && !emergency ? [documentReminder] : [],
        }),
        messages: normaliseTurns([...context, { role: "user", content: cleanMessage }]),
        signal: controller.signal,
        env: providerEnv,
      })) {
        if (event.type === "provider") provider = event;
        else {
          text += event.text;
          send("delta", { text: event.text });
        }
      }
      if (!text.trim()) {
        throw new AssistantError("The assistant could not answer this. Please rephrase your question.");
      }
      cards = safeCards(
        await cardsAfterReply(siteContext, text).catch((lookupError) => {
          console.error("Assistant cards failed:", lookupError?.message || lookupError);
          return siteContext?.cards || [];
        })
      );
      if (cards.length) send("cards", { cards });
      const reply = await saveReply("complete");
      finished = true;
      send("done", {
        messageId: reply ? String(reply._id) : null,
        provider: provider?.name,
        model: provider?.model,
      });
      return res.end();
    } catch (error) {
      finished = true;
      if (controller.signal.aborted) {
        // The person pressed Stop or left: keep what was written so far.
        await saveReply("stopped").catch((saveError) => console.error(saveError));
        return res.end();
      }
      if (!text.trim() && usage) refundDailyMessage(usageKey, usage.day);
      await saveReply("stopped").catch((saveError) => console.error(saveError));
      if (!(error instanceof AssistantError)) console.error(error);
      send(
        "error",
        withMessageCode({
          success: false,
          message:
            error instanceof AssistantError
              ? error.message
              : "The assistant stopped unexpectedly. Please try again.",
        })
      );
      return res.end();
    }
  } catch (error) {
    console.error(error);
    if (usage) refundDailyMessage(usageKey, usage.day);
    if (res.headersSent) return res.end();
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/documents — a patient's own document to ask about
// (Phase A5). Consent is checked by the schema for every file. Only the text
// read from it is kept (personal details removed); the file is not stored.
const uploadAssistantDocument = async (req, res) => {
  let usageKey = null;
  let usage = null;
  try {
    const options = documentOptions();
    const privateMode = req.body.private;
    if (!options.enabled) return fail(res, 503, "Document reading is not available on this website yet");
    if (privateMode && !options.private) return fail(res, 503, "Private mode is not available on this website");
    if (!privateMode && !options.cloud) return fail(res, 400, "This website reads documents only in private mode");
    const detected = req.file?.buffer?.length ? detectDocumentType(req.file.buffer) : null;
    if (!detected) return fail(res, 400, "Upload a PDF, JPG or PNG file of up to 10 MB");

    usageKey = `document:user:${req.userId}`;
    usage = await useDailyMessage(usageKey, documentDailyLimit());
    if (!usage.allowed) {
      usage = null;
      return fail(res, 429, "You have uploaded today's documents. Please try again tomorrow.");
    }
    const read = await readAssistantDocument({
      buffer: req.file.buffer,
      contentType: detected.contentType,
      privateMode,
    });
    const doc = await assistantDocumentModel.create({
      userId: req.userId,
      kind: req.body.kind,
      fileName: cleanFileName(req.file.originalname),
      contentType: detected.contentType,
      pages: read.pages,
      method: read.method,
      private: privateMode,
      removedDetails: read.removed,
      truncated: read.truncated,
      text: read.text,
    });
    // Who sent a document to which kind of reader; never its content.
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "assistant.document.upload",
      targetType: "assistantDocument",
      targetId: doc._id,
      details: { kind: doc.kind, method: doc.method, private: doc.private, pages: doc.pages },
    });
    return res.status(201).json({ success: true, document: documentView(doc) });
  } catch (error) {
    if (usage) refundDailyMessage(usageKey, usage.day);
    if (error instanceof AssistantError) return fail(res, error.statusCode, error.message);
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/documents/delete — removes the text read from one of
// the patient's own documents (their upload, not a clinical record).
const deleteAssistantDocument = async (req, res) => {
  try {
    const doc = await assistantDocumentModel.findOneAndDelete({ _id: req.body.documentId, userId: req.userId });
    if (!doc) return fail(res, 404, "Document not found");
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "assistant.document.delete",
      targetType: "assistantDocument",
      targetId: doc._id,
    });
    return res.json({ success: true, message: "Document deleted" });
  } catch (error) {
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/transcribe — a spoken question (guests and patients).
// Returns the words only; the clip is kept in memory and never stored. Each
// clip counts against a daily voice limit equal to the message limit.
const transcribeAssistantVoice = async (req, res) => {
  let usageKey = null;
  let usage = null;
  try {
    if (!voiceInputEnabled()) return fail(res, 503, "Voice input is not available yet");
    if (!req.file?.buffer?.length) return fail(res, 400, "Record a voice message to send");
    const type = detectAudioType(req.file.buffer);
    if (!type) return fail(res, 400, "This voice message could not be read. Please record it again.");

    const limits = assistantDailyLimits();
    usageKey = req.userId ? `voice:user:${req.userId}` : `voice:${guestKey(req)}`;
    usage = await useDailyMessage(usageKey, req.userId ? limits.user : limits.guest);
    if (!usage.allowed) {
      usage = null;
      return fail(
        res,
        429,
        req.userId
          ? "You have used today's free assistant messages. Please try again tomorrow."
          : "You have used today's free guest messages. Sign in to send more."
      );
    }
    const text = await transcribeAudio({
      buffer: req.file.buffer,
      type,
      language: transcribeLanguage(req.body.language),
    });
    return res.json({ success: true, text: text.slice(0, maxAssistantMessageLength) });
  } catch (error) {
    if (usage) refundDailyMessage(usageKey, usage.day);
    if (error instanceof AssistantError) return fail(res, error.statusCode, error.message);
    console.error(error);
    return fail(res, 500, "An unexpected server error occurred");
  }
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/assistant/conversations — the patient's recent conversations.
// With ?q= only chats whose title or messages contain the words (own chats only).
const listAssistantConversations = async (req, res) => {
  try {
    const q = req.validQuery?.q || "";
    const filter = { userId: req.userId };
    if (q) {
      const pattern = { $regex: escapeRegex(q), $options: "i" };
      const matching = await assistantMessageModel
        .find({ userId: req.userId, content: pattern })
        .sort({ createdAt: -1 })
        .limit(300)
        .select("conversationId")
        .lean();
      filter.$or = [{ title: pattern }, { _id: { $in: [...new Set(matching.map((m) => String(m.conversationId)))] } }];
    }
    const conversations = await assistantConversationModel
      .find(filter)
      .sort({ lastMessageAt: -1 })
      .limit(50)
      .select("title mode lastMessageAt messageCount")
      .lean();
    res.json({
      success: true,
      conversations: conversations.map((item) => ({ ...item, _id: String(item._id) })),
    });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// GET /api/assistant/conversations/:conversationId
const getAssistantConversation = async (req, res) => {
  try {
    const { conversationId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(conversationId))) return fail(res, 404, "Conversation not found");
    const conversation = await assistantConversationModel
      .findOne({ _id: conversationId, userId: req.userId })
      .select("title mode lastMessageAt messageCount sharing")
      .lean();
    if (!conversation) return fail(res, 404, "Conversation not found");
    conversation.sharing = conversation.sharing?.items || [];
    const messages = await assistantMessageModel
      .find({ conversationId })
      .sort({ createdAt: 1, _id: 1 })
      .limit(200)
      .select("role content mode emergency status feedback cards sources documents createdAt")
      .lean();
    res.json({
      success: true,
      conversation: { ...conversation, _id: String(conversation._id) },
      messages: messages.map((item) => ({ ...item, _id: String(item._id) })),
      helplines: assistantHelplines,
    });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/conversations/delete — deleted for good at the
// patient's request (their own chat, not a clinical record).
const deleteAssistantConversation = async (req, res) => {
  try {
    const conversation = await assistantConversationModel.findOneAndDelete({
      _id: req.body.conversationId,
      userId: req.userId,
    });
    if (!conversation) return fail(res, 404, "Conversation not found");
    await assistantMessageModel.deleteMany({ conversationId: conversation._id });
    await assistantDocumentModel.deleteMany({ conversationId: conversation._id, userId: req.userId });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "assistant.conversation.delete",
      targetType: "assistantConversation",
      targetId: conversation._id,
    });
    res.json({ success: true, message: "Conversation deleted" });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/conversations/sharing/stop — Phase A6: the chat stops
// seeing the patient's account details at once.
const stopAssistantSharing = async (req, res) => {
  try {
    const conversation = await assistantConversationModel.findOneAndUpdate(
      { _id: req.body.conversationId, userId: req.userId },
      { $unset: { sharing: 1 } }
    );
    if (!conversation) return fail(res, 404, "Conversation not found");
    if (conversation.sharing?.items?.length) {
      recordAudit(req, {
        actorRole: "patient",
        actorId: req.userId,
        action: "assistant.sharing.off",
        targetType: "assistantConversation",
        targetId: conversation._id,
        details: { items: [], before: conversation.sharing.items },
      });
    }
    res.json({ success: true, message: "This chat no longer sees your health details" });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/conversations/delete-all
const deleteAllAssistantConversations = async (req, res) => {
  try {
    const removed = await assistantConversationModel.deleteMany({ userId: req.userId });
    await assistantMessageModel.deleteMany({ userId: req.userId });
    await assistantDocumentModel.deleteMany({ userId: req.userId });
    recordAudit(req, {
      actorRole: "patient",
      actorId: req.userId,
      action: "assistant.conversation.delete-all",
      targetType: "assistantConversation",
      details: { count: removed.deletedCount },
    });
    res.json({ success: true, message: "All conversations deleted" });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

// POST /api/assistant/messages/feedback — thumbs up / down on a reply.
const rateAssistantMessage = async (req, res) => {
  try {
    const { messageId, feedback } = req.body;
    const updated = await assistantMessageModel.findOneAndUpdate(
      { _id: messageId, userId: req.userId, role: "assistant" },
      { $set: { feedback: feedback === "none" ? null : feedback } },
      { new: true }
    );
    if (!updated) return fail(res, 404, "Message not found");
    res.json({ success: true, message: "Feedback saved", feedback: updated.feedback });
  } catch (error) {
    console.error(error);
    fail(res, 500, "An unexpected server error occurred");
  }
};

export {
  chatWithAssistant,
  deleteAllAssistantConversations,
  deleteAssistantConversation,
  deleteAssistantDocument,
  getAssistantConversation,
  getAssistantStatus,
  listAssistantConversations,
  rateAssistantMessage,
  stopAssistantSharing,
  transcribeAssistantVoice,
  uploadAssistantDocument,
};
