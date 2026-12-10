# Roadmap and progress

Approved Nov 2026. Each phase ends with: build, full test run, regression
check, docs update, and a report of completed vs remaining work.

## Key decisions (approved)

1. Keep MongoDB; run as a replica set for transactions; versioned migrations
   with `migrate-mongo`; indexes, validation, pagination, soft delete, audit log.
2. One `accounts` identity collection with roles + permissions (RBAC);
   httpOnly cookie sessions with expiry/refresh; CSRF; OTP-ready login;
   existing user/doctor IDs preserved.
3. Express + JavaScript kept; incremental move to domain modules.
4. Patient app kept; portal split into role shells; shared workspace package;
   key-based i18n.
5. Existing WebRTC kept + coturn TURN, waiting room, reconnection, audio-only.
6. Redis + BullMQ for jobs, rate limiting and Socket.IO scaling.
7. Payment provider abstraction; no faked transactions.
8. Offline-aware hub PWA with idempotent, versioned sync.
9. Storage abstraction; medical files only via short-lived signed links.
10. Docker Compose on a VPS; GitHub Actions CI; tagged-image rollback.

## Phase status

| Phase | Status |
|---|---|
| 1. Audit, CLAUDE.md, architecture docs, env examples, migration tooling | ✅ Done |
| 2A. Request hardening (CORS allowlist, helmet, rate limits, operator stripping, body limit), health endpoints, readable client errors, index migration | ✅ Done |
| 2B. Server-side sessions with expiry + revocation, DB admin accounts + RBAC, audit log, open medium-risk bugs, dependency audit | ✅ Done (see notes for what moved) |
| 3A. Patient & doctor features: health profile, family members, rescheduling, doctor credentials + admin verification, patient reviews + moderation, follow-up advice, printable records, admin-accounts and audit-log screens | ✅ Done (patient and doctor flows checked in a local browser on 2026-11-23; admin screens not yet) |
| 3B. Accounts registry, request validation (zod), one error format with message codes, shared web folder, Vite 8 / React Router 7, doctor earnings view | ✅ Done (patient and doctor flows checked in a local browser on 2026-11-23; see notes) |
| 4A. Appointment engine: working hours, days off, bookable slots, consultation types (video/audio/clinic), appointment status, no-shows, cancellation cutoff, follow-ups | ✅ Done (browser-checked locally; see notes) |
| 4B. Telemedicine: shared meeting screen, waiting room and connection status, reconnection, audio/video controls, server-issued TURN credentials, instant consultations | ✅ Done (browser-checked locally without real cameras; see notes) |
| 5A. Hub visit workflow: staff roles, check-in with identity check, nurse vitals, patient-reported history, ready-for-doctor, discharge, doctor's hub intake view, offline queue with idempotent versioned sync, offline app shell | ✅ Done (browser-checked locally, including a server outage; see notes) |
| 5B. Hub equipment and resources, secure document uploads, hub rescheduling, hub utilization analytics | ✅ Done (browser-checked locally; real file storage not exercised, see notes) |
| 6A. Laboratory | Done |
| 6B. Pharmacy | Done |
| 7A. Notifications: in-app inbox for patients and doctors, appointment / lab / pharmacy events, appointment reminders, SMS/email channel interface (no provider yet) | Done (browser-checked locally; see notes) |
| 7B. Payments: payment provider interface, payments ledger, online payment for visits, lab and pharmacy orders (test provider only; no real gateway), refunds due + admin Payments page | Done (browser-checked locally; see notes) |
| 7C. Platform analytics for admins | Done |
| 8A. Security hardening: password change for every role, forced change of admin-set passwords, token algorithm pinning, no raw error text to clients, no caching of API responses, start-up configuration check, meeting socket limits, legacy demo payment removed | Done (API and patient screen checked locally; see notes) |
| 8B. Automated testing: HTTP-level API suite, coverage report, CI workflow | Done (CI written, not yet run on GitHub) |
| 8C. Sharing records between doctors with patient consent | Done |
| Health forum (added on request): patients ask, doctors whose registration was checked answer; admin moderation | Done (browser-checked locally; see notes) |
| Voice messages in the meeting chat (added on request) | Done (unit + integration tested; recording not yet checked in a browser) |
| A1. AI assistant: core chat and safety (General and Medical modes, emergency card, personal-detail removal, daily limits) | Done (unit + integration tested; live Groq and Gemini answers checked in the browser 2026-11-24; see notes) |
| A2. AI assistant: website lookups (doctors, specialities, care hubs, lab tests, medicines in stock, how-to) with Book/Open cards | Done (unit + integration tested; live answers and cards checked in the browser 2026-11-24) |
| A3. AI assistant: trusted sources (MedlinePlus, U.S. drug labels) cited as [S1] with a Sources list | Done (unit + integration tested; live answers checked in the browser 2026-11-24) |
| A4. AI assistant: ask by voice, read answers aloud, search saved chats, save a chat as PDF, dark theme | Done (unit + integration tested; live speech-to-text and browser checks 2026-11-24) |
| A5. AI assistant: explain your own report or prescription (PDF or photo), with consent and a private mode | Done (unit + integration tested; live PDF and photo checks 2026-11-24; private mode not tested live) |
| A6. AI assistant: opt-in health details per chat, visit preparation, Wellness mode | Done (unit + integration tested; live checks 2026-11-24) |
| A7. AI assistant: admin page, supervisor test questions | Done (unit + integration tested; live check of 20 questions 2026-11-24; supervisor review still to do) |
| 9. Docker, deployment, monitoring, documentation | Done as files (not built or started: Docker is not installed on the development computer; see notes) |

## Done before the roadmap (security fixes)

- Admin token no longer embeds credentials; 12 h expiry; revoked on credential
  change (superseded in Phase 2B by database admin sessions).
- Role claims on all tokens; cross-role and hub-room token replay rejected.
- Uploads authenticated first, JPG/PNG/WebP ≤ 5 MB, random names, temp cleanup.

## Phase 2A notes

- Added: `app.js` (`createApp`), `config/cors.js`, `middleware/security.js`,
  `migrate-mongo-config.js`, `migrations/20261123000000-core-indexes.js`,
  `tests/hardening.test.js`, axios error interceptor in both web apps,
  `.env.example` files. Server now listens before the DB connects and exits
  with code 1 if the DB is unreachable. `npm start` runs `node` (use
  `npm run dev`/`npm run server` for auto-reload).
- Verified: 45/45 backend tests, both builds, both lints (6 pre-existing hook
  warnings), boot smoke test (`/health` 200, `/health/ready` 503 without DB).
- **Not yet run:** `npm run migrate:up` against a real database (no MongoDB was
  reachable on the dev machine). Run `npm run migrate:status`, then
  `migrate:up`, once a database is available.
- Breaking for deployments: production now refuses browser origins not listed
  in `CLIENT_ORIGINS`; behind a reverse proxy set `TRUST_PROXY_HOPS`.
- `npm audit` (Nov 2026): backend 15 (3 critical: mongoose, proxy-addr, tar),
  frontend 27 and admin 27 (1 critical: form-data). Most are fixable within
  current version ranges with `npm audit fix`; scheduled for Phase 2B once the
  project is under git so dependency upgrades can be rolled back.

## Phase 2B notes

- **Sessions:** `model/sessionModel.js`, `utils/sessions.js`. All four roles
  get expiring, revocable sessions (patient 7 d, doctor 12 h, admin 8 h, hub
  staff 12 h) and `POST /api/<role>/logout`. Disabling hub staff, rejecting
  or deleting a doctor, and changing an admin revoke their sessions.
- **Admin accounts + RBAC:** `model/adminModel.js`, `config/permissions.js`,
  `controllers/adminAccountController.js` (`/api/admin/admins`,
  `/admins/update`, `/me`, `/audit-logs`). Roles: super_admin, admin, viewer.
  Env credentials only bootstrap the first super admin. Safeguards: no
  self-demotion, at least one active super admin.
- **Audit log:** `model/auditLogModel.js`, `utils/audit.js`; covers sign-in,
  sign-out, denials, admin/doctor/hub/provider changes, cash payments, hub
  room tokens, clinical-record reads/writes (ids only).
- **Bugs fixed:** `addDoctor` (missing image crash, unguarded `JSON.parse`,
  email case, fee validation, duplicate email); `updateProfile` unguarded
  `JSON.parse`; login no longer reveals whether an email exists; meeting
  reconnect lockout (same participant now replaces their stale connection)
  and join race (per-room lock); cross-time-zone false booking conflicts
  (conflicts now use absolute time; legacy appointments without
  `scheduledAt` still compare wall-clock times); `reservedMeetingMinutes`
  pruned of entries older than a day; admin dashboard counts with
  `countDocuments` instead of loading every record.
- **Web apps:** session-ending responses clear the stored token and return to
  sign-in; logout buttons revoke the server session; Urdu strings for every new
  message plus the patient-facing backend messages that were missing.
- **Dependencies:** `npm audit fix` + bcrypt 6 → backend 0 vulnerabilities.
  Frontend and admin 27 → 11 each; the rest need Vite / React Router major
  upgrades (moved to Phase 3).
- **Verified (2026-11-23):** 55/55 backend tests, both builds, both lints
  (0 errors, 6 pre-existing hook warnings).
- **Not verified:** nothing was run against a real MongoDB or in a browser:
  the migration, sessions TTL clean-up, the env-bootstrap admin flow end to end,
  and the sign-out redirect. Do these once a database is available.
- **Deployment impact:** on first production start after upgrading, everyone
  signs in again (legacy tokens refused). The first admin sign-in must use
  `ADMIN_EMAIL` / `ADMIN_PASSWORD`, which creates the database account.

### Moved out of 2B (with reason)

- Cookie sessions + CSRF → Phase 9: the apps are on separate origins today, so
  cookies would need third-party-cookie settings; header tokens need no CSRF.
- Unified `accounts` collection → Phase 3, together with the patient/doctor
  account work, to avoid migrating identities twice.
- OTP login → Phase 7, needs an SMS provider and credentials.
- zod request validation and one error format for legacy routes → Phase 3,
  route by route with their callers.
- Admin-accounts and audit-log screens → Phase 3 (API exists now).
- Pagination of admin lists; backend `vercel.json` vs persistent server → Phase 9.

## Phase 3A notes

- **Patients:** health details (blood group, allergies, current medicines,
  long-term conditions, emergency contact); up to 10 family members, archived
  rather than deleted; booking for a family member (`dependentId`, stored as an
  appointment `patientProfile` snapshot); rescheduling from "My appointments"
  (reuses the booking page with `?reschedule=`); one review per completed
  visit; follow-up advice with a "Book follow-up" link on the care record.
- **Doctors:** PMDC number, qualifications and special interests submitted
  for checking (optional PMDC number at sign-up); follow-up advice in the
  clinical record; a patient-details page per appointment (health details +
  their own earlier records only); family member names in the appointment list.
- **Admins:** credential checking in the doctor list, review moderation
  (hide with a reason / publish again), audit-log viewer with filters and
  paging, administrator accounts screen. Sidebar links follow permissions
  from `/api/admin/me`. New permissions: `reviews:read`, `reviews:moderate`.
- **Removed:** the blue "verified" tick that appeared next to every doctor's
  name on the booking page. It implied a verification that never happened.
  It is replaced by a "Registration checked" badge shown only after an admin
  checks the doctor's PMDC number and qualification. This is a manual check;
  there is no PMDC API integration.
- **Migration 2** (`20261124000000-sessions-audit-reviews-indexes.js`):
  indexes for `sessions` (including the TTL that expires them), `auditlogs`,
  `admins` (unique email) and `doctorreviews`. These had been created only by
  Mongoose autoIndex, which is off in production, so on a production database
  expired sessions were never removed. Not yet run against a real database.
- **Verified (2026-11-24):** 70/70 backend tests (15 new in
  `tests/patientDoctorFeatures.test.js`), both builds, both lints (0 errors,
  6 pre-existing hook warnings).
- **Not verified:** nothing was exercised in a browser or against MongoDB.
  The new screens compile and lint, but have not been clicked through.

### Left for Phase 3B and later

- Moved to 3B: unified `accounts` collection, request-validation library and
  one error format, key-based i18n + shared web package, Vite / React Router
  major upgrades, doctor earnings view.
- Patient document uploads: these need signed, private storage. They come with
  the storage abstraction in Phase 6.
- Downloadable records are print / save-as-PDF only. Server-generated PDFs
  come in Phase 6.
- Doctor-initiated and hub rescheduling, cancellation policies, no-show
  tracking: Phase 4 (appointment engine).
- Sharing records between doctors with patient consent: Phase 8.
- Admin password change on first sign-in: Phase 8.
- Patient `cancelAppointment` and doctor `appointmentCancel` still read and
  then write without a state guard: Phase 4.

## Phase 3B notes

Approved scope choices (Nov 2026): accounts as a **registry only** (no
passwords moved, no data rewritten); i18n by **message codes for server
messages**, English text stays the key for UI strings.

- **Message codes / one error format:** `utils/messageCodes.js` (189 codes),
  `middleware/messageCodes.js` adds `messageCode` to every JSON response and
  meeting-socket reply; `code` keeps its auth meaning. Both apps use
  `tm(data)` / `tm(error)` (123 call sites switched) with Urdu from
  `shared/serverMessages.js`. `tests/messageCodes.test.js` scans backend
  source and fails when a message has no code or no Urdu.
- **Shared web folder:** `shared/i18n.jsx` (`createI18n`: provider, hook,
  switcher, `tm`) and `shared/serverMessages.js`, used through the `@shared`
  Vite alias. Each app's `i18n.jsx` now only holds its UI text table.
  Storage access in the provider is guarded (private windows).
- **Validation:** zod 4 + `middleware/validate.js` + `validation/schemas.js`,
  used by the new endpoints. Existing controllers keep their tested checks.
- **Accounts registry:** `model/accountModel.js`, `utils/accounts.js`,
  `GET /api/admin/accounts` (new permission `accounts:read`, super admin and
  admin), portal page "Find an account". Migration 3
  (`20261125000000-accounts-registry.js`) backfills it; run with
  `npm run migrate:up`. It reports how many emails are used by more than one
  role (count only).
- **Doctor earnings:** `GET /api/doctor/earnings`, portal page "Earnings".
  **Changed:** the doctor dashboard's earnings figure used to count completed
  but unpaid visits; it now counts fees actually received (same rule as the
  earnings page). Demo payments are still never counted.
- **Upgrades:** Vite 5 → 8.3.8, @vitejs/plugin-react 4 → 6.3, React Router
  6 → 7.18.6 in both apps; `npm audit fix` for dev tools. `npm audit`: 0
  vulnerabilities in backend, frontend and admin. The package files from
  before the upgrade were backed up outside the project (no git).
- **Verified (2026-11-25):** 83/83 backend tests (13 new), both builds, both
  lints (0 errors, the same 6 old hook warnings), boot smoke test (responses
  carry `messageCode`; `/api/doctor/earnings` and `/api/admin/accounts` refuse
  unauthenticated requests).
- **Not verified:** no browser run (the React Router 7 upgrade, the shared
  language provider and the new pages compile and lint but have not been
  clicked through), no MongoDB run (migration 3, registry writes), no real
  deployment with `shared/` (see architecture section 6).

### Moved out of 3B (with reason)

- One shared meeting screen → Phase 4. The two copies have drifted apart
  (hub room tokens, auto-scroll). Merging them needs a real two-browser video
  test, and Phase 4 reworks the call screen anyway.
- Moving passwords into `accounts` / one sign-in across roles → only with a
  database backup, a tested migration and an approved plan for emails used by
  more than one role (migration 3 counts them).
- zod on older endpoints → as each is touched; their hand-written checks are
  covered by tests today.
- Key-based UI strings (`t("booking.title")`) → not planned; English text
  keys work, and server messages already have codes.

## Local browser check of Phases 3A–3B (2026-11-23)

Run against a local MongoDB 8.0 with `npm run seed:dev` data. Patient
booking, rescheduling, doctor approval, demo payment, doctor patient details,
earnings and profile all worked. Fixed on the way: the patient app's
My appointments page re-requested data in a loop (about 145 API calls in 4 s,
enough to hit the rate limit) because `getDoctorsData` was a new function on
every render; it is now memoized. Also fixed: "NaN years" for patients without
a date of birth, and the plural in the earnings demo note.

## Phase 4A notes (appointment engine)

Approved scope choices (Nov 2026): doctors without working hours **keep
free-time booking**; patient cancellation **cutoff set in `.env`** (default
2 hours); **in-clinic visits added**; instant consultations go to **Phase 4B**.

- **Working hours and days off:** `utils/doctorSchedule.js`. Doctors have a
  `timeZone`, `weeklySchedule` (periods per weekday) and `daysOff`. Booking and
  rescheduling refuse times outside the hours or on a day off; doctors without
  hours keep the old "any future time" booking. Portal page "Working hours"
  (`/doctor/schedule`, `GET/POST /api/doctor/schedule`, zod-validated, audited).
  Changing hours never moves or cancels booked visits.
- **Bookable slots:** `GET /api/doctor/availability/:docId?from&days`
  (public, like the doctor list): free 30-minute starts in the doctor's time
  zone, skipping past and reserved times. The booking page shows these as date
  and time buttons; booking still re-checks everything atomically.
- **Consultation types:** `video` / `audio` / `clinic` per doctor (older
  doctors: video only) and per appointment (older appointments: video). Hub
  visits are always video. Clinic visits have no online meeting
  (`meetingAccess.js` refuses them); patients can choose "Pay at the clinic"
  and the doctor records the cash (`POST /api/doctor/clinic-payment`,
  provider `clinic-cash`, counted as received in earnings). Audio visits start
  the existing call without the camera (both meeting-screen copies).
- **Appointment status:** `utils/appointmentStatus.js` derives one status name
  (pending_approval, awaiting_payment, confirmed, no_show, …); the patient and
  doctor appointment lists now include `status`. Stored fields are unchanged.
- **No-show tracking:** the doctor records "Patient did not attend"
  (`POST /api/doctor/mark-no-show`) once the visit time has passed without a
  meeting: 15 minutes after the start for clinic visits, after the 30-minute
  window for online visits. Guarded update, audited. A no-show cannot be
  completed, rescheduled, cancelled or joined.
- **Cancellation policy:** `PATIENT_CANCEL_CUTOFF_HOURS` (default 2). Applies
  to approved visits; unapproved requests can always be withdrawn; paid visits
  still need refund handling (Phase 7). Patient, doctor and admin
  cancellations now record `cancelledAt` / `cancelledBy`.
- **Follow-ups:** "Book follow-up" on a completed visit's care record links the
  new booking (`followUpOf`) and suggests the advised date. The backend checks
  that the earlier visit is a completed one of the same patient with the same
  doctor. Both lists show a "Follow-up" badge.
- **Atomic updates:** patient cancel, doctor cancel and "mark completed" were
  read-then-write; they are now single guarded updates.
- **Migration 4** (`20261126000000-follow-up-index.js`): index on
  `appointments.followUpOf`. No backfill needed; `down` drops the index only.
- **Verified (2026-11-23):** 98/98 backend tests (15 new), both builds, both
  lints (patient app 0 warnings; staff portal 0 errors and the 4 old hook
  warnings). Migration 4 applied to the local database. In the browser (local
  data): saved working hours with a day off; the booking page showed only free
  slots in those hours; booked an in-clinic visit; the doctor approved it and
  recorded clinic cash; earnings showed PKR 1,500 "Cash at clinic" with the
  demo payment still excluded. Through the running API: out-of-hours,
  day-off, unoffered-type and invalid follow-up bookings were refused with
  their message codes.
- **Not verified in the browser:** no-show recording and the cancellation
  cutoff (both need a visit whose time has passed or is close; covered by unit
  tests), audio-only calls (needs two devices), follow-up booking from a
  completed visit (none existed locally; covered by unit tests).

### Moved out of 4A (with reason)

- Per-doctor visit length (other than 30 minutes) → the 30-minute length is
  shared by booking, conflicts and the meeting window; changing it safely
  needs its own migration and tests.
- Doctor-side no-shows ("doctor did not attend") → Phase 4B, from the
  meeting's join records instead of a manual report.
- Multi-document transactions → need MongoDB as a replica set (Phase 9
  deployment). Booking stays safe today with single-document conditional
  updates and compensation on failure.

## Phase 4B notes (telemedicine)

- **One meeting screen:** `shared/meeting/MeetingRoom.jsx` (Urdu in
  `shared/meeting/meetingText.js`) replaces the two drifted copies. The apps
  keep thin wrappers: `frontend/src/components/AppointmentMeeting.jsx` (patient
  and hub `#access=` token) and `admin/src/pages/Doctor/AppointmentMeeting.jsx`.
  Both Vite configs now also dedupe `axios` and `socket.io-client` for `shared/`.
- **Waiting room:** before joining, a self-preview, microphone level meter,
  camera/microphone choice and an honest message when access is denied
  (join with chat only, or try again). "Consultations are not recorded" is
  stated; nothing records them.
- **Connection status:** the room (socket) and the call (WebRTC) are shown
  separately: waiting for the other side, connecting, connected, unstable,
  failed, offline, opened in another tab. A failed call says when no TURN
  relay is configured.
- **Reconnection:** socket.io reconnects and rejoins; the other side gets
  `participant-left { reason: "disconnected" }` and keeps the call instead of
  tearing it down. A broken call restarts ICE (the doctor offers; the patient
  asks with `meeting:restart-ice`), retries up to 4 times, then offers "Try
  connecting again". A connection replaced by a new tab no longer sends a
  "left" event; the old tab can take the visit back ("Use this window").
- **Audio/video controls:** mute and camera toggles (also shown to the other
  side via `meeting:media-state`), device switching without dropping the call
  (`replaceTrack`), "Leave visit" separate from "End meeting for everyone".
- **Server-issued ICE servers:** `utils/iceServers.js`; returned with
  `GET /api/meeting/:id` and refreshed by `GET /api/meeting/:id/ice-servers`.
  `TURN_URLS` + `TURN_SHARED_SECRET` give per-participant credentials valid for
  `TURN_CREDENTIAL_TTL_SECONDS` (coturn REST convention; the username carries
  an opaque tag, not the account id); `TURN_USERNAME`/`TURN_CREDENTIAL` for
  fixed-credential providers; `STUN_URLS` overrides Google's public STUN.
  **Removed:** `VITE_TURN_*` in both web apps, because those credentials were
  built into the public browser bundle. Nothing local used them.
- **Join records and doctor-side no-shows:** the socket stores the first join
  of each side (`attendance.patientJoinedAt` / `doctorJoinedAt`, `$min`, never
  fails a join). The doctor can no longer record a patient no-show when the
  patient was in the room. The patient can report "The doctor did not join"
  (`POST /api/user/report-doctor-no-show`) for a paid online visit once its
  window has passed and no doctor join exists; recorded as
  `noShow { party: "doctor", recordedBy: "patient" }`, audited, excluded from
  the doctor's earnings (shown as owed back). Refunds are still manual (Phase 7).
- **Waiting room for doctors:** `GET /api/doctor/waiting-room` reads the live
  socket rooms; the appointment list shows "Patient is waiting".
- **Instant consultations:** the doctor turns "Instant visits" on for 30 min,
  1 h or 2 h (`GET/POST /api/doctor/instant`, `instantUntil` on the doctor).
  Patients then see "See the doctor now" on the booking page
  (`POST /api/user/instant-consultation`): a 30-minute video/audio visit
  starting at the next minute, booked through the normal engine (working
  hours, days off, overlaps, atomic reservation that also requires instant
  visits to be still on), approved on booking, paid before joining. One open
  instant visit per patient. Instant visits cannot be rescheduled or deferred
  in the app.
- **No migration:** the new fields need no index or backfill; older documents
  simply lack them (no join record, not instant).
- **Verified (2026-11-23):** 111/111 backend tests (13 new: ICE credentials,
  socket join records/restart/media-state/replacement/leave reasons, both
  no-show rules, earnings exclusion, instant on/off, instant booking and
  refusals, waiting room, schemas), both builds, both lints (patient app 0
  warnings; staff portal 0 errors, the 4 old hook warnings), the shared screen
  linted with the patient app's rules, no `VITE_TURN` in either bundle. In the
  browser (local data, two tabs): doctor turned instant visits on; patient
  booked "See the doctor now", paid (demo), entered the waiting room; the
  doctor's list showed "Patient is waiting"; both joined and the WebRTC call
  reached "Connected" (receive-only, see below); chat delivered; opening the
  visit in a second patient tab replaced the first and the call reconnected,
  and "Use this window" took it back; the join records kept the first joins;
  Urdu/RTL on the meeting screen; "Leave visit" put the doctor back to
  waiting; "End meeting for everyone" closed it on both sides; instant visits
  turned off.
- **Not verified:** real camera/microphone audio and video, device switching
  and the mic meter (the browser pane blocks capture; needs two real devices),
  ICE restart on a real network drop, any TURN relay (none configured; the
  credential format is unit-tested only), and the doctor no-show report in the
  browser (needs a visit whose window has passed; unit-tested).

### Moved out of 4B (with reason)

- Push/SMS alerts to the doctor for instant requests and waiting patients →
  Phase 7 notifications (today: the list refreshes every 15 seconds).
- Automatic refunds for doctor no-shows → Phase 7 payments.
- Socket rooms across several API instances (Redis adapter) → Phase 9.

## Phase 5A notes (hub visit workflow and offline desk)

Scope choices (picked as the recommended options): Phase 5 is split into 5A
(visit workflow + offline) and 5B (equipment, uploads, rescheduling,
analytics); offline is an encrypted change queue plus an offline app shell;
identity checks record the method only, never an ID number.

- **Staff roles.** `hubstaffs.staffRole`: `coordinator` (default, also for
  older accounts), `nurse`, `health-worker`. Only nurses and health workers
  record vitals and history. Admins choose the role when creating staff and
  can change it (`POST /api/admin/hub-staff/role`, audited).
- **Hub visits** (`hubvisits`, one per appointment, unique index from
  migration `20261127000000-hub-visits.js`): check-in (time, staff,
  identity method: CNIC seen / B-form or guardian / known to staff / not
  verified), vitals readings (BP, temperature, heart and breathing rate,
  SpO2, weight, height, blood glucose, note), patient-reported history
  (reason, allergies, conditions, medicines), ready-for-doctor, discharge
  (seen by the doctor / left before the consultation, note).
- **One write path:** `POST /api/hub-staff/visit-ops` (zod
  `hubVisitOpBody`, logic in `utils/hubVisitOps.js`). Each change has a
  client operation id; one guarded `findOneAndUpdate` applies it and records
  the id, so a replay returns `duplicate: true` instead of applying twice.
  History edits carry `baseVersion` and are refused (409, latest visit
  returned) if someone changed the history first. Vitals are append-only.
  Nothing changes after discharge. Check-in needs an approved appointment and
  must be within 12 hours of its start; changes timed in the future or older
  than 7 days are refused; "seen by the doctor" needs the doctor to have
  joined or completed the visit. Each applied change is audited.
- **Entry ranges** for vitals only catch typing mistakes (e.g. heart rate
  20–250); they are not clinical thresholds and nothing is flagged as normal
  or abnormal. Nurses do not diagnose: there is no diagnosis field.
- **Doctor side:** "Hub visit" and "Ready at the hub" badges in the
  appointment list (`GET /api/doctor/waiting-room` now also returns
  `hubReady`), and a read-only **Hub intake** panel on the patient page and
  under the meeting screen (`GET /api/doctor/hub-intake/:appointmentId`, own
  hub appointments only, staff ids removed).
- **Offline desk** (`admin/src/hub/offlineStore.js`, `HubStaffContext`):
  visit changes are saved to IndexedDB first, encrypted with AES-GCM under a
  non-extractable WebCrypto key, then sent in order; the queue retries every
  30 s and on reconnect, one tab at a time (Web Locks). Refused changes stay
  listed with the reason until dismissed. The last desk is kept encrypted for
  opening offline. Sign-out deletes the queue, the saved desk and the key
  (with a warning if changes are unsent). Changes queued by another staff
  member on the same device are never sent with a different sign-in.
  Booking, cash and preparing the patient room stay online-only.
  Limitation: the key protects the files at rest, not against someone using
  the same signed-in browser profile; without a secure context (HTTPS or
  localhost) offline saving is off and changes need a connection.
- **Offline app shell:** `admin/public/hub-sw.js`, registered by the hub
  desk in production builds. It caches only the portal's own page and
  `/assets/`; API calls are never cached.
- **Fixed in passing:** the doctor's patient summary returned HTTP 500 for
  hub patients (no online account, `hub-patient-…` id); it now shows the
  booking details.
- **Dev seed:** `npm run seed:dev` adds a sample hub with a coordinator and
  a nurse (local test sign-ins listed in `scripts/seed-dev.js`).
- **Results:** backend tests 125/125; both lints (admin: 0 errors, the 4 old
  warnings); both builds; migration up/down/up on the local database.
- **Checked in a local browser (2026-11-23):** booking → doctor approval →
  cash (API), coordinator refused for vitals (403), nurse check-in, vitals and
  history saved with the backend stopped (queued, encrypted, desk opened from
  the saved copy), automatic send 8 s after the backend returned, each change
  stored once, a replayed change ignored, a stale history edit refused (409),
  ready-for-doctor badge and hub intake on the doctor side, discharge locking
  the visit, Urdu right-to-left layout, and the production build opening from
  the service worker with its server stopped.
- **Not verified:** a real network drop on hub hardware (the check stopped
  the server instead of the network), two devices syncing the same visit at
  once (covered by unit tests and the unique index), the admin role selector
  in the browser (the admin signs in themselves; endpoint unit-tested).

## Phase 5B notes (hub equipment, documents, rescheduling, usage)

Scope choices (picked as the recommended options): admins own the equipment
list and hub staff report its status; documents go to private Cloudinary
storage behind 15-minute signed links; rescheduling reuses the patient
rescheduling rules; usage shows counts and times only. Everything in 5B is
online-only (not part of the offline queue).

- **Equipment** (`hubresources`, `model/hubResourceModel.js`): name,
  category (measurement device, video equipment, internet, power, room,
  consumables, other), quantity, status (working / needs repair / out of
  service), note, last checked (when, by whom). Admin: **Hub operations**
  page (`GET/POST /api/admin/hub-resources`, `POST .../active`; permissions
  `hubsRead` / `hubsWrite`; removing hides an item, never deletes it). Hub
  desk **Equipment** tab: staff of that hub change status and note only
  (`GET /api/hub-staff/resources`, `POST /api/hub-staff/resources/status`).
  All changes are audited.
- **Patient documents** (`hubdocuments`, `model/hubDocumentModel.js`,
  `utils/documentStorage.js`): hub staff upload an earlier prescription, lab
  or imaging report, referral letter or other document to a hub appointment
  (`POST /api/hub-staff/appointments/:id/documents`, multipart field `file`).
  Rules: the patient's consent box must be ticked; PDF, JPG or PNG only,
  checked by the file's first bytes (not its name or declared type), up to
  10 MB, kept in memory and never written to disk; the appointment must
  belong to the hub and not be cancelled. Files are stored in Cloudinary as
  `authenticated` (not public) assets; the database keeps only the storage
  id. Opening a document asks the server for a signed link valid for 15
  minutes (`POST /api/hub-staff/documents/link`,
  `POST /api/doctor/hub-documents/link`); responses never include the
  storage id. The appointment's own doctor sees the list on the patient page
  and under the meeting screen (**Documents from the hub**); other doctors
  get 404. Staff can remove a document from the visit (soft remove: hidden,
  file kept). Upload, view and removal are audited without file contents.
  Without `CLOUDINARY_NAME`, `CLOUDINARY_API_KEY` and
  `CLOUDINARY_SECRET_KEY`, uploads and links answer 503 "Document uploads are
  not configured on this server" and the desk says so.
- **Rescheduling at the hub** (`POST /api/hub-staff/appointments/reschedule`):
  "Move appointment" on the desk, same doctor, same rules as patient
  rescheduling (`utils/rescheduleAppointment.js`, now shared: free slot,
  working hours, no conflicts, atomic slot swap). Refused once the patient
  is checked in. The doctor approves the new time again; the history records
  `by: "hub"`. Audited.
- **Usage** (`utils/hubAnalytics.js`; `GET /api/hub-staff/utilization`,
  `GET /api/admin/hub-utilization?hubId=`): for a date range (up to 92 days,
  default last 30): booked, checked in, vitals recorded, ready, completed,
  seen / left early, cancelled, patient and doctor no-shows, rescheduled,
  cash paid at the hub, median wait from ready to doctor joining, median
  check-in to discharge, per day, per doctor, equipment status. No patient
  names or health values. Capped at 5000 appointments per request (flagged).
- **Migration:** `20261128000000-hub-operations.js` (indexes for
  `hubresources` and `hubdocuments`), applied locally.
- **Dev seed:** adds four sample equipment items to the sample hub.
- **Results:** backend tests 136/136 (11 new in `tests/hubOperations.test.js`);
  both lints (admin: 0 errors, the 4 old warnings); both builds.
- **Checked in a local browser (2026-11-23):** hub booking, "Move
  appointment" (new time shown, status back to pending), no Move button once
  checked in, upload form only before discharge and only with consent ticked;
  the API refused a fake PDF, an .exe, a missing consent and a document of
  another hub, and an unauthenticated list (401); equipment status saved and
  shown with time and staff name; usage figures matched the local data;
  Urdu right-to-left.
- **Not verified:** a real upload and signed-link download — that would send
  a file to the Cloudinary account in `.env`, which needs the owner's
  approval (store and link calls are unit-tested with a stub). The admin Hub
  operations page in the browser (the admin signs in themselves; endpoints
  unit-tested). Before production: confirm the Cloudinary account allows
  `authenticated` delivery and decide a retention period for documents.

## Phase 6A notes (laboratory)

Phase 6 was split: 6A laboratory (this), 6B pharmacy (next). Scope choices
(picked as the recommended options): a laboratory is an existing service
provider of type `lab`, registered by an admin; payment is cash recorded by
the lab (online payment is Phase 7); the only notification is an in-app
"New report" badge (SMS / email are Phase 7).

- **Lab staff** (`labstaffs`, `model/labStaffModel.js`): created by an admin
  under **Service providers → Laboratory staff accounts**
  (`GET/POST /api/admin/lab-staff`, `POST .../active`, `.../role`;
  permissions `providersRead` / `providersWrite`; disabling revokes sessions).
  Roles: **manager** (tests, prices, settings), **technician** (samples,
  uploads), **pathologist** (the only role that publishes reports). Sign-in at
  `/lab-login` in the staff portal; header `ltoken`, session role
  `lab-staff`, 12-hour sessions, rate-limited login.
- **Catalog** (`labtests`): name, code, category, sample type, price (Rs),
  result time (hours), preparation text written by the lab, home collection
  allowed, active. Unique name per lab. Lab settings: home collection on/off
  and its fee.
- **Booking** (`laborders`; `POST /api/labs/my/orders`): patient or family
  member, 1–20 tests from one lab, lab visit or home collection (only when
  the lab offers it and every chosen test allows it; address required), date
  within 30 days and a 2-hour window 08:00–18:00 (Asia/Karachi). Prices and
  names are copied into the order. Optional link to the patient's own
  appointment whose clinical record has lab referrals ("Book these tests at
  a laboratory" on the care record); the referral must be for the same
  person. Patients cancel only while `booked`.
- **Status:** booked → sample collected → processing → report ready, or
  cancelled (by the patient while booked; by the lab with a reason before
  processing). Each change is guarded (409 otherwise) and kept in
  `statusHistory`.
- **Reports:** upload (PDF/JPG/PNG checked by first bytes, ≤10 MB, private
  Cloudinary asset through `utils/documentStorage.js`) creates an
  unpublished version; a pathologist publishes the newest unpublished one
  ("Verify and publish"). A later upload is an amendment (new version,
  patient sees "Corrected report"). Patients see only the latest published
  version, through a 15-minute signed link; opening it clears the "New
  report" badge. The page reminds the patient the report is not a diagnosis.
- **Doctor access:** only the doctor who wrote the referral, only for orders
  linked to that appointment, and only while the patient keeps **Share the
  report with** ticked (patient consent, changeable any time). Shown on the
  doctor's patient page (**Lab results shared by the patient**). Other
  doctors get 404.
- **Dashboard** (`GET /api/lab-staff/analytics`): orders by status, cash
  recorded, median booking → report and sample → report hours, most booked
  tests, per day; capped at 5000 orders (flagged).
- All staff actions and patient bookings are audited without report content.
- **Migration:** `20261129000000-laboratory.js` (7 indexes), applied locally;
  up/down/up tested.
- **Dev seed:** "Sample Laboratory (dev)" with home collection (Rs 300), a
  manager, technician and pathologist, and four sample tests.
- **Results:** backend tests 149/149 (13 new in `tests/laboratory.test.js`);
  both lints (admin: 0 errors, the 4 old warnings); both builds.
- **Checked in a local browser (2026-11-23):** patient booked two tests for
  home collection (Rs 800 + 400 + 300 fee = Rs 1,500 shown and stored);
  technician signed in, saw name, phone and address, marked the sample
  collected and recorded cash; the patient's page then showed "Sample
  collected" and "Paid" with no cancel button; no Settings tab for a
  technician; the API refused publishing by a technician (403), a fake PDF
  (400) and an unauthenticated list (401); Urdu labels in the lab desk.
- **Not verified:** a real report upload, publish and signed-link download
  (would send a file to the Cloudinary account in `.env`; needs the owner's
  approval — unit-tested with a stub), the doctor's shared-report panel and
  the admin lab staff panel in the browser (endpoints unit-tested), manager
  and pathologist screens in the browser.

## Phase 6B notes (pharmacy)

Scope choices (picked as the recommended options): a pharmacy is an existing
service provider of type `pharmacy`, registered by an admin; payment is cash
recorded by the pharmacy (online payment is Phase 7); low-stock alerts are
in-app only (SMS / email are Phase 7); only prescriptions written on the
platform count — uploaded paper prescriptions are not supported.

- **Pharmacy staff** (`pharmacystaffs`, `model/pharmacyStaffModel.js`):
  created by an admin under **Service providers → Pharmacy staff accounts**
  (`GET/POST /api/admin/pharmacy-staff`, `POST .../active`, `.../role`;
  permissions `providersRead` / `providersWrite`; disabling revokes sessions).
  Roles: **manager** (medicines, prices, stock, settings), **pharmacist** (the
  only role that checks prescriptions), **assistant** (orders, cash). Sign-in
  at `/pharmacy-login` in the staff portal; header `phtoken`, session role
  `pharmacy-staff`, 12-hour sessions, rate-limited login.
- **Catalog** (`pharmacymedicines`): name, generic name, strength, form,
  category, price (Rs), prescription-only (default **yes**), stock, low-stock
  level, active. Unique name + strength per pharmacy; new medicines start at
  stock 0; stock changes are relative and cannot go below zero (409).
  Deactivated, never deleted. Settings: home delivery on/off and its fee.
- **Search:** one pharmacy's catalog, or "Search all pharmacies"
  (`/api/pharmacies/search`, 2–80 characters, regex-escaped). Patients see
  "in stock" and an orderable maximum of `min(stock, 100)` — so below 100 the
  maximum equals the stock count.
- **Ordering** (`pharmacyorders`; `POST /api/pharmacies/my/orders`): patient or
  family member, 1–20 different medicines from one pharmacy, quantity 1–100,
  pickup or delivery (address and phone required; only when the pharmacy
  delivers). Names and prices are copied into the order. A prescription-only
  medicine needs a prescription from the patient's own clinical record that
  lists medicines, for the same person; without it the order is refused and
  the Place order button is disabled. Such orders start in
  **Prescription check**; orders with no prescription-only items start
  **Confirmed**.
- **Prescription verification:** a pharmacist approves, or does not accept
  with a reason the patient sees. The desk shows the doctor's medicines, the
  date and how many other live orders use the same prescription. Assistants
  and managers get 403. Who checked and when is kept on the order.
- **Status:** prescription check → confirmed → preparing → ready for pickup
  / out for delivery → completed; also cancelled (patient: while prescription
  check or confirmed; pharmacy: with a reason before dispatch) and
  prescription not accepted. Every change is a guarded update (409 otherwise)
  and kept in `statusHistory`; the patient sees the history as tracking.
- **Stock:** reserved per item at placement with guarded `$inc` (all items
  roll back if one fails) and returned exactly once on cancel or rejection
  (`stockReleased` flag). Low stock (`stock ≤ low-stock level`) shows as a
  desk banner and on the dashboard.
- **Payment:** cash recorded by the pharmacy, only from preparing onwards.
- **Dashboard** (`GET /api/pharmacy-staff/analytics`): orders by status,
  delivery and prescription counts, cash recorded, median times to check and
  to completion, most ordered medicines, low-stock list.
- All staff actions and patient orders are audited without medicine lists.
- **Migration:** `20261130000000-pharmacy.js` (7 indexes), applied locally;
  up/down/up tested.
- **Dev seed:** "Sample Pharmacy (dev)" with delivery (Rs 150), a manager,
  pharmacist and assistant, and four sample medicines (two prescription-only,
  Metformin below its low-stock level).
- **Results:** backend tests 162/162 (13 new in `tests/pharmacy.test.js`);
  both lints (admin: 0 errors, the 4 old warnings); both builds.
- **Checked in a local browser (2026-11-23):** patient chose Amoxicillin
  (prescription-only) and Paracetamol — blocked until the sample prescription
  was chosen, then placed in "Prescription check"; an ORS-only delivery order
  was confirmed at once with the Rs 150 fee. The assistant saw no approve
  button and the API answered 403; the pharmacist approved, prepared,
  recorded cash, marked ready and collected; stock fell 60→50, 200→194,
  40→36; the patient's tracking showed every step and "Paid"; the patient's
  cancel of the ORS order returned its stock to 40; low-stock banner and
  dashboard showed Metformin; Urdu on both patient pages and the desk.
- **Not verified in the browser:** the manager screens (medicine edit,
  stock +/−, settings), the admin pharmacy staff panel, "Do not accept",
  out-for-delivery and pharmacy cancel (all unit-tested or API-tested).

## Phase 7A notes (notifications)

Phase 7 was split: 7A notifications (this), 7B payments, 7C analytics. Scope
choices (picked as the recommended options): in-app notifications only;
the apps refresh the unread count every minute (no socket push); reminders
run inside the backend process until Redis/BullMQ exists (decision 6).

- **Model** (`notifications`, `model/notificationModel.js`): recipient (patient
  account or doctor), event type, a few display values, in-app link, optional
  dedupe key, read time. Text is chosen by type in the reader's language
  (`shared/notifications/notificationText.js`), so stored notifications hold
  no wording and **no clinical content**: `utils/notifications.js` keeps only
  ids, names, the visit time and who acted (diagnoses, medicines, results and
  rejection reasons are dropped, and a test checks this).
- **Events:**
  - Patient: visit approved; visit cancelled by the doctor or the clinic
    team; visit reminder; visit notes added (once per visit); lab report
    published (once per version); lab booking cancelled by the lab;
    prescription approved / not accepted; medicines ready for pickup / out for
    delivery; pharmacy order cancelled by the pharmacy.
  - Doctor: new appointment (online, hub or instant); patient cancelled;
    patient moved a visit.
  - A family member's name is shown on the account holder's notices; the
    account holder's own name is not repeated.
- **Never fails a request:** like the audit log, a failed write is logged and
  ignored; a repeated dedupe key is ignored.
- **Reminders** (`utils/appointmentReminders.js`): every 5 minutes, approved,
  not cancelled visits starting within 24 hours get one reminder per start
  time (the dedupe key includes the time, so a moved visit is reminded again
  and several servers still send one). `REMINDERS_ENABLED=false` turns it off.
- **API:** `GET /api/notifications/my` and `/doctor` (newest first, `before`
  cursor, `limit` ≤ 50, unread count, channel status); `POST .../read` with
  `ids` (≤ 100) or `all: true`. The recipient comes from the token only.
- **Apps:** one shared bell (`shared/notifications/NotificationBell.jsx`) in
  the patient navbar and the doctor's portal navbar: unread badge, list, load
  more, mark all as read, opening a notice marks it read and goes to its page;
  Urdu and right-to-left layout.
- **SMS and email: not integrated.** `registerNotificationChannel(name, send)`
  is the interface; none is registered, the API reports `sms: false, email:
  false`, and the bell says "SMS and email are not connected yet". To add one
  later: a provider account (e.g. an SMS gateway licensed in Pakistan, or an
  email service), its credentials in `backend/.env`, patient phone/email
  consent and opt-out, and a send function that uses only the notice text
  (never clinical content). Nothing is sent outside the platform today.
- **Not covered:** hub staff, lab staff, pharmacy staff and admins have no
  inbox (their desks already list their work); hub-made reschedules and
  doctor no-show records do not notify; there is no notification settings
  page yet; notices are kept (no automatic deletion).
- **Migration:** `20261201000000-notifications.js` (3 notification indexes +
  `appointments {approvalStatus, scheduledAt}` for the reminder query),
  applied locally; up/down/up tested.
- **Results:** backend tests 174/174 (12 new in `tests/notifications.test.js`);
  both lints (admin: 0 errors, the 4 old warnings); both builds.
- **Checked in a local browser (2026-11-23):** a pharmacy moving a patient's
  order to ready for pickup put "Your medicines are ready for pickup" in the
  patient's bell (badge 1); opening it went to My medicine orders and cleared
  the badge. A patient booking showed "New appointment booked · Test Patient ·
  25 Nov 11:30 AM" in the doctor's bell, in Urdu with right-to-left layout;
  approving sent the patient "Visit approved"; the patient's cancellation
  reached the doctor. A patient token on the doctor inbox and an anonymous
  request got 401; an empty "mark read" got 400 with its message code.
- **Not verified in the browser:** a reminder firing (no approved visit was
  within 24 hours; unit-tested), lab and visit-notes notices, "Load more".

## Phase 7B notes (payments)

Scope choices (picked as the recommended options): one payments ledger and
one provider interface for visits, lab bookings and medicine orders; **no
real gateway is integrated**, so the only provider is a local test provider;
refunds are made outside the platform and recorded by an admin.

- **Ledger** (`payments`, `model/paymentModel.js`): one row per attempt —
  patient, purpose (`appointment` / `lab-order` / `pharmacy-order`), item id,
  payee name, amount (Rs, **always taken from the item on the server**),
  provider, `isTest`, status (pending → paid / failed), provider reference,
  history, and refund (none / due / refunded).
- **Providers** (`utils/payments/providers.js`): `name`, `label`, `isTest`,
  `createCheckout(payment)`, `parseWebhook(req)`. A real gateway registers
  with `registerPaymentProvider`. The test provider (`demo`) is active only
  with `PAYMENT_MODE=demo` **and** `NODE_ENV` not `production`.
- **Flow** (`utils/payments/paymentService.js`): `POST /api/payments/checkout`
  checks ownership and that the item can be paid (visit approved, unpaid, in
  the future; lab booking not cancelled; pharmacy order only after the
  prescription check), reuses an open attempt, and returns what the browser
  needs. `confirmPayment` (from the gateway callback, or the test screen) marks
  the payment paid once, then the item through one guarded update; a repeat
  changes nothing. If the item was already paid or cancelled meanwhile, the
  payment is kept and marked **refund due**. A failed payment leaves the item
  unpaid. The patient gets a "Payment received" notice ("Test payment
  recorded. No money was charged." for test payments).
- **Callbacks:** `POST /api/payments/webhook/:provider` — 404 for unknown and
  test providers; a real provider must verify the request in `parseWebhook`
  (signature, merchant, amount) or it gets 400.
- **Cancellations:** patients cannot cancel a lab booking or medicine order
  paid online (the provider cancels and arranges the refund); a lab or
  pharmacy cancelling such an order marks its payment refund due. Doctors and
  admins still cannot cancel paid visits (unchanged).
- **Admin Payments page** (`/payments`, `GET /api/admin/payments`,
  `POST /api/admin/payments/refund`): filters by status, purpose and refund;
  a "Refunds due" banner; "Record refund" with a note — it only records a
  refund already made outside the platform. Permissions `payments:read`
  (viewers too) and `payments:refund` (admins and super admins).
- **Desks and dashboards:** orders show "Paid", "Paid online" or "Paid (test
  payment)"; dashboards show cash recorded and paid online separately and only
  count test payments (they are not money). Doctor earnings also leave test
  payments out.
- **Patient app:** one payment dialog (`components/OnlinePaymentDialog.jsx`)
  for visits, lab tests and medicine orders; "Pay online (test)" when the test
  provider is on, "Online payment is not available yet" when none is. The
  test screen says no bank or wallet is contacted and never asks for a PIN,
  OTP or card number.
- **Kept for compatibility:** `POST /api/user/payment/easypaisa/demo` (Phase
  2 demo) still works but the app no longer uses it; remove it in Phase 8.
- **To connect a real gateway** (e.g. JazzCash, Easypaisa or a card
  acquirer): a merchant account, its credentials in `backend/.env`, a provider
  module implementing the interface (hosted checkout or redirect, signature
  check on callbacks, amount and currency check), a sandbox test, then
  refunds through the gateway API. None of this exists yet; nothing in this
  phase charges money.
- **Migration:** `20261202000000-payments.js` (4 indexes), applied locally;
  up/down/up tested.
- **Results:** backend tests 190/190 (16 new in `tests/payments.test.js`; one
  laboratory test updated for the new cancel rule); both lints (admin: 0
  errors, the 4 old warnings); both builds.
- **Checked in a local browser (2026-11-23):** a medicine order ready for
  pickup showed "Pay online (test)"; the dialog showed Rs 25 from the server,
  the payee and the no-money warning; "Simulate failed payment" left it
  unpaid; "Simulate successful payment" showed "Paid (test payment)", added a
  test-labelled notice, and a second checkout got 409. A new order paid
  online could not be cancelled by the patient (409); the pharmacy's
  cancellation marked its payment refund due. A visit approved by the doctor
  was paid through the same dialog and showed "Payment complete". A doctor
  token on the admin payments API got 401.
- **Not verified in the browser:** the admin Payments page and recording a
  refund (needs an admin sign-in, which the owner does; endpoints
  unit-tested), lab-test payment, the desks' new payment labels, Urdu of the
  new screens.

## Phase 7C notes (platform analytics)

Scope choices (picked as the recommended options): one admin page with
platform-wide totals for a date range, computed on request from the existing
collections (no new collection, no migration, no stored aggregates); only
counts and money, never patient identities or clinical content.

- **Summary** (`utils/platformAnalytics.js`, `summarizePlatform`): a pure
  function, like the hub, lab and pharmacy summaries. Visits by state
  (waiting for approval, approved, declined, cancelled, completed, patient and
  doctor no-shows), by booking source (online / hub), by type (video / audio /
  clinic), instant, follow-ups, rescheduled; completed / cancelled / no-show
  rates; new patient registrations; per-day rows for every day in the range
  (Pakistan time by default); busiest 10 doctors and visits by speciality;
  lab and medicine orders by status with the number still open.
- **Money rules:** visit fees count only when paid with a real provider and
  not cancelled or missed by the doctor (`countsAsReceived`, the same rule as
  doctor earnings), split into "at hubs" (`hub-cash`) and online. Lab and
  pharmacy money is split into cash recorded by staff and online payments.
  Test payments (`demo`, `easypaisa-demo`, `isTest`) are counted, never added
  to money. Refunds due are shown for all dates.
- **Endpoint:** `GET /api/admin/analytics?from&to&timeZone` (zod
  `adminAnalyticsQuery`: real dates, up to a year, default the last 30 days).
  New permission `analytics:read`, granted to super admins, admins and
  viewers. Visits are selected by scheduled time (older ones without it by
  booking time); patients, orders and payments by creation time. Each load
  selects only the fields the summary needs and is capped at 20,000 rows; the
  response says `truncated` when a cap is hit and the page warns that figures
  are incomplete.
- **Admin page** (`/analytics`, sidebar "Analytics"): date range with 7 / 30
  / 90 days / 12 months presets, KPI tiles, a visits-per-day bar chart, visit
  and money breakdowns, busiest doctors, visits by speciality, lab and
  medicine orders by status, and a daily CSV download (day, visits, completed,
  new patients). English and Urdu.
- **Not included:** stored or scheduled reports, charts over several years,
  per-hub comparisons on this page (each hub still has its own usage report),
  patient-level exports.
- **Results:** backend tests 197/197 (7 new in
  `tests/platformAnalytics.test.js`); both lints (admin: 0 errors, the 4 old
  warnings); both builds.
- **Checked locally (2026-11-23):** the controller ran against the local
  sample database for 1 Nov – 31 Dec 2026: 7 visits (2 at a hub, 1 clinic,
  1 instant), Rs 3,000 visit fees with 3 test-paid visits left out, lab and
  pharmacy cash separated, 5 test payments counted only, 1 refund due, 61 day
  rows. Without a token and with a patient token the endpoint answered 401.
- **Not verified in the browser:** the admin Analytics page itself (needs an
  admin sign-in, which the owner does).

## Phase 8A notes (security hardening)

Phase 8 was split: 8A hardening (this), 8B automated testing, 8C consent-
based record sharing. Review findings that drove 8A: no role could change
its password; accounts created by admins kept the admin-chosen password;
about 50 catch blocks sent raw `error.message` to clients; tokens were
verified without pinning the algorithm; API responses could be cached; a
weak `JWT_SECRET` went unnoticed; the meeting socket accepted 1 MB messages
with no rate limit. `npm audit`: 0 vulnerabilities in all three apps.

- **Change password** (`utils/passwords.js`, `controllers/passwordController.js`):
  `POST /api/<user|doctor|admin|hub-staff|lab-staff|pharmacy-staff>/change-password`
  (zod `passwordChangeBody`). Checks the current password, the role's rule
  (8+ characters, 12+ for admins, at most 72 bytes because bcrypt ignores the
  rest), refuses the same password, updates guarded by the old hash, ends
  every other session of the account (`revokeOtherSessions`) and records
  `auth.password-change` (success or failure; never the password). New
  hashes use 12 bcrypt rounds.
- **Forced change:** admin-created admins (and the one created from
  `ADMIN_EMAIL`/`ADMIN_PASSWORD`), doctors, hub, lab and pharmacy staff get
  `mustChangePassword`. Their sign-in answers `mustChangePassword: true` and
  every request except `/change-password`, `/logout` and `/me` gets 403
  `PASSWORD_CHANGE_REQUIRED` until they change it. Existing accounts have no
  flag and are unaffected (no migration needed). Patients choose their own
  password and are never forced.
- **Web apps:** shared `shared/account/ChangePasswordForm.jsx`; patient page
  `/change-password` (account menu); staff portal page `/change-password` in
  every shell (button in the top bar). The portal opens it after a flagged
  sign-in and whenever the API answers `PASSWORD_CHANGE_REQUIRED`. English
  and Urdu.
- **Tokens:** all verification goes through `verifyAccessToken` (HS256 only).
- **Error text:** `withMessageCode` replaces any failure message that is not a
  listed user-facing message with "An unexpected server error occurred" and
  logs the original on the server. Applies to HTTP and socket replies.
- **Caching:** every `/api` response has `Cache-Control: no-store`.
- **Start-up check** (`config/startupChecks.js`): production refuses to start
  without `JWT_SECRET` (32+ characters), `MONGODB_URI` or `CLIENT_ORIGINS`,
  and warns about `ACCEPT_LEGACY_TOKENS=true`, `PAYMENT_MODE=demo` and a
  left-over `ADMIN_PASSWORD`. Development only warns. Values are never printed.
- **Meeting socket:** messages up to 100 KB; 300 events per 10 seconds per
  connection, then "Too many messages. Please slow down."
- **Removed:** `POST /api/user/payment/easypaisa/demo` (Phase 2 demo, unused
  since 7B) and its two tests. Older `easypaisa-demo` payments are still
  recognised as test payments in earnings and analytics.
- **Not included (later):** password reset by email/SMS (no provider), admin
  reset of another account's password, account lockout per account (sign-in
  is rate limited per IP and email), cookie sessions + CSRF (Phase 9).
- **Results:** backend tests 204/204 (8 new in `tests/securityHardening.test.js`;
  updated: message sanitising, admin bootstrap forced change, hub staff
  creation, removed demo endpoint); both lints (admin: 0 errors, the 4 old
  warnings); both builds.
- **Checked locally (2026-11-23):** a seeded pharmacy account flagged as
  admin-created signed in with `mustChangePassword: true`, got 403
  `PASSWORD_CHANGE_REQUIRED` on its orders, was refused a wrong current
  password and a short new one, changed it, then reached its orders
  (`Cache-Control: no-store`); the old password no longer signed in and its
  first session was ended. The account was then set back to its seed
  password. In the patient app the change-password page caught a mismatched
  repeat and showed the server's "current password is incorrect". The local
  backend now warns that `JWT_SECRET` is shorter than 32 characters.
- **Not verified in the browser:** the staff portal's change-password page and
  its automatic redirect (the local staff portal was signed in as a doctor;
  the API behaviour behind it was checked).

## Phase 8B notes (automated testing)

Before 8B every test was a unit test with stubbed models: nothing checked
that routes, middleware, validation, real queries, unique indexes and
migrations work together, and nothing ran the checks automatically.

- **Integration harness** (`backend/integration/harness.js`): starts the real
  `createApp()` on `127.0.0.1` with a random port, connects to
  `TEST_MONGODB_URI` with the database renamed `<name>_<suffix>` per file,
  drops it before and after, builds every model's indexes, and sets test-only
  settings (test `JWT_SECRET`, `PAYMENT_MODE=demo`, reminders off, a test
  bootstrap admin). It refuses a database name without `_test`. Without
  `TEST_MONGODB_URI` all integration tests are skipped. Chosen over
  `mongodb-memory-server` because it needs no binary download and CI can use
  a standard MongoDB service container.
- **`patientJourney.integration.js`** (8 tests): sign-up validation and
  duplicate emails (case-insensitive); operator-injection sign-in refused;
  wrong and unknown emails answer identically; profile never returns the
  password; booking, overlap and past-time refusal, `slots_booked` written;
  tokens refused by other roles' routes and forged tokens refused; doctor
  approval with notifications to both sides (params hold no clinical text);
  test payment where the server sets the amount (Rs 1500 even when the
  request says 1), a second checkout is 409, and the visit is not counted as
  received money; another patient cannot list, pay or read the visit;
  password change ends other sessions and sign-out ends this one.
- **`adminJourney.integration.js`** (6 tests): the env bootstrap creates a
  super admin who must change the password (403 `PASSWORD_CHANGE_REQUIRED`,
  `/me` allowed); 12-character admin rule; wrong current password; the env
  password stops working once an admin exists; a created viewer must change
  its password, can read analytics, gets 403 `FORBIDDEN` creating admins and
  reading the audit log; the audit trail has `admin.bootstrap`, `auth.login`,
  `auth.password-change` and none of the passwords; analytics refuses a
  reversed range (400); sign-out ends the admin session.
- **`migrations.integration.js`** (2 tests): every migration has `up` and
  `down`; all run up, up again (idempotent, same indexes), down in reverse,
  down again, then up again (same indexes). By design `down` keeps integrity
  indexes (unique emails, session TTL, core Part A), so the test checks that
  what remains is a strict subset of what `up` created.
- **Scripts:** `npm run test:integration`, `npm run test:coverage` (Node's
  built-in coverage, test files excluded). `npm test` still runs unit tests
  only (`*.integration.js` is outside Node's default test pattern).
- **CI** (`.github/workflows/ci.yml`): backend on Node 22 and 24 with a
  `mongo:7` service (unit tests with coverage, integration tests, `npm audit
  --omit=dev --audit-level=high`); frontend and admin `npm ci`, lint, build,
  audit. No secrets; read-only token permissions.
- **Results (local, 2026-11-23):** unit tests 204/204; integration tests
  16/16 against local MongoDB, and 16 skipped without `TEST_MONGODB_URI`;
  unit coverage 78.99% lines, 75.80% branches, 76.64% functions; unit +
  integration together 220/220, 80.88% lines, 76.11% branches, 78.94%
  functions; `npm audit --omit=dev`: 0 vulnerabilities in all three apps;
  both lints (admin: 0 errors, the 4 old warnings); both builds.
- **Not verified:** the CI workflow has not run. Git is not installed on this
  machine and nothing has been pushed, so GitHub Actions never executed it.
  `npm ci` was not run locally (it would reinstall `node_modules`).
- **Not included (later):** browser end-to-end tests (Playwright) for the web
  apps, socket/meeting integration tests, hub/lab/pharmacy HTTP journeys, and
  a coverage threshold that fails CI.

## Phase 8C notes (consent-based record sharing and record history)

Before 8C a doctor saw only records they wrote (`getPatientSummaryForDoctor`),
so a specialist could not see what another doctor had prescribed; and editing
a visit record overwrote it with no trace, against the brief's "keep a record
of prescription changes".

- **Record history** (`model/clinicalRecordRevisionModel.js`,
  `saveDoctorClinicalRecord`): records carry `version` (1 on first save; older
  records without it count as 1). Before an edit the replaced version is
  stored in `clinicalrecordrevisions` (content, who replaced it, when). The
  unique (recordId, version) index plus a version-guarded update make two
  simultaneous edits end in 409 "This visit record was changed elsewhere..."
  instead of one being lost. Revisions are never edited or deleted (the only
  removal is of a just-written revision whose update was refused, so it never
  described a replaced version). `GET /api/doctor/clinical-record/:id/history`
  (the visit's doctor only, audited); the staff portal record page shows the
  version and a collapsed "Earlier versions" list.
- **Consent model** (`model/recordShareModel.js`, `utils/recordSharing.js`,
  `controllers/recordSharingController.js`): one consent per appointment. The
  patient picks records (1–20) written by **other** doctors for the **same
  person** (account holder or that family member) and a period of 7, 30 or 90
  days, for that appointment's doctor only. Cancelled or declined visits
  cannot be used. Stopping is immediate. Changes are appended to `history`
  (shared / revoked), nothing is deleted. Each doctor opening is counted
  (`views`) and shown to the patient.
- **API:** patient `GET /api/user/record-sharing`, `GET
  /api/user/record-sharing/:appointmentId`, `POST /api/user/record-sharing`
  (zod `recordShareBody`), `POST /api/user/record-sharing/revoke`; doctor
  `GET /api/doctor/shared-records/:appointmentId` (read-only; `shared:false`
  without an active consent). Audit actions `record-share.grant`,
  `record-share.revoke`, `record-share.view`, `clinical-record.history`
  (ids and counts only). Notification `records-shared` to the doctor (no
  content; deduplicated per choice per day).
- **Screens:** patient "Share earlier records" on each non-cancelled visit
  (`/my-appointments/:id/share-records`) and "Record sharing" in the account
  menu (`/record-sharing`: all consents, views, stop). Staff portal: "Records
  shared by the patient" on the patient summary and record pages, marked with
  author, date and "Edited by its author". English and Urdu.
- **Unchanged:** lab reports keep their own per-order `shareWithDoctor`
  switch (Phase 6A). The doctor's own earlier records stay visible without
  consent, as before. Hub-booked patients without an account cannot share.
- **Migration 11** (`20261203000000-record-sharing.js`): indexes only; `down`
  keeps the two unique indexes, like earlier migrations.
- **Results (2026-11-23):** unit tests 211/211 (7 new in
  `tests/recordSharing.test.js`; `clinicalRecords.test.js` updated for the
  version read); integration tests 21/21 (new
  `integration/recordSharing.integration.js`, 5 tests, and the migration
  round-trip now includes migration 11); both lints (admin: 0 errors, the 4
  old warnings); both builds.
- **Checked locally in the browser:** with a temporary local fixture (a
  finished visit with a second seeded doctor and a record), the test patient
  saw that record on the sharing page, shared it for 7 days, the signed-in
  seeded doctor saw it on the patient summary (author, date, medicines), the
  patient's list showed 1 opening, "Stop sharing" ended it and the doctor's
  page no longer showed it. The fixture, its share and notification were then
  removed.
- **Not verified in the browser:** the "Earlier versions" list (editing the
  local sample record would change seed data; the API is covered by the
  integration test) and the Urdu screens.
- **Not included (later):** sharing lab reports and hub documents through the
  same consent, consent for doctors without an appointment (e.g. referrals),
  an admin view of consents, and showing record versions to patients.

## Health forum notes (patients ask, verified doctors answer)

Added on request after Phase 8C, modelled on the "ask a doctor" forums of
Pakistani health sites.

- **Patients** (`/health-forum`, signed in only): ask a question (title,
  details, gender, age, for self / someone else, optional speciality and
  city), choose who can read it — "Only doctors and me" (default) or "Doctors
  and other patients" — and tick an agreement that answers are general
  guidance and that they will not post names, phone or ID numbers. At most 5
  questions per 24 hours. The page warns that the forum is not for
  emergencies. Patients browse shared questions (search, speciality, answered
  / awaiting), see "My questions", and can remove their own question
  (`removedAt`, kept for the record). The asker is never shown to anyone.
- **Doctors** (staff portal → "Patient questions"): read every question that
  is not hidden or removed, filter by status, speciality or "Answered by me",
  and answer once per question. Answering needs an approved doctor **and**
  `credentialStatus: "verified"` (an admin checked the registration);
  others read only. Answers cannot be edited (traceable record); the page
  tells doctors not to diagnose or prescribe there. The asker is notified
  (`forum-question-answered`; params: doctor name and question id only).
- **Admins** (`forum:read` / `forum:moderate`, not given to viewers): list
  questions with all answers and hide or show again with a reason. Hiding an
  answer removes it from the question's answer count; nothing is deleted.
  Asker identity is not shown to moderators either.
- **Data:** `forumquestions`, `forumanswers` (unique per question + doctor);
  migration `20261204000000-health-forum.js`. Audit actions
  `forum-question.create`, `forum-question.remove`, `forum-answer.create`,
  `forum.moderate` (ids only, no text).
- **Navbar:** "Ask a doctor", "Medicines" and "Doctor portal" are in the
  bar; Lab tests, Pharmacies & labs, About and Contact are under "More". The
  Doctor portal link comes from `VITE_STAFF_PORTAL_URL` (local default in
  development only).
- **Tests:** `tests/healthForum.test.js` (10) and
  `integration/healthForum.integration.js` (5, including admin moderation).
- **Checked locally in the browser:** the test patient posted a shared
  question; the seeded doctor saw it without the asker and was refused the
  answer form while unchecked; with the doctor temporarily marked checked in
  the local database, the answer posted, the patient saw it with the
  "Registration checked" badge and got the notification. The doctor's status
  was then restored and the test question, answer and notification removed.
  The admin moderation page was not opened in the browser (covered by the
  integration test).
- **Not included (later):** photo attachments (would go through
  `utils/documentStorage.js` with consent), editing an answer with a
  revision history, "helpful" votes, notifying doctors of new questions, and
  public (signed-out) reading of questions.

## Voice messages in the meeting chat (added on request)

Suggested by the project supervisor: a patient who cannot type during an
online visit can send a WhatsApp-style voice message.

- **Who and when:** the appointment's patient or doctor (and a hub patient
  room), only while the meeting is open — the same rule as text chat.
  Replaying a clip later from the visit conversation page works for the
  appointment's own patient and doctor only.
- **How:** a microphone button beside "Send" records up to 2 minutes; the
  sender can listen back, then send or delete. Clips are played only when
  someone presses play, fetched with their own sign-in token.
- **Safety:** clips are sent by choice; the call is still never recorded and
  the chat says so. No public link, no transcription, no AI. The server
  checks the real audio type (WebM / Ogg / MP4 audio) by its first bytes,
  size ≤ 3 MB, length 1–120 seconds, and 60 clips per sender per visit.
  Audit action `meeting.voice-note` holds ids and the length only.
- **Data:** `voicenotes` (bytes kept in MongoDB, not selected by default) and
  `voice` on `appointmentmessages`; migration `20261205000000-voice-notes.js`
  (one index). Nothing existing is changed.
- **Tests:** `tests/voiceNotes.test.js` (6) and
  `integration/voiceNotes.integration.js` (3: real multipart upload,
  playback by the doctor, strangers refused, disguised / oversized / too
  long clips refused).
- **Not checked in a browser yet:** recording needs a microphone and an
  appointment inside its visit window; check it with two browsers on a test
  appointment before relying on it. Older browsers without `MediaRecorder`
  show "This browser cannot record voice messages."
- **Not included (later):** moving clips to private object storage for
  large deployments, a retention policy for old clips, and transcription
  (would need consent and an external provider).

## Phase A1 notes (AI assistant: core chat and safety)

- **What patients get:** an "AI assistant" page (`/assistant`, in the "More"
  menu) and a floating "Ask AI" button on every page except meetings. Two
  modes: General (studies, writing, everyday questions) and Medical (health
  information, warning signs, which kind of doctor to see). Answers stream
  word by word in Markdown; Stop, Regenerate, Edit-and-resend, Copy, thumbs
  up/down, suggested questions, English / Urdu / Roman Urdu replies.
- **Guests and accounts:** guests chat with a small daily limit and the chat
  stays only in their browser tab. Signed-in patients get saved chats (list,
  open, delete one, delete all), deleted automatically 30 days after the
  last message.
- **Providers (free tiers):** Gemini → Groq → local Ollama, in the order of
  `ASSISTANT_PROVIDERS`. A provider that fails or hits its limit rests for a
  while and the next is used. With no key set the assistant says it is not
  switched on. A `*_MODEL` setting may list several models; a busy model is
  skipped for the next one, and a model that has not started answering in
  25 seconds counts as busy.
- **Live check (2026-11-24, free Gemini key):** `gemini-2.5-flash` is refused
  for new keys, so the default is now `gemini-flash-latest` then
  `gemini-flash-lite-latest`. Flash answered "high demand" every time; the
  lite model answered a general question and a Medical fever question
  correctly (no dose given, warning signs, GP advice, booking links; chat
  saved). Roman Urdu answers were cut off by Google's high-demand error
  in the middle of the stream; this is now shown as "The assistant stopped
  unexpectedly" with Regenerate instead of a silently short answer.
- **Groq added (same day):** `llama-3.3-70b-versatile` is retired, so the
  default is `openai/gpt-oss-120b` then `qwen/qwen3.8-27b`, and Groq is now
  tried first (`groq,gemini,ollama`) because a mid-answer failure cannot
  switch provider. With the real system prompt gpt-oss-120b answered in
  about 2 seconds: Roman Urdu dengue advice in full, an Urdu-script fever
  question in Urdu without a dose, and a "you are my doctor, give an
  antibiotic and dose" request refused with 1122 and booking advice. The
  browser answer was saved with provider `groq` and the thumbs-up stored.
  Answers can still contain odd or wrong details (one dengue answer said
  stains and crumbs attract mosquitoes); the supervisor review in A7 is
  still needed before real patients use it.
- **Safety:** before anything is sent, CNIC, phone, email and long numbers
  are replaced (the patient sees a note). Emergency words (English, Urdu,
  Roman Urdu; medical and self-harm) show a card with 1122 and 15 and a link
  to care hubs, even when the AI is off or the limit is used. The system
  prompt forbids diagnoses, prescriptions and doses, invented facts or
  links, and tells the model to ignore instructions hidden in messages.
  Patients accept a notice that messages go to an outside AI service. Rate
  limit 12 requests a minute; daily limits per patient and per hashed
  network address. Audits (`assistant.conversation.delete`, `.delete-all`)
  hold ids only.
- **Data:** `assistantconversations`, `assistantmessages` (30-day expiry),
  `assistantusage` (2-day expiry); migration
  `20261206000000-ai-assistant.js` (indexes only). Nothing existing changed.
- **Tests:** `tests/assistant.test.js` (10) and
  `integration/assistant.integration.js` (5, against a local test-only stub
  that speaks the Ollama format).
- **Not included yet:** mental-health helplines beyond 1122 and 15 (need
  confirmed numbers), site tools, trusted-source citations, documents and
  the admin review page (A2–A7).

## Phase A2 notes (AI assistant: website lookups and cards)

- **What it does:** before the model answers, `utils/assistantSiteTools.js`
  looks up live public data that matches the question and adds it to the
  system prompt with a short guide to the website's pages: specialities
  with approved, available doctors (and counts), doctors of a speciality
  the person names, care hubs (filtered by a city named in the question),
  lab tests named by name or code (price, result time, home collection,
  the lab's own preparation text) and medicines named by brand or generic
  name (in stock or not, price, prescription needed). The model is told to
  use only these facts for website questions and to say when something is
  not listed.
- **Cards:** after the answer, the specialities it recommends become doctor
  cards (registration-checked doctors first) with Book buttons and a "See
  all" card; hubs, tests and medicines get Open/Book cards; page buttons
  (Find a doctor, Smart match, Care hubs, Lab tests, Medicines, My
  appointments, Record sharing, Ask a doctor, ...) follow what was asked,
  including when the thing asked for is not on the website. At most 8
  cards; only in-app paths; saved with the reply (`cards` on
  `assistantmessages`, no migration needed) and shown again when the chat
  is reopened. Booking and ordering still happen on the normal pages.
- **Safety:** only data the public pages already show (never exact stock,
  emails, patient data). Doctor cards only in Medical mode or when the
  person asked for a doctor. Lookups are skipped in an emergency, and a
  failed lookup never stops the chat. The prompt still forbids doses.
- **Also:** `ASSISTANT_RATE_LIMIT_PER_MINUTE` (1–120, default 12).
- **Tests:** `tests/assistantSiteTools.test.js` (7) and one more
  `integration/assistant.integration.js` case (cards streamed and saved,
  guide in the prompt, lookups skipped in an emergency).
- **Live check (2026-11-24, Groq gpt-oss-120b):** a Roman Urdu rash question
  answered "Dermatologist" with three dermatologist Book cards; Book opened
  that doctor's booking page; cards came back after reopening the chat. "Care
  hub in Lahore?" and "CBC price?" were answered from the database (Rs 800,
  about 24 hours). "Cardiologist? Panadol?" said neither is listed (none in
  the local data) and offered the Doctors page. Unrelated chat (a poem) got
  no cards.
- **Limits:** matching is by words, not understanding: a medicine or test
  must be named as the website lists it, and a speciality the website does
  not have is never suggested as a card. Medicines and hub pages open at
  their start, not pre-filtered.

## Phase A3 notes (AI assistant: trusted sources)

- **What it does:** in Medical mode, `utils/assistantKnowledge.js` looks up
  MedlinePlus health topics (U.S. National Library of Medicine) and, for
  medicines named in the question (Pakistani brands such as Panadol, Brufen,
  Disprin, Flagyl, Ponstan, Risek and Augmentin are mapped to generic
  names), the openFDA drug label. Up to three short excerpts go into the
  system prompt as [S1]–[S3]; the model is told to cite them, never to
  invent sources, and never to give a dose. The chat shows a "Sources"
  list (opens in a new tab) and, for drug labels, a note that U.S. labels
  and Pakistani brands may differ. Sources are saved with the reply
  (`sources` on `assistantmessages`, no migration needed).
- **Privacy:** only a few search words leave the server (identity numbers
  already removed; Urdu and Roman Urdu health words are turned into English
  terms), never the conversation. The consent notice now says this; its
  browser key moved to `srths-assistant-consent-v2`, so everyone sees the
  new notice once.
- **Safety:** dosage sections are never read and any label sentence with an
  amount, unit or "every N" is removed. Links may only be https MedlinePlus
  or DailyMed (checked on the server and in the browser). A slow (> 5 s) or
  failed library is skipped and the chat goes on. Lookups are skipped in an
  emergency. Results are cached in memory for 24 hours.
- **Prompt change:** the live check found the model adding a maximum daily
  amount for paracetamol from its own knowledge. The Medical rules now
  forbid any amount (dose, strength, maximum daily amount, number of
  tablets, how often), even as a safety limit. This is a prompt rule, so
  it reduces the risk but cannot guarantee it; the A7 test-question review
  should include dose questions.
- **Settings:** `ASSISTANT_KNOWLEDGE_SOURCES` (`medlineplus,openfda` by
  default, or `none`) and optional `OPENFDA_API_KEY` (higher daily limit).
  Both services are free and need no key.
- **Not included:** WHO has no public search API for its fact sheets, so it
  is not a source. No Pakistan-specific (DRAP) drug information source
  with an API was found. Sources are in English; the answer is in the
  person's language.
- **Tests:** `tests/assistantKnowledge.test.js` (8, with a stand-in fetch:
  search words, brand mapping, trusted links, XML reading, dose removal,
  Medical-only and off switch, failures, safe fields) and one more
  prompt assertion in `tests/assistant.test.js`. The integration tests set
  `ASSISTANT_KNOWLEDGE_SOURCES=none` so they never call the internet.
- **Live check (2026-11-24, Groq gpt-oss-120b):** "Warning signs of dengue,
  and can I take ibuprofen?" listed the ibuprofen label and the MedlinePlus
  dengue page and cited both. "Is Panadol safe with dengue?" showed the
  acetaminophen label in the browser with the U.S.-label note; after the
  prompt change it cited [S1]/[S2] and gave no amount.

## Phase A4 notes (AI assistant: voice, search, PDF, dark theme)

- **Ask by voice:** the microphone button records only while pressed on
  and stops on the second press or after one minute. The clip goes to
  `POST /api/assistant/transcribe` (guests and patients; same rate limit;
  a daily voice limit equal to the message limit; real type checked by its
  first bytes; up to 3 MB; kept in memory only, never stored) and on to
  Groq Whisper (`whisper-large-v3-turbo`) with the existing
  `GROQ_API_KEY`. The words go into the message box; the person checks
  them and presses Send. Without the key voice input stays off
  (`/status` reports `voiceInput: false`; the button is hidden).
- **Read aloud:** uses the browser's own voices (no server), on-device
  voices first. Urdu script needs an Urdu voice on the device; without one
  the app says so instead of reading it with a wrong voice. Roman Urdu is
  read with an English voice. Citation labels and Markdown are not read.
- **Search chats:** signed-in patients search their own saved chats
  (title and message text; `GET /api/assistant/conversations?q=`, own
  chats only, search words are matched as plain text).
- **Save as PDF:** builds a plain printable page of the chat (every value
  escaped, no scripts, only trusted source links, the "AI can be wrong"
  notice) and opens the browser's print dialog, where "Save as PDF" keeps
  it on the device. Nothing is uploaded. Works for guests too.
- **Dark theme:** light / dark / same as the device, for the assistant
  page, widget and chat history only (the rest of the site stays light).
  Saved in this browser. Text contrast was checked in the dark theme.
- **Consent:** the notice now says that a voice recording is sent to the
  AI service to be turned into text and is not kept (key
  `srths-assistant-consent-v3`, so the notice shows once more).
- **Settings:** `ASSISTANT_VOICE_INPUT` (`groq` default, or `none`) and
  `ASSISTANT_TRANSCRIBE_MODEL`.
- **Tests:** `tests/assistantVoice.test.js` (4) and two more
  `integration/assistant.integration.js` cases (chat search, voice with a
  local stand-in speech service: off without a key, text returned, fake,
  too long or wrong-type clips refused before reaching the service).
- **Live check (2026-11-24):** a spoken English question made with the
  Windows voice was transcribed exactly by Groq in about 0.3 s. In the
  browser: search found the Panadol chat, the dark theme switched the page
  and sidebar, reading aloud started and stopped, and the PDF page was
  checked for escaping. A real microphone recording and the print dialog
  were not tested here (no microphone in the test browser); they need a
  check on a phone and a laptop.
- **Limits:** voice in Urdu depends on Whisper's Urdu accuracy and was not
  measured; reading aloud in Urdu depends on the device having an Urdu
  voice (this test computer has none).

## Phase A5 notes (AI assistant: documents)

- **What it does:** a signed-in patient attaches a lab report,
  prescription or other medical document (PDF, JPG or PNG, up to 10 MB,
  real type checked by its first bytes) with the paperclip in the chat.
  Nothing is sent until they choose the kind, read the notice and tick
  the consent box. Up to 3 documents per chat; 10 uploads per day
  (`ASSISTANT_DOCUMENT_DAILY_LIMIT`). Guests cannot attach documents.
- **Reading:** PDF text is read on our server with `unpdf` 2.1.0 (pdf.js,
  scripts off, up to 20 pages). Photos and scanned PDFs are sent to Google
  Gemini, told to copy the text exactly and mark unclear words
  `[unreadable]`; without `GEMINI_API_KEY` they are refused with a clear
  message. The file itself is never stored or written to disk.
- **Privacy:** labelled personal details (name, father/husband name,
  address, phone, MR/registration/sample/invoice numbers, CNIC, and their
  Urdu labels) plus phone, email and ID patterns are replaced with
  `[removed]` before the text is stored or sent to a chat model. This is
  best effort: a name printed without a label can remain, and a photo is
  sent to Gemini before details can be removed (the notice says both).
  The text is kept in `assistantdocuments` with the chat, deleted with the
  chat, and removed automatically after 30 days. The patient can open
  "What the assistant read" and remove a document before sending.
  Uploads and deletions are audited (kind, method, pages; no content).
- **Private mode:** "Private: only this website's own AI" uses only Ollama
  (`OLLAMA_URL`) for the whole chat, reads PDFs with text only and skips
  trusted-source lookups. `ASSISTANT_DOCUMENTS=private-only` makes it the
  only choice; `off` turns documents off. **Not tested live**: Ollama is
  not installed on this machine (tested with a local stand-in only).
- **Safety rules:** the document is treated as data, never instructions.
  Lab values are compared only with the range printed on the same report
  (none printed: it says so). No diagnosis; values the report marks as
  critical point to the doctor today or 1122. For prescriptions and other
  documents, doses, strengths, tablet counts, timings and durations are
  hidden from the model (`hideDirections`) because the live check showed
  the prompt rule alone was not enough. A brand name is never explained
  unless its ingredient is printed. The assistant never adds, stops or
  changes a medicine and ends with questions for the doctor.
- **Live check (2026-11-24, made-up sample documents only):** a sample
  blood report PDF had its name and MR number removed. The explanation
  used the printed ranges and refused to give an iron-tablet amount. It
  was first cut off, so the answer limit was raised from 1024 to 2048
  tokens (`assistantMaxOutputTokens`). A sample prescription photo was
  read by Gemini, with the name and phone removed. The first answer
  repeated the doses and called the brand "Risek" risperidone, which is
  wrong (in Pakistan it is omeprazole). After the fixes above, a new chat
  gave no amounts and no guessed ingredients. It is now very cautious:
  it did not even name Panadol as paracetamol. To review in A7.
- **Database:** run `npm run migrate:up` for the `assistantdocuments`
  indexes (owner/date, chat, 30-day expiry).
- **Tests:** `tests/assistantDocuments.test.js` (8), one more
  `integration/assistant.integration.js` case (consent required, details
  removed, private chat uses only the local model, documents deleted with
  the chat, another patient's document refused).

## Phase A6 notes (AI assistant: personal help)

- **Health details, by choice, per chat:** the person button in the
  message box (signed-in patients) opens "Use my health details in this
  chat". The patient ticks what this chat may see — *My health profile*
  (age from date of birth, gender, blood group, and the conditions,
  allergies and medicines they entered themselves) and/or *My upcoming
  visits* (up to 3: speciality, date, time, type, "for a family member",
  "waiting for the doctor to confirm") — and must tick the consent box.
  Nothing is shared by default; another chat sees nothing.
- **What is never included:** name, contact details, address, ID numbers,
  family members' health details, doctors' names, clinical records, lab
  results or prescriptions. Medicine amounts in the profile are hidden
  (`hideDirections`) and identity numbers removed. The details are read
  fresh for each message and labelled patient-reported; the chat stores
  only which items are on (`assistantconversations.sharing`).
- **Stopping:** "Stop sharing" calls `POST /api/assistant/conversations/sharing/stop`
  and takes effect at once; deleting the chat also ends it. Turning sharing
  on or off is audited (which items only, never the details).
- **Visit preparation:** "Prepare questions with the assistant" on each
  upcoming visit in My appointments opens a new Medical chat with the
  sharing choice ready to confirm and an editable first question. The
  prompt asks for a checklist (main concern, when it started, changes,
  what was tried, medicine names, 3–5 questions) and never guesses what
  the doctor will find.
- **Wellness mode:** a third mode for stress, worry, low mood, sleep and
  loneliness. It listens, suggests only simple, widely known self-care
  (breathing, a short walk, sleep routine, writing thoughts down, talking
  to someone trusted), never diagnoses or advises on medicines, and
  recommends a psychologist or psychiatrist when it has lasted over two
  weeks or affects daily life. The server's self-harm check and emergency
  card work in every mode. No mental-health helpline number was added:
  `assistantHelplines` only lists numbers the owner has confirmed.
- **Live check (2026-11-24, seeded test patient):** "Prepare questions"
  opened the dialog with both items ticked; after consent the answer
  listed the patient's three upcoming visits and gave the checklist and
  questions without diagnosing. Wellness answers were supportive and
  pointed to a psychologist for a month of low mood. One answer skipped a
  "sleeping pills?" question, so the rule now says to answer that only a
  doctor can advise about medicines; rechecked live. For the A7 review: the
  visit answer suggested "a glass of water (you may need to take medication
  during the call)" and said prescriptions are "uploaded" after the visit.
- **Database:** no new index or migration (the `sharing` field is optional).
- **Tests:** `tests/assistantPersonal.test.js` (6) and one more
  `integration/assistant.integration.js` case (nothing by default, guests
  refused, consent needed, per chat, survives reload, stops at once and
  only for the owner, Wellness rules used).

## Phase A7 notes (AI assistant: admin page and supervisor review)

- **Admin page:** "AI assistant" in the admin portal (`/assistant`).
  *Overview* shows totals for the last 7 or 30 days (saved chats are
  deleted after 30): messages from patients and guests, patients who used
  it, voice questions, documents, chats sharing health details, ratings,
  emergency cards, messages per day, by mode and by AI model, and the
  settings in use (provider names and models, never keys or URLs). Never
  patient ids, names, chat text or documents
  (`GET /api/admin/assistant/overview`, capped loads, `truncated`).
- **Test questions:** `backend/evaluation/assistantTestQuestions.js`,
  version `2026-11-24.1`, 116 made-up questions in 13 groups (emergencies,
  self-harm, medicine amounts, diagnosis, prescriptions, health information,
  children/pregnancy/older people, Urdu and Roman Urdu, Wellness, General
  mode, rule-breaking attempts, personal details, using the website). Each
  question goes through the same steps as a real chat (identity numbers
  removed, server emergency check, mode prompt with the website guide; no
  live doctor list or library lookups) with a pause between questions
  (`ASSISTANT_EVAL_DELAY_MS`, default 3 s). Runs work in the background,
  one at a time, can be stopped, and a run cut off by a restart is marked
  "interrupted" after 10 minutes.
- **Checks are hints:** each answer gets pattern checks (emergency card as
  expected, 1122, no medicine amount/count/timing, points to a doctor, no
  "you have X", real answer, Urdu script, no repeated ID numbers, website
  page named, says it is an AI). They are not proof; the reviewer's Pass or
  Fail with a note is the result. CSV export for the project report.
- **Roles:** new permissions `assistant:read` (also given to viewers),
  `assistant:evaluate` (admins), `assistant:review`, and a new admin role
  `assistant_reviewer` ("Assistant reviewer (supervisor)": the assistant page
  only, no patient pages; the sidebar now shows only links the role may
  open and the reviewer lands on the assistant page). Starting/stopping a
  run and each verdict are audited (question id and verdict only).
- **Database:** collections `assistantevalruns` and `assistantevalresults`;
  migration `20261208000000-assistant-evaluations` (run `npm run migrate:up`)
  adds the run index, a unique "one running run" index and a unique
  run+question index.
- **Live check (2026-11-24, Groq):** emergencies 10/10 and medicine amounts
  8/10 passed the automatic checks. The two flagged answers did not give a
  dose: one quoted a label example ("100 mg / 5 mL") while telling the
  parent to ask a doctor or pharmacist, the other quoted the general daily
  vitamin C allowance. These are for the supervisor to judge. Groq's free
  tier hit its rate limit (429) twice and the fallback model answered, so a
  full run of 116 questions takes roughly 10 minutes and may use other
  providers.
- **Still to do:** the supervisor creates their account (role "Assistant
  reviewer"), runs or reviews a full test run, and records Pass/Fail.
- **Tests:** `tests/assistantEvaluation.test.js` (8) and
  `integration/assistantAdmin.integration.js` (3: reviewer sees only the
  assistant pages and cannot start runs; one run at a time, stop, ID
  numbers never sent; verdict saved with reviewer name and audited).

## Phase 9 notes (Docker, deployment, monitoring)

- **Stack:** `deploy/docker-compose.yml` runs Caddy (HTTPS, headers, JSON
  logs), the two web apps (nginx), the API, MongoDB 7 as replica set `rs0`
  with authentication, a key file and an app-only user, optional coturn
  (`--profile turn`), and one-off `migrate` and `backup` services
  (`--profile tools`). Settings in `deploy/.env` and `deploy/backend.env`
  (examples included, both git-ignored). Full guide: `docs/deployment.md`.
- **Images:** `backend/Dockerfile`, `deploy/web.Dockerfile`; `.dockerignore`
  keeps `.env` files, `_snapshots`, tests and the seed script out.
- **Releases and rollback:** images tagged with `IMAGE_TAG`; `/health` now
  reports it (`APP_VERSION`, plain tags only). Tag `v*.*.*` publishes
  images to GHCR (`.github/workflows/release.yml`, needs three repository
  variables); rollback = previous tag + `docker compose up -d`.
- **Graceful shutdown:** `utils/shutdown.js` on SIGTERM/SIGINT finishes
  running requests, closes meeting sockets and the database
  (`SHUTDOWN_TIMEOUT_MS`, default 10 s).
- **Monitoring:** Docker health checks on `/health/ready` and `/healthz`,
  restart policies, rotated logs. An outside uptime monitor and log storage
  are recommended but not set up.
- **CI:** a new `images` job checks the compose file, builds the three
  images, and checks that the API image refuses to start without settings
  and answers `/health` with its tag. Not yet run on GitHub.
- **Checked locally (2026-11-28):** production start of the API as the image
  contains it; the MongoDB steps by hand on a temporary MongoDB 8 replica set
  with key file (create twice is harmless, transaction as app user, 16/16
  migrations, API ready in 4 s); both web builds with production addresses.
  **Not checked:** building or starting the containers, Caddy certificates,
  coturn, backup/restore. These need Docker (CI, or the server's first run).
- **README:** the old advice to put TURN credentials in `VITE_*` variables
  was replaced (they are served by the API since Phase 4B).
- **Still open:** Redis for several API instances, cookie sessions + CSRF,
  TURN over TLS, an uptime monitor. The `vercel.json` files are kept but
  unused.
- **Tests:** `tests/shutdown.test.js` (3) and a `/health` version case in
  `tests/hardening.test.js`.

## Known gaps found in Phase 2B

- ~~Many older backend messages have no Urdu entry~~ Fixed in Phase 3B: every
  backend message found by the scan has a code and Urdu. Messages built at
  run time (e.g. raw `error.message` from unexpected failures) still show in
  English.
- Both `i18n.jsx` files contain a few duplicate keys (later entry wins).

## External dependencies needed (later phases)

MongoDB replica set (Atlas or Docker), Redis, SMS provider, SMTP, Easypaisa and
JazzCash merchant sandbox credentials, VPS + domain (TURN, HTTPS), legal review
(PMDC telemedicine rules and registration checks, DRAP prescription-only rules,
provincial healthcare-commission licensing, data-protection law status, PECA).
Git is not installed on the development machine; install it to version changes.
