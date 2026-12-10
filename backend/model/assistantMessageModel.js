import mongoose from "mongoose";
import { assistantModes, assistantRetentionDays } from "../utils/assistantSafety.js";

// One message in an assistant conversation. User text is stored with
// identity numbers already removed. Removed automatically after 30 days.
const assistantMessageSchema = new mongoose.Schema({
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "assistantConversation",
    required: true,
  },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: { type: String, default: "", maxlength: 20000 },
  mode: { type: String, enum: assistantModes, default: "general" },
  // Which provider and model wrote an assistant reply.
  provider: String,
  model: String,
  // Set when the server's emergency check matched the user's message.
  emergency: { type: String, enum: ["medical", "self-harm", null], default: null },
  status: { type: String, enum: ["complete", "stopped"], default: "complete" },
  feedback: { type: String, enum: ["up", "down", null], default: null },
  // Phase A2: website cards shown under a reply (public data and in-app
  // paths only, cleaned by safeCards).
  cards: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  // Phase A3: trusted references the reply could cite as [S1], [S2], ...
  // (title, publisher and a MedlinePlus or DailyMed link; cleaned by safeSources).
  sources: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  // Phase A5: documents first attached with this user message (id, kind,
  // file name only; the text stays in assistantdocuments).
  documents: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  createdAt: { type: Date, default: Date.now },
});

assistantMessageSchema.index({ conversationId: 1, createdAt: 1 });
assistantMessageSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: assistantRetentionDays * 24 * 60 * 60 }
);

const assistantMessageModel =
  mongoose.models.assistantMessage ||
  mongoose.model("assistantMessage", assistantMessageSchema);

export default assistantMessageModel;
