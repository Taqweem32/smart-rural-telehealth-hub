import mongoose from "mongoose";
import { assistantModes, assistantRetentionDays, assistantShareItems } from "../utils/assistantSafety.js";

// A signed-in patient's AI assistant conversation (Phase A1). Guests have no
// stored conversations. A conversation is removed automatically 30 days after
// its last message (TTL index), or when the patient deletes it.
const assistantConversationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  title: { type: String, required: true, maxlength: 80 },
  mode: { type: String, enum: assistantModes, default: "general" },
  messageCount: { type: Number, default: 0 },
  // Phase A6: account details the patient chose to share with this chat.
  // Read fresh for each message while on; nothing is copied here.
  sharing: {
    items: { type: [{ type: String, enum: assistantShareItems }], default: undefined },
    since: Date,
  },
  createdAt: { type: Date, default: Date.now },
  lastMessageAt: { type: Date, default: Date.now },
});

assistantConversationSchema.index({ userId: 1, lastMessageAt: -1 });
assistantConversationSchema.index(
  { lastMessageAt: 1 },
  { expireAfterSeconds: assistantRetentionDays * 24 * 60 * 60 }
);

const assistantConversationModel =
  mongoose.models.assistantConversation ||
  mongoose.model("assistantConversation", assistantConversationSchema);

export default assistantConversationModel;
