import axios from "axios";

// Codes the API returns when the signed-in session can no longer be used.
const sessionEndedCodes = new Set([
  "AUTH_INVALID",
  "SESSION_EXPIRED",
  "ACCOUNT_DISABLED",
]);

const readHeader = (headers, name) => {
  if (!headers) return undefined;
  return typeof headers.get === "function" ? headers.get(name) : headers[name];
};

// Non-2xx API responses (429 rate limit, 400 validation, 403, 500 ...) still
// carry a user-facing { message }. Copy it onto error.message so existing
// `toast(t(error.message))` handlers show it instead of
// "Request failed with status code ...".
//
// When a request sent with the patient token is refused because the session
// ended (expired, revoked, account disabled), the stored token is cleared and
// the patient is sent to sign in again instead of seeing repeated errors.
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
      const sentToken = readHeader(error?.config?.headers, "token");
      // Only the stored sign-in token ends the session; hub patient rooms
      // send their own short-lived meeting token and keep their own errors.
      if (
        sessionEndedCodes.has(code) &&
        sentToken &&
        sentToken === localStorage.getItem("token") &&
        !String(error?.config?.url || "").endsWith("/logout")
      ) {
        localStorage.removeItem("token");
        if (window.location.pathname !== "/login") {
          window.location.assign("/login");
        }
      }
      return Promise.reject(error);
    }
  );
