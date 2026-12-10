import { v2 as cloudinary } from "cloudinary";

// Phase 5B: private storage for patient documents scanned at a hub.
//
// Files go to Cloudinary as "authenticated" assets (not reachable by a public
// URL) and are opened only through signed links that expire after
// `documentLinkSeconds`. Without CLOUDINARY_NAME / CLOUDINARY_API_KEY /
// CLOUDINARY_SECRET_KEY the feature is switched off (the API answers 503);
// nothing is ever stored on the API server's disk.

export const maxDocumentBytes = 10 * 1024 * 1024;
export const documentLinkSeconds = 15 * 60;

// Accepted types, checked by the file's first bytes, not by the name or the
// browser-supplied type.
const signatures = [
  { contentType: "application/pdf", resourceType: "raw", format: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { contentType: "image/png", resourceType: "image", format: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { contentType: "image/jpeg", resourceType: "image", format: "jpg", bytes: [0xff, 0xd8, 0xff] },
];

export const detectDocumentType = (buffer) => {
  if (!Buffer.isBuffer(buffer)) return null;
  return (
    signatures.find(({ bytes }) =>
      buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte)
    ) || null
  );
};

export const documentStorageConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_SECRET_KEY
  );

// Exposed as an object so tests can replace the provider calls.
export const documentStorage = {
  async store(buffer, { folder, type }) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: type.resourceType,
          type: "authenticated",
          allowed_formats: type.resourceType === "raw" ? ["pdf"] : ["jpg", "jpeg", "png"],
        },
        (error, result) => (error ? reject(error) : resolve(result))
      );
      stream.end(buffer);
    });
  },
  signedUrl(storage, expiresAt) {
    return cloudinary.utils.private_download_url(storage.publicId, storage.format, {
      resource_type: storage.resourceType,
      type: "authenticated",
      expires_at: Math.floor(expiresAt.getTime() / 1000),
    });
  },
};
