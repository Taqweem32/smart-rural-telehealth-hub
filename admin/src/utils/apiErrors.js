import axios from "axios";
import { changePasswordPath, markPasswordChangeRequired } from "./passwordChange.js";

// Codes the API returns when the signed-in session can no longer be used.
const sessionEndedCodes = new Set([
  "AUTH_INVALID",
  "SESSION_EXPIRED",
  "ACCOUNT_DISABLED",
]);

// Request header -> stored token key and the page to sign in again.
const portalSessions = [
  { header: "atoken", storageKey: "aToken", signInPath: "/" },
  { header: "dtoken", storageKey: "dToken", signInPath: "/" },
  { header: "htoken", storageKey: "hToken", signInPath: "/hub-login" },
  { header: "ltoken", storageKey: "lToken", signInPath: "/lab-login" },
  { header: "phtoken", storageKey: "phToken", signInPath: "/pharmacy-login" },
];

const readHeader = (headers, name) => {
  if (!headers) return undefined;
  return typeof headers.get === "function" ? headers.get(name) : headers[name];
};

// Non-2xx API responses (429 rate limit, 400 validation, 403, 500 ...) still
// carry a user-facing { message }. Copy it onto error.message so existing
// `toast.error(t(error.message))` handlers show it instead of
// "Request failed with status code ...".
//
// When a request is refused because its session ended (expired, revoked,
// account disabled), the matching stored token is cleared and the page is
// reloaded on the sign-in screen so every context starts signed out.
export const installApiErrorMessages = (client = axios) =>
  client.interceptors.response.use(
    (response) => response,
    (error) => {
      const message = error?.response?.data?.message;
      if (typeof message === "string" && message.trim()) {
        error.message = message;
      }
      // Stable code for translating the message (see shared/serverMessages.js).
      const messageCode = error?.response?.data?.messageCode;
      if (typeof messageCode === "string") error.messageCode = messageCode;
      const code = error?.response?.data?.code;
      const isLogout = String(error?.config?.url || "").endsWith("/logout");
      // Phase 8A: an admin-set password must be replaced before anything else.
      if (code === "PASSWORD_CHANGE_REQUIRED") {
        markPasswordChangeRequired();
        if (window.location.pathname !== changePasswordPath) {
          window.location.assign(changePasswordPath);
        }
      }
      if (sessionEndedCodes.has(code) && !isLogout) {
        const portal = portalSessions.find(({ header }) =>
          readHeader(error?.config?.headers, header)
        );
        if (portal) {
          localStorage.removeItem(portal.storageKey);
          window.location.assign(portal.signInPath);
        }
      }
      return Promise.reject(error);
    }
  );
