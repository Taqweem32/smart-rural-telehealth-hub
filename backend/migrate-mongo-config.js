// Configuration for versioned database migrations (migrate-mongo).
// Usage (from backend/): npm run migrate:status | migrate:up | migrate:down
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)) });

// Named exports as well as the default: migrate-mongo loads this file with
// require(), which on Node 22+ returns the ES module namespace object.
export const mongodb = {
  // Uses the database named in the connection string.
  url: process.env.MONGODB_URI,
  options: {},
};
export const migrationsDir = "migrations";
export const changelogCollectionName = "changelog";
export const lockCollectionName = "changelog_lock";
export const lockTtl = 300;
export const migrationFileExtension = ".js";
export const useFileHash = false;
export const moduleSystem = "esm";

export default {
  mongodb,
  migrationsDir,
  changelogCollectionName,
  lockCollectionName,
  lockTtl,
  migrationFileExtension,
  useFileHash,
  moduleSystem,
};
