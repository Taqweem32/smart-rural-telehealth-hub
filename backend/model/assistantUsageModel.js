import mongoose from "mongoose";

// Daily message count per signed-in patient ("user:<id>") or guest
// ("guest:<keyed hash of the IP address>", never the address itself).
// Rows expire two days after they are created.
const assistantUsageSchema = new mongoose.Schema({
  key: { type: String, required: true },
  day: { type: String, required: true }, // YYYY-MM-DD (UTC)
  count: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

assistantUsageSchema.index({ key: 1, day: 1 }, { unique: true });
assistantUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 24 * 60 * 60 });

const assistantUsageModel =
  mongoose.models.assistantUsage || mongoose.model("assistantUsage", assistantUsageSchema);

export default assistantUsageModel;
