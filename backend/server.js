import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import connectDB from "./config/mongodb.js";
import connectCloudinary from "./config/cloudinary.js";
import { warnAboutOriginConfiguration } from "./config/cors.js";
import { checkConfiguration } from "./config/startupChecks.js";
import initializeMeetingSocket from "./socket/meetingSocket.js";
import { startReminderJob } from "./utils/appointmentReminders.js";
import mongoose from "mongoose";
import { createShutdown, shutdownTimeoutMs } from "./utils/shutdown.js";

dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)) });

// App Config (environment values are read lazily, after dotenv has loaded)
const app = createApp();
const port = process.env.PORT || 4000;
const server = createServer(app);
const io = initializeMeetingSocket(server);
app.set("io", io);
// Background timers stopped on shutdown.
const timers = [];

// The HTTP server starts listening immediately so /health (liveness) and
// /health/ready (database readiness, 503 until connected) can be probed by a
// process manager. Database calls made before the connection is ready are
// buffered by Mongoose. If the database cannot be reached, the process exits
// with a failure code so the process manager can restart it.
const startServer = async () => {
  try {
    if (!checkConfiguration()) {
      throw new Error("Unsafe or missing configuration (see the messages above)");
    }
    warnAboutOriginConfiguration();
    await connectCloudinary();
    server.listen(port, () => console.log("Server Started ", port));
    await connectDB();
    timers.push(startReminderJob());
  } catch (error) {
    console.error("Server startup failed:", error);
    server.close();
    process.exit(1);
  }
};

// Phase 9: finish running requests and close connections on SIGTERM/SIGINT
// (docker stop, Ctrl+C) instead of dropping them.
const shutdown = createShutdown({
  server,
  io,
  database: mongoose.connection,
  timers,
  timeoutMs: shutdownTimeoutMs(),
});
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

startServer();
