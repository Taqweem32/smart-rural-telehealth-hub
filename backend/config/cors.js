// Single source of truth for which web-app origins may call the API and open
// Socket.IO connections.

const developmentOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
];

export const isProduction = () => process.env.NODE_ENV === "production";

export const getAllowedOrigins = () => {
  const configured = (process.env.CLIENT_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (configured.length) return configured;
  return isProduction() ? [] : developmentOrigins;
};

// Requests without an Origin header (curl, server-to-server, health checks)
// are not browser cross-origin requests and are allowed through; browsers
// always send Origin on cross-origin calls, which is what CORS governs.
export const isOriginAllowed = (origin) =>
  !origin || getAllowedOrigins().includes(origin.replace(/\/+$/, ""));

export const corsOrigin = (origin, callback) =>
  callback(null, isOriginAllowed(origin));

export const warnAboutOriginConfiguration = () => {
  if (process.env.CLIENT_ORIGINS?.trim()) return;
  if (isProduction()) {
    console.error(
      "CLIENT_ORIGINS is not set: browser requests from every web origin will be refused."
    );
  } else {
    console.warn(
      `CLIENT_ORIGINS is not set: allowing local development origins only (${developmentOrigins.join(", ")}).`
    );
  }
};
