import mongoose from "mongoose";

// Phase 5B: equipment and other resources of a hub (devices, display,
// connectivity, power backup, rooms, consumables). Admins keep the list;
// hub staff report an item's status. Items are deactivated, never deleted.

export const resourceCategories = [
  "measurement-device",
  "video-equipment",
  "connectivity",
  "power",
  "room",
  "consumable",
  "other",
];
export const resourceStatuses = ["working", "needs-repair", "out-of-service"];

const hubResourceSchema = new mongoose.Schema(
  {
    hubId: { type: mongoose.Schema.Types.ObjectId, ref: "hub", required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: resourceCategories, required: true },
    quantity: { type: Number, min: 0, default: 1 },
    status: { type: String, enum: resourceStatuses, default: "working" },
    note: { type: String, trim: true, default: "" },
    lastCheckedAt: Date,
    updatedBy: {
      role: { type: String, enum: ["admin", "hub-staff"] },
      id: String,
      name: String,
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261128000000-hub-operations.js
hubResourceSchema.index({ hubId: 1, active: 1 });

const hubResourceModel =
  mongoose.models.hubResource || mongoose.model("hubResource", hubResourceSchema);

export default hubResourceModel;
