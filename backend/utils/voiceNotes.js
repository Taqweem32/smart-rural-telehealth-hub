// Voice messages in the appointment chat (WhatsApp-style). A participant
// records a short clip in the browser and sends it; it is not a recording of
// the consultation. Clips are kept privately in the database (no public URL)
// and played only by the appointment's patient and doctor.

export const maxVoiceNoteBytes = 3 * 1024 * 1024;
export const maxVoiceNoteSeconds = 120;
export const maxVoiceNotesPerSender = 60;

// What browsers' MediaRecorder produces: Chrome/Firefox WebM or Ogg (Opus),
// Safari MP4 (AAC). The browser's declared type is only a first filter.
export const voiceNoteTypes = ["audio/webm", "audio/ogg", "audio/mp4"];

export const baseMimeType = (value) =>
  typeof value === "string" ? value.split(";")[0].trim().toLowerCase() : "";

// The real type, read from the clip's first bytes.
export const detectAudioType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return "audio/webm";
  }
  if (buffer.toString("latin1", 0, 4) === "OggS") return "audio/ogg";
  if (buffer.toString("latin1", 4, 8) === "ftyp") return "audio/mp4";
  return null;
};

// Duration reported by the recorder, in whole seconds (1 to 120), or null.
export const voiceNoteDuration = (value) => {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > maxVoiceNoteSeconds) return null;
  return seconds;
};
