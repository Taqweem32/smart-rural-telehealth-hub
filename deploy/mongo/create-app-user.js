// Phase 9: runs once, when the MongoDB data volume is first created
// (docker-entrypoint-initdb.d). Creates the API's own account, which can
// read and write only the application database; the root account is kept
// for backups and administration.
const dbName = process.env.MONGO_APP_DB;
const user = process.env.MONGO_APP_USER;
const password = process.env.MONGO_APP_PASSWORD;
if (!dbName || !user || !password) {
  throw new Error("MONGO_APP_DB, MONGO_APP_USER and MONGO_APP_PASSWORD must be set");
}
db.getSiblingDB(dbName).createUser({
  user,
  pwd: password,
  roles: [{ role: "readWrite", db: dbName }],
});
print(`Created the application user for database ${dbName}`);
