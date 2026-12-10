import mongoose from "mongoose";

const serviceProviderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: ["pharmacy", "lab"], required: true, index: true },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    website: { type: String, trim: true, maxlength: 500, default: "" },
    address: {
      line1: { type: String, required: true, trim: true, maxlength: 180 },
      line2: { type: String, trim: true, default: "", maxlength: 180 },
      city: { type: String, required: true, trim: true, maxlength: 100 },
      region: { type: String, trim: true, default: "", maxlength: 100 },
    },
    location: {
      latitude: { type: Number, required: true, min: -90, max: 90 },
      longitude: { type: Number, required: true, min: -180, max: 180 },
    },
    openingHours: { type: String, required: true, trim: true, maxlength: 200 },
    services: { type: [String], default: [] },
    // Phase 6A: set by the lab's manager. Missing = no home collection.
    labSettings: {
      homeCollection: { type: Boolean, default: false },
      homeCollectionFeeRs: { type: Number, default: 0, min: 0, max: 100000 },
    },
    // Phase 6B: set by the pharmacy's manager. Missing = pickup only.
    pharmacySettings: {
      delivery: { type: Boolean, default: false },
      deliveryFeeRs: { type: Number, default: 0, min: 0, max: 100000 },
    },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

const serviceProviderModel =
  mongoose.models.serviceProvider ||
  mongoose.model("serviceProvider", serviceProviderSchema);

export default serviceProviderModel;
