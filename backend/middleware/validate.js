import { z } from "zod";

// Request validation with zod. A schema's custom messages must be existing
// user-facing messages (utils/messageCodes.js) so the apps can translate them.
//
//   router.post("/x", validate({ body: schema }), controller)
//
// On success the parsed (trimmed, coerced) values replace req.body / adds
// req.validQuery; unknown keys are dropped. On failure the response keeps the
// route's existing contract: `status` defaults to 400, legacy routes that
// answer failures with HTTP 200 pass { status: 200 }. The body is
// { success: false, message, fields: [{ path, message }] } where `message` is
// the first problem.
export const validate =
  ({ body, query, status = 400, message } = {}) =>
  (req, res, next) => {
    const problems = [];
    if (body) {
      const result = body.safeParse(req.body ?? {});
      if (result.success) req.body = result.data;
      else problems.push(...result.error.issues);
    }
    if (query) {
      const result = query.safeParse(req.query ?? {});
      // Express 5-safe: req.query may be read-only, so parsed values go here.
      if (result.success) req.validQuery = result.data;
      else problems.push(...result.error.issues);
    }
    if (!problems.length) return next();
    const fields = problems.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    return res.status(status).json({
      success: false,
      message: message || fields[0].message,
      fields,
    });
  };

// Shared field schemas. Each carries a user-facing message.
export const fields = {
  email: (msg = "Please Enter a valid Email") =>
    z.string({ error: msg }).trim().toLowerCase().max(254, { error: msg }).pipe(z.email({ error: msg })),
  // Sign-in passwords are only shape-checked; strength rules apply on creation.
  loginPassword: (msg) => z.string({ error: msg }).min(1, { error: msg }).max(200, { error: msg }),
  objectId: (msg) => z.string({ error: msg }).regex(/^[a-f\d]{24}$/i, { error: msg }),
};
