import mongoose from "mongoose";

const hubSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: {
      line1: { type: String, required: true, trim: true },
      line2: { type: String, trim: true, default: "" },
      city: { type: String, required: true, trim: true },
      region: { type: String, trim: true, default: "" },
      postalCode: { type: String, trim: true, default: "" },
    },
    location: {
      latitude: { type: Number, required: true, min: -90, max: 90 },
      longitude: { type: Number, required: true, min: -180, max: 180 },
    },
    openingHours: { type: String, required: true, trim: true },
    services: { type: [String], default: [] },
    languages: { type: [String], default: [] },
    accessibility: { type: String, trim: true, default: "" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Also created in production by migrations/20261123000000-core-indexes.js
hubSchema.index({ active: 1 });

const hubModel = mongoose.models.hub || mongoose.model("hub", hubSchema);

export default hubModel;
