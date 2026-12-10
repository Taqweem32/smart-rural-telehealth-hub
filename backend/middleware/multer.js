import multer from "multer";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs";
import { tmpdir } from "node:os";
import { baseMimeType, maxVoiceNoteBytes, voiceNoteTypes } from "../utils/voiceNotes.js";

export const maxImageUploadBytes = 5 * 1024 * 1024;

const imageExtensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const storage = multer.diskStorage({
  destination: tmpdir(),
  // A random name prevents concurrent uploads that share an original file
  // name from overwriting each other, and keeps client-supplied names off disk.
  filename: (req, file, callback) => {
    callback(null, `upload-${randomUUID()}${imageExtensions[file.mimetype]}`);
  },
});

export const imageFileFilter = (req, file, callback) => {
  if (!imageExtensions[file.mimetype]) {
    return callback(new Error("Only JPG, PNG, or WebP images are allowed"));
  }
  callback(null, true);
};

const upload = multer({
  storage,
  limits: { fileSize: maxImageUploadBytes, files: 1 },
  fileFilter: imageFileFilter,
});

// Removes the temporary file once the response is finished (or the client
// disconnects), so uploaded images never accumulate in the temp directory.
export const removeTemporaryUpload = (req, res, next) => {
  const cleanup = () => {
    res.off("finish", cleanup);
    res.off("close", cleanup);
    if (req.file?.path) unlink(req.file.path, () => {});
  };
  res.on("finish", cleanup);
  res.on("close", cleanup);
  next();
};

export const describeUploadError = (error) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return "Images must be 5 MB or smaller";
    }
    return "Upload a single JPG, PNG, or WebP image";
  }
  if (String(error?.message).startsWith("Only JPG")) return error.message;
  return null;
};

// These routes report failures as { success: false } with HTTP 200, which is
// what their existing frontend callers display, so upload errors follow suit.
const singleImage = (fieldName) => {
  const parse = upload.single(fieldName);
  return (req, res, next) =>
    parse(req, res, (error) => {
      if (!error) return next();
      const message = describeUploadError(error);
      if (!message) return next(error);
      return res.json({ success: false, message });
    });
};

// Use as: router.post(path, authMiddleware, uploadImage("image"), handler)
// so that the request is authenticated before any file is written to disk.
export const uploadImage = (fieldName) => [
  singleImage(fieldName),
  removeTemporaryUpload,
];

// Phase 5B: one patient document (PDF, JPG or PNG, up to 10 MB) kept in
// memory only, never written to the API server's disk. The controller checks
// the file's real type by its first bytes (utils/documentStorage.js).
// Use after the auth middleware. Errors answer 400 with a user-facing message.
const documentTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (req, file, callback) => {
    if (!documentTypes.has(file.mimetype)) {
      return callback(new Error("Upload a PDF, JPG or PNG file of up to 10 MB"));
    }
    callback(null, true);
  },
});

export const uploadDocument = (fieldName) => {
  const parse = documentUpload.single(fieldName);
  return (req, res, next) =>
    parse(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError || String(error?.message).startsWith("Upload a PDF")) {
        return res.status(400).json({
          success: false,
          message: "Upload a PDF, JPG or PNG file of up to 10 MB",
        });
      }
      return next(error);
    });
};

// Voice messages in the appointment chat: one short audio clip (up to 3 MB)
// kept in memory only. The controller checks the real type by its first
// bytes (utils/voiceNotes.js). Use after the auth middleware.
const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxVoiceNoteBytes, files: 1, fields: 5 },
  fileFilter: (req, file, callback) => {
    if (!voiceNoteTypes.includes(baseMimeType(file.mimetype))) {
      return callback(new Error("This voice message could not be read. Please record it again."));
    }
    callback(null, true);
  },
});

export const uploadVoiceNote = (fieldName) => {
  const parse = voiceUpload.single(fieldName);
  return (req, res, next) =>
    parse(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        return res.status(400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? "Voice messages can be up to 3 MB"
              : "Record a voice message to send",
        });
      }
      if (String(error?.message).startsWith("This voice message")) {
        return res.status(400).json({ success: false, message: error.message });
      }
      return next(error);
    });
};

export default upload;
