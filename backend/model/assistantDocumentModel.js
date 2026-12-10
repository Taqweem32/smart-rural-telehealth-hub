import mongoose from "mongoose";
import { assistantRetentionDays } from "../utils/assistantSafety.js";
import { documentKinds } from "../utils/assistantDocuments.js";

// Phase A5: a document a patient attached to an assistant chat. Only the text
// read from it is kept, with personal details already removed; the file itself
// is never stored. Deleted with the conversation or after 30 days.
const assistantDocumentSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  // Set when the document is first used in a chat.
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: "assistantConversation", default: null },
  kind: { type: String, enum: documentKinds, required: true },
  fileName: { type: String, maxlength: 80, default: "document" },
  contentType: { type: String, enum: ["application/pdf", "image/jpeg", "image/png"], required: true },
  pages: { type: Number, default: 1 },
  // "text": read on this server; "vision": read by the AI service from the image.
  method: { type: String, enum: ["text", "vision"], required: true },
  // Private mode: chats using this document use only this website's own AI.
  private: { type: Boolean, default: false },
  removedDetails: { type: Boolean, default: false },
  truncated: { type: Boolean, default: false },
  text: { type: String, maxlength: 13000, default: "" },
  createdAt: { type: Date, default: Date.now },
});

assistantDocumentSchema.index({ userId: 1, createdAt: -1 });
assistantDocumentSchema.index({ conversationId: 1 });
assistantDocumentSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: assistantRetentionDays * 24 * 60 * 60 }
);

const assistantDocumentModel =
  mongoose.models.assistantDocument || mongoose.model("assistantDocument", assistantDocumentSchema);

export default assistantDocumentModel;
