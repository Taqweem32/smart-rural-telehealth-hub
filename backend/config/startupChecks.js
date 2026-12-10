// Phase 8A: configuration checked once at start-up. In production an unsafe
// setting stops the server (the process manager reports the failure);
// elsewhere the same findings are printed as warnings.
export const minimumJwtSecretLength = 32;

export const configurationFindings = (env = process.env) => {
  const production = env.NODE_ENV === "production";
  const errors = [];
  const warnings = [];
  const secret = env.JWT_SECRET || "";
  if (!secret) errors.push("JWT_SECRET is not set");
  else if (secret.length < minimumJwtSecretLength) {
    (production ? errors : warnings).push(
      `JWT_SECRET is shorter than ${minimumJwtSecretLength} characters`
    );
  }
  if (!env.MONGODB_URI) errors.push("MONGODB_URI is not set");
  if (production) {
    if (!String(env.CLIENT_ORIGINS || "").trim()) errors.push("CLIENT_ORIGINS is not set");
    if (env.ACCEPT_LEGACY_TOKENS === "true") {
      warnings.push("ACCEPT_LEGACY_TOKENS=true accepts tokens without server sessions; turn it off");
    }
    if (env.PAYMENT_MODE === "demo") {
      warnings.push("PAYMENT_MODE=demo is ignored in production (no test payments)");
    }
    if (env.ADMIN_PASSWORD) {
      warnings.push("ADMIN_PASSWORD is set; remove it once the first administrator exists");
    }
  }
  return { errors, warnings };
};

// Returns false when the server must not start. Never prints secret values.
export const checkConfiguration = (env = process.env, log = console) => {
  const { errors, warnings } = configurationFindings(env);
  for (const warning of warnings) log.warn(`Configuration warning: ${warning}`);
  for (const error of errors) log.error(`Configuration error: ${error}`);
  return errors.length === 0;
};
