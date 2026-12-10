import { createHash, createHmac } from "node:crypto";

// ICE servers for meeting calls (Phase 4B). They are issued by the API to an
// authenticated meeting participant, so TURN credentials never sit in a web
// app bundle (previously VITE_TURN_* values were built into the browser code).
//
//   STUN_URLS                 comma-separated; empty = Google's public STUN,
//                             "none" = no STUN server
//   TURN_URLS                 comma-separated turn:/turns: URLs; empty = no relay
//   TURN_SHARED_SECRET        coturn "use-auth-secret" / "static-auth-secret":
//                             short-lived credentials per participant (preferred)
//   TURN_USERNAME / TURN_CREDENTIAL
//                             fixed credentials from a hosted TURN provider,
//                             used only when no shared secret is set
//   TURN_CREDENTIAL_TTL_SECONDS  lifetime of shared-secret credentials
//                             (300-86400, default 3600)
//
// Without a relay, calls between two strict NATs (common on mobile data) may
// fail to connect; the meeting screen then says so instead of pretending.

export const defaultStunUrls = ["stun:stun.l.google.com:19302"];
export const defaultTurnCredentialTtlSeconds = 3600;

const urlList = (raw) =>
  typeof raw === "string"
    ? raw
        .split(",")
        .map((item) => item.trim())
        .filter((item) => /^(stuns?|turns?):/i.test(item))
    : [];

export const turnCredentialTtlSeconds = () => {
  const value = Number(process.env.TURN_CREDENTIAL_TTL_SECONDS);
  return Number.isInteger(value) && value >= 300 && value <= 86400
    ? value
    : defaultTurnCredentialTtlSeconds;
};

const stunUrls = () => {
  const raw = process.env.STUN_URLS;
  if (raw === undefined || raw.trim() === "") return defaultStunUrls;
  if (raw.trim().toLowerCase() === "none") return [];
  return urlList(raw);
};

// The TURN username must not reveal who is calling; use an opaque tag.
const opaqueTag = (participant) =>
  createHash("sha256")
    .update(`${participant?.role || ""}:${participant?.id || ""}`)
    .digest("hex")
    .slice(0, 16);

export const buildIceServers = (participant, now = Date.now()) => {
  const iceServers = [];
  const stun = stunUrls();
  if (stun.length) iceServers.push({ urls: stun });

  const turnUrls = urlList(process.env.TURN_URLS);
  const secret = process.env.TURN_SHARED_SECRET || "";
  const staticUsername = process.env.TURN_USERNAME || "";
  const staticCredential = process.env.TURN_CREDENTIAL || "";
  let relay = "none";
  let expiresAt = null;

  if (turnUrls.length && secret.length >= 16) {
    // TURN REST API convention (coturn): username "<expiry>:<tag>",
    // credential base64(HMAC-SHA1(secret, username)).
    const expiry = Math.floor(now / 1000) + turnCredentialTtlSeconds();
    const username = `${expiry}:${opaqueTag(participant)}`;
    const credential = createHmac("sha1", secret).update(username).digest("base64");
    iceServers.push({ urls: turnUrls, username, credential });
    relay = "temporary";
    expiresAt = new Date(expiry * 1000).toISOString();
  } else if (turnUrls.length && staticUsername && staticCredential) {
    iceServers.push({ urls: turnUrls, username: staticUsername, credential: staticCredential });
    relay = "static";
  }

  return { iceServers, relay, expiresAt };
};
