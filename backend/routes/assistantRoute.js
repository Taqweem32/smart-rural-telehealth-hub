import express from "express";
import authUser from "../middleware/authUser.js";
import optionalUser from "../middleware/optionalUser.js";
import { assistantRateLimiter } from "../middleware/security.js";
import { validate } from "../middleware/validate.js";
import { uploadDocument, uploadVoiceNote } from "../middleware/multer.js";
import {
  assistantChatBody,
  assistantConversationIdBody,
  assistantConversationListQuery,
  assistantDocumentBody,
  assistantDocumentIdBody,
  assistantFeedbackBody,
  assistantVoiceBody,
} from "../validation/schemas.js";
import {
  chatWithAssistant,
  deleteAllAssistantConversations,
  stopAssistantSharing,
  deleteAssistantConversation,
  deleteAssistantDocument,
  getAssistantConversation,
  getAssistantStatus,
  listAssistantConversations,
  rateAssistantMessage,
  transcribeAssistantVoice,
  uploadAssistantDocument,
} from "../controllers/assistantController.js";

// AI assistant (Phase A1). Chat is open to guests (with a smaller daily
// limit); saved conversations and feedback need a patient session.
const assistantRouter = express.Router();

assistantRouter.get("/status", getAssistantStatus);
assistantRouter.post(
  "/chat",
  assistantRateLimiter,
  optionalUser,
  validate({ body: assistantChatBody }),
  chatWithAssistant
);
// Phase A4: a spoken question becomes text for the message box (clip not stored).
assistantRouter.post(
  "/transcribe",
  assistantRateLimiter,
  optionalUser,
  uploadVoiceNote("audio"),
  validate({ body: assistantVoiceBody }),
  transcribeAssistantVoice
);
// Phase A5: a patient's own document, with consent for each file (file kept
// in memory only; only the cleaned text is saved).
assistantRouter.post(
  "/documents",
  assistantRateLimiter,
  authUser,
  uploadDocument("file"),
  validate({ body: assistantDocumentBody }),
  uploadAssistantDocument
);
assistantRouter.post(
  "/documents/delete",
  authUser,
  validate({ body: assistantDocumentIdBody }),
  deleteAssistantDocument
);
assistantRouter.get(
  "/conversations",
  authUser,
  validate({ query: assistantConversationListQuery }),
  listAssistantConversations
);
assistantRouter.get("/conversations/:conversationId", authUser, getAssistantConversation);
assistantRouter.post(
  "/conversations/delete",
  authUser,
  validate({ body: assistantConversationIdBody }),
  deleteAssistantConversation
);
assistantRouter.post("/conversations/delete-all", authUser, deleteAllAssistantConversations);
// Phase A6: stop the chat seeing the patient's account details.
assistantRouter.post(
  "/conversations/sharing/stop",
  authUser,
  validate({ body: assistantConversationIdBody }),
  stopAssistantSharing
);
assistantRouter.post(
  "/messages/feedback",
  authUser,
  validate({ body: assistantFeedbackBody }),
  rateAssistantMessage
);

export default assistantRouter;
