# Deployment (Phase 9)

How to run the platform on one Linux server (a VPS) with Docker Compose.
Nothing here has been deployed yet: the images and the compose stack were
written on a computer without Docker. What was checked, and what still needs
a first real run, is listed at the end. This is not a certified clinical
system; a production launch also needs the legal review listed in
`docs/roadmap.md`.

## What runs

| Service | Image | Purpose |
|---|---|---|
| `caddy` | `caddy:2.8` | HTTPS for the three domains (Let's Encrypt certificates, renewed automatically), security headers, JSON access logs. The only service with open ports (80, 443). |
| `frontend` | built from `deploy/web.Dockerfile` (`APP=frontend`) | Patient app, served by unprivileged nginx on 8080. |
| `admin` | `deploy/web.Dockerfile` (`APP=admin`) | Staff portal (admin, doctor, hub, lab and pharmacy staff). |
| `backend` | built from `backend/Dockerfile` | API and meeting sockets, as the `node` user. Health check: `GET /health/ready`. |
| `mongo` | `mongo:7.0` | Database as single-member replica set `rs0` (transactions available), with authentication and a key file. Not reachable from outside. |
| `mongo-key`, `mongo-setup` | `mongo:7.0` | One-off helpers: create the key file and the replica set the first time; they do nothing later. |
| `migrate` (profile `tools`) | backend image | `npm run migrate:up`. |
| `backup` (profile `tools`) | `mongo:7.0` | `mongodump` to `deploy/backups/`. |
| `coturn` (profile `turn`) | `coturn/coturn:4.6` | Optional own TURN relay for calls on strict networks. |

The API uses its own MongoDB account (`MONGO_APP_USER`), which can only read
and write the application database. The root account is for backups.

## What you need

- A Linux VPS (2 vCPU, 4 GB RAM is a reasonable start) with Docker Engine and
  the Compose plugin.
- Three DNS names pointing to the server, e.g. `app.`, `portal.` and `api.`
  of your domain.
- Ports 80 and 443 (TCP, and 443/UDP) open. For the TURN relay also 3478
  (UDP and TCP) and 49160–49200/UDP.
- Optional accounts, as before: Cloudinary (documents and images), Groq /
  Gemini (AI assistant). No SMS, email or payment gateway is integrated.

## First start

On the server, in a copy of this repository:

```sh
cd deploy
cp .env.example .env                 # domains, IMAGE_TAG, MongoDB passwords
cp backend.env.example backend.env   # JWT_SECRET, first admin, Cloudinary, AI keys
openssl rand -hex 32                 # run once per password / secret
docker compose build
docker compose up -d
docker compose run --rm migrate      # create indexes (every release)
docker compose ps                    # all services "healthy" / "running"
curl https://api.example.pk/health   # {"status":"ok","version":"<IMAGE_TAG>"}
```

Then sign in to the staff portal with `ADMIN_EMAIL` / `ADMIN_PASSWORD`,
change the password when asked, and remove both lines from `backend.env`
(`docker compose up -d backend` to apply). The server warns while
`ADMIN_PASSWORD` is still set.

The production start-up check stops the API if `JWT_SECRET` is missing or
shorter than 32 characters, or if the database or origins are not set; the
log says which (`docker compose logs backend`).

## Releases and rollback

Each release has a tag (`IMAGE_TAG`, e.g. `v1.2.0`). Images are tagged with
it, and `/health` reports it.

- **Build on the server:** set the new `IMAGE_TAG`, `git pull`,
  `docker compose build`, `docker compose up -d`, `docker compose run --rm migrate`.
- **Or use published images:** pushing a tag `v1.2.0` to GitHub runs
  `.github/workflows/release.yml`, which publishes
  `ghcr.io/<owner>/srths/{backend,frontend,admin}:v1.2.0`. It needs the
  repository variables `API_DOMAIN`, `APP_DOMAIN`, `ADMIN_DOMAIN` (the web
  apps have the API address built in). On the server set
  `IMAGE_PREFIX=ghcr.io/<owner>/srths` and use `docker compose pull`
  instead of `build`. If the packages are private, `docker login ghcr.io`
  first.
- **Rollback:** set `IMAGE_TAG` back to the previous tag and run
  `docker compose up -d`. Migrations only add indexes and are not undone by
  a rollback; if one must be reversed, take a backup and run
  `docker compose run --rm migrate npm run migrate:down` (one step back).

The API stops gracefully on `docker compose stop` / `up -d`: it stops taking
new connections, lets running requests finish, closes the meeting sockets and
the database, and exits (limit `SHUTDOWN_TIMEOUT_MS`, default 10 s; compose
waits 20 s). An ongoing call reconnects when the new API is up.

## Backups

```sh
docker compose run --rm backup       # deploy/backups/hms-<UTC time>.archive.gz
```

Run it daily (e.g. a cron job on the server) and copy the files off the
server: a backup on the same disk does not survive losing the server. The
files hold patient data; keep them encrypted and access-controlled.

Restore (stops nothing by itself; stop the API first):

```sh
docker compose stop backend
docker compose run --rm --entrypoint sh backup -c \
  'mongorestore --host mongo -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
   --authenticationDatabase admin --gzip --archive=/backups/<file> --drop'
docker compose up -d backend
```

`--drop` replaces the current collections with the backup's: only run it
when that is intended. Test a restore on a spare machine before relying on
backups.

Uploaded documents live in Cloudinary, not in these backups.

## Calls (TURN)

Calls work peer-to-peer with STUN. Patients on mobile networks often need a
TURN relay. Either:

- run the included relay: set `TURN_SHARED_SECRET` and `TURN_EXTERNAL_IP` in
  `deploy/.env`, set `TURN_URLS` in `backend.env`
  (`turn:api.example.pk:3478?transport=udp,turn:api.example.pk:3478?transport=tcp`),
  open the ports, and `docker compose --profile turn up -d`; or
- use a hosted TURN provider (`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`
  in `backend.env`).

TURN over TLS (`turns:` on 5349) is not set up; it needs a certificate for
coturn.

## Monitoring

What exists:

- `GET https://<api>/health` (process up, release tag) and `/health/ready`
  (database connected, 503 otherwise). Docker health checks use them and
  restart policies restart failed containers.
- Logs: `docker compose logs -f backend` (application), `caddy` (JSON access
  log). Container logs are rotated (5 × 10 MB per service).
- The admin portal's Analytics and AI assistant pages show usage totals.

Recommended, not set up (needs an outside service): an uptime monitor
calling `/health/ready` every minute and alerting by email/SMS, and
off-server log storage. No error tracking service is integrated.

## Not covered yet

- Several API instances: meeting sockets and rate limits are kept in one
  process's memory. Scaling out needs Redis (Socket.IO adapter, shared rate
  limits); one API container is the supported setup.
- Cookie sessions and CSRF: the apps keep using tokens in request headers
  (the apps are on separate domains).
- The old `vercel.json` files are left in place but are not used by this
  setup; the Vercel layout cannot run the sockets or the reminder job.

## What was checked (2026-11-28)

Docker is not installed on the development computer, so the images and the
stack have **not been built or started**. Checked instead:

- The compose file and both workflows parse as YAML (with all 10 services).
- The API as the image contains it (no `.env`, no tests or seed script) in
  production mode: refuses to start without settings; with settings answers
  `/health` with the release tag and `/health/ready` with 503 until the
  database is connected, then exits with a failure code when it cannot be.
- The MongoDB setup steps by hand on a temporary MongoDB 8 server: users
  created first, then restarted as replica set `rs0` with a key file;
  creating the replica set twice is harmless; a multi-document transaction
  works as the app user; all 16 migrations applied as the app user through
  the replica-set connection string; the API became ready in 4 s.
- Both web apps build with production addresses (no `localhost` left in the
  bundles; `hub-sw.js` included).
- Graceful shutdown by unit tests (Windows cannot send SIGTERM).

To check on the first real run: `docker compose build` (CI also builds the
images on every push), certificates issued by Caddy, the `mongo-key` /
`mongo-setup` helpers on a fresh volume, a call through coturn, a backup and
a restore.
