import { codeForMessage } from "../utils/messageCodes.js";

// One response format: every JSON body with a known `message` also carries a
// stable `messageCode` (see utils/messageCodes.js). `code` keeps its existing
// meaning (auth/session categories such as SESSION_EXPIRED) and is never
// overwritten. Status codes and the rest of the body are unchanged.
//
// Phase 8A: a failure message that is not a listed user-facing message is
// raw internal text (a database or library error passed on with
// `error.message`). It is replaced by the generic message so internal
// details never reach a browser; the original is logged on the server.
export const genericFailureMessage = "An unexpected server error occurred";

export const withMessageCode = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  if (body.messageCode !== undefined) return body;
  const messageCode = codeForMessage(body.message);
  if (messageCode) return { ...body, messageCode };
  if (typeof body.message === "string" && body.message && body.success !== true) {
    console.error("Unlisted failure message replaced:", body.message);
    return {
      ...body,
      message: genericFailureMessage,
      messageCode: codeForMessage(genericFailureMessage),
    };
  }
  return body;
};

export const addMessageCodes = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => json(withMessageCode(body));
  next();
};
