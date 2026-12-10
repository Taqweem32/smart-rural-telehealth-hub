import rateLimit from "express-rate-limit";

// Removes keys that MongoDB would interpret as query operators ("$gt") or
// nested paths ("a.b") from client-supplied objects, so request data can never
// change the shape of a database query. No legitimate client payload uses them.
export const removeOperatorKeys = (value, depth = 0) => {
  if (depth > 20 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    value.forEach((item) => removeOperatorKeys(item, depth + 1));
    return value;
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith("$") || key.includes(".")) {
      delete value[key];
    } else {
      removeOperatorKeys(value[key], depth + 1);
    }
  }
  return value;
};

export const stripMongoOperators = (req, res, next) => {
  removeOperatorKeys(req.body);
  removeOperatorKeys(req.query);
  removeOperatorKeys(req.params);
  next();
};

export const noStore = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
  next();
};

const limitReached = (message) => (req, res, next, options) =>
  res.status(options.statusCode).json({ success: false, message });

const normalisedEmail = (req) =>
  typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

// Login and registration: keyed by client IP + submitted email, so one hub
// sharing a single public IP does not lock out every staff member at once.
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${normalisedEmail(req)}`,
  handler: limitReached(
    "Too many sign-in attempts. Please wait 15 minutes and try again."
  ),
});

// Broad ceiling per IP for the whole API, generous enough for a busy hub.
export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limitReached("Too many requests. Please slow down and try again shortly."),
});

// AI assistant: a short-window ceiling per IP on top of the daily message
// limit, so one client cannot burst through the free provider quota.
// ASSISTANT_RATE_LIMIT_PER_MINUTE (1-120, default 12) is read per request.
export const assistantRateLimitPerMinute = (env = process.env) => {
  const value = Number(env.ASSISTANT_RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(value) && value >= 1 && value <= 120 ? value : 12;
};

export const assistantRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => assistantRateLimitPerMinute(),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limitReached("Too many requests. Please slow down and try again shortly."),
});

export const authRateLimitedPaths = [
  "/api/user/login",
  "/api/user/register",
  "/api/doctor/login",
  "/api/doctor/register",
  "/api/admin/login",
  "/api/hub-staff/login",
  "/api/lab-staff/login",
  "/api/pharmacy-staff/login",
];
