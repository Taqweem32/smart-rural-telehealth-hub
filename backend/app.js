import express from "express";
import multer from "multer";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import { corsOrigin } from "./config/cors.js";
import { addMessageCodes } from "./middleware/messageCodes.js";
import {
  apiRateLimiter,
  authRateLimitedPaths,
  authRateLimiter,
  noStore,
  stripMongoOperators,
} from "./middleware/security.js";
import adminRouter from "./routes/adminRoute.js";
import doctorRouter from "./routes/doctorRoute.js";
import userRouter from "./routes/userRoute.js";
import meetingRouter from "./routes/meetingRoute.js";
import hubRouter from "./routes/hubRoute.js";
import hubStaffRouter from "./routes/hubStaffRoute.js";
import serviceProviderRouter from "./routes/serviceProviderRoute.js";
import labRouter from "./routes/labRoute.js";
import labStaffRouter from "./routes/labStaffRoute.js";
import pharmacyRouter from "./routes/pharmacyRoute.js";
import pharmacyStaffRouter from "./routes/pharmacyStaffRoute.js";
import notificationRouter from "./routes/notificationRoute.js";
import paymentRouter from "./routes/paymentRoute.js";
import forumRouter from "./routes/forumRoute.js";
import assistantRouter from "./routes/assistantRoute.js";

// App Config
export const createApp = () => {
  const app = express();
  app.disable("x-powered-by");
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
  if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
    app.set("trust proxy", trustProxyHops);
  }

  // Middlewares
  app.use(addMessageCodes);
  app.use(helmet());
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json({ limit: "100kb" }));
  app.use(stripMongoOperators);
  app.use(authRateLimitedPaths, authRateLimiter);
  app.use("/api", apiRateLimiter);
  // Phase 8A: API responses can hold health and account data; browsers and
  // proxies must not keep copies of them.
  app.use("/api", noStore);

  // Health checks (no authentication, no data)
  app.get("/health", (req, res) => {
    // Phase 9: the release tag baked into the image (APP_VERSION), so a
    // deploy or rollback can be confirmed. Only a plain tag is ever shown.
    const version = String(process.env.APP_VERSION || "");
    res.status(200).json({ status: "ok", ...(/^[\w.+-]{1,64}$/.test(version) ? { version } : {}) });
  });
  app.get("/health/ready", (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "unavailable", database: ready });
  });

  // Api Endpoints
  app.use("/api/admin", adminRouter);
  app.use("/api/doctor", doctorRouter);
  app.use("/api/user", userRouter);
  app.use("/api/meeting", meetingRouter);
  app.use("/api/hub", hubRouter);
  app.use("/api/hub-staff", hubStaffRouter);
  app.use("/api/service-providers", serviceProviderRouter);
  app.use("/api/labs", labRouter);
  app.use("/api/lab-staff", labStaffRouter);
  app.use("/api/pharmacies", pharmacyRouter);
  app.use("/api/pharmacy-staff", pharmacyStaffRouter);
  app.use("/api/notifications", notificationRouter);
  app.use("/api/payments", paymentRouter);
  app.use("/api/forum", forumRouter);
  app.use("/api/assistant", assistantRouter);

  app.get("/", (req, res) => {
    res.status(200).send("API Working");
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const statusCode =
      error.type === "entity.too.large"
        ? 413
        : error.type === "entity.parse.failed"
          ? 400
          : error instanceof multer.MulterError ||
              String(error.message).includes("Only JPG")
            ? 400
            : 500;
    // Client mistakes (bad JSON, oversized body, rejected upload) are expected;
    // only unexpected failures are logged with their stack.
    if (statusCode >= 500) console.error(error);
    res.status(statusCode).json({
      success: false,
      message:
        statusCode === 413
          ? "The request is too large"
          : statusCode === 400
            ? error.type === "entity.parse.failed"
              ? "The request body is not valid JSON"
              : error.message
            : "An unexpected server error occurred",
    });
  });

  return app;
};
