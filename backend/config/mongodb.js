import mongoose from "mongoose";

const connectDB = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI is not configured");
  }

  mongoose.connection.on("connected", () =>
    console.log(`Database Connected: ${mongoose.connection.name}`)
  );
  // Production indexes are created by versioned migrations (npm run migrate:up),
  // not implicitly at startup.
  await mongoose.connect(mongoUri, {
    autoIndex: process.env.NODE_ENV !== "production",
  });
};

export default connectDB;
