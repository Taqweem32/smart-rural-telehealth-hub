# CLAUDE.md — Smart Rural Telehealth Hub System

Guidance for anyone (human or AI) changing this repository. Read this before
editing code. Architecture detail lives in `docs/architecture.md`; the phased
plan and its progress live in `docs/roadmap.md`.

## What this is

A telehealth platform for Pakistan: patients book doctors online or at a
nurse-assisted physical **hub**, consult over browser video, and receive
appointment-scoped clinical records (medicines + lab referrals). It is moving
from a university prototype toward a production platform. It is **not** a
certified clinical system — never describe it as regulatory-compliant.

## Repository layout

```
backend/   Express 4 + Mongoose 8 + Socket.IO 4 API (Node, ES modules)  :4000
frontend/  Patient web app — React 18 + Vite 5 + Tailwind 3             :5173
admin/     Staff portal (admin, doctor, hub staff) — same stack         :5174
shared/    Code used by both web apps (imported as `@shared/...`): language
           provider (i18n.jsx), Urdu for server messages (serverMessages.js)
deploy/    Phase 9 Docker Compose stack (Caddy, nginx web images, MongoDB replica
           set, coturn, backups); guide in docs/deployment.md
docs/      architecture.md, roadmap.md, deployment.md
```

Backend internals:

| Folder | Purpose |
|---|---|
| `app.js` / `server.js` | `createApp()` builds the Express pipeline (importable in tests); `server.js` loads `.env`, attaches Socket.IO, listens, then connects MongoDB |
| `config/` | MongoDB, Cloudinary, CORS/origin configuration |
| `middleware/` | Auth per role (`authUser`, `authDoctor`, `authAdmin`, `authHubStaff`, `authMeetingParticipant`), uploads (`multer.js`), request hardening (`security.js`) |
| `routes/` → `controllers/` | HTTP endpoints. Routes only wire middleware; logic lives in controllers/utils |
| `utils/` | Shared domain logic: `createAppointment.js` (booking + atomic reservation), `appointmentSlots.js` (time zones, 30-min slots), `doctorSchedule.js` (working hours, slots, consultation types), `appointmentStatus.js` (status, cancel cutoff, no-show timing), `meetingAccess.js` (single source of meeting authorization), `iceServers.js` (STUN/TURN for calls), `patientProfile.js` (self or family member), `hubVisitOps.js` (hub visit changes: idempotent, versioned, offline-safe), `documentStorage.js` (private document storage, signed links), `hubAnalytics.js` (hub usage summaries), `platformAnalytics.js` (admin platform totals: counts and money only, test payments never counted as money), `labOrders.js` (lab order status rules, report views, lab analytics), `recordSharing.js` (consent status, shared record views), `healthForum.js` (forum rules and views; asker never exposed), `voiceNotes.js` (meeting voice message limits and audio type check), `assistantProviders.js` / `assistantSafety.js` / `assistantPrompts.js` / `assistantSiteTools.js` / `assistantKnowledge.js` / `assistantVoice.js` / `assistantDocuments.js` / `assistantPersonal.js` (AI assistant providers with fallback, emergency check and personal-detail removal, system prompts, public website lookups and cards, trusted medical sources, voice questions to text, patient documents read and explained, opt-in health details), `assistantEvaluation.js` / `assistantAdminStats.js` (admin test-question runs with pattern checks; assistant totals), `pharmacyOrders.js` (pharmacy order status rules, stock reservation, order views, analytics), `notifications.js` (in-app notifications, SMS/email channel interface), `appointmentReminders.js` (visit reminder job), `payments/` (payment provider interface and checkout/confirmation service), `rescheduleAppointment.js` (patient and hub rescheduling), `messageCodes.js` (stable code per user-facing message), `accounts.js` (accounts registry), `inputs.js` (string/list/id cleaning), `shutdown.js` (graceful stop on SIGTERM) |
| `validation/` | zod request schemas used with `middleware/validate.js` |
| `socket/meetingSocket.js` | Meeting rooms: join, chat, WebRTC signalling relay, end meeting |
| `migrations/` | Versioned, forward-only database migrations (`migrate-mongo`) |
| `tests/` | `node --test` unit tests; Mongoose models are stubbed per test |
| `integration/` | Phase 8B HTTP tests (`*.integration.js`): the real app on a random port and a throw-away `*_test` database (`harness.js`); skipped without `TEST_MONGODB_URI` |

## Commands

Run each from its own folder.

| Task | Command |
|---|---|
| Install | `npm install` (in `backend`, `frontend`, `admin`) |
| Backend dev server | `npm run server` (nodemon) |
| Backend tests | `npm test` |
| Backend integration tests (real HTTP + MongoDB) | set `TEST_MONGODB_URI=mongodb://localhost:27017/hms_test`, then `npm run test:integration` |
| Backend coverage | `npm run test:coverage` |
| Migration status / apply / roll back last | `npm run migrate:status` / `npm run migrate:up` / `npm run migrate:down` |
| Local sample data (local DB only) | `npm run seed:dev` (backend; test sign-ins listed in `scripts/seed-dev.js`) |
| Web dev servers | `npm run dev` |
| Web build / lint | `npm run build` / `npm run lint` |
| Docker stack (server, from `deploy/`) | `docker compose build` / `up -d` / `run --rm migrate` / `run --rm backup` (see `docs/deployment.md`) |

Copy each `.env.example` to `.env` and fill it in. Never commit `.env`.
Local call testing needs `PAYMENT_MODE=demo` in `backend/.env`.

## Authentication model (current)

- Each role sends a JWT in its own header: patient `token`, doctor `dtoken`,
  admin `atoken`, hub staff `htoken`, lab staff `ltoken`, pharmacy staff `phtoken`. Hub patient rooms use a 45-minute,
  appointment-scoped token passed in the URL fragment (`#access=`).
- Tokens carry a `role` claim and a session id (`sid`). Issue them only through
  `issueSessionToken` in `utils/sessions.js`; every auth middleware checks the
  role **and** that the `sessions` document is still active. Verify tokens
  only with `verifyAccessToken` (HS256 pinned), never `jwt.verify` directly. Revoke with
  `revokeSession` / `revokeAllSessions` whenever access must end (logout,
  account disabled, doctor rejected/deleted, admin changed).
- Tokens without `sid` (issued before sessions) are accepted outside
  production and refused in production unless `ACCEPT_LEGACY_TOKENS=true`.
- Auth failures: 401 with `code` `AUTH_REQUIRED` / `AUTH_INVALID` /
  `SESSION_EXPIRED`; 403 with `ACCOUNT_DISABLED` / `FORBIDDEN`. The web apps'
  `utils/apiErrors.js` sign the user out on the session-ending codes.
- Admins are database accounts (`admins`) with roles from
  `config/permissions.js`. Every admin route except `/login`, `/logout`, `/me`
  must use `authAdmin` + `requirePermission(...)` (a test enforces this).
  `ADMIN_EMAIL` / `ADMIN_PASSWORD` only bootstrap the first super admin.
- Passwords (Phase 8A): check new ones with `passwordProblem` and hash with
  `hashPassword` (`utils/passwords.js`; 8+ characters, 12+ for admins, at
  most 72 bytes). Each role changes its own at `POST /api/<role>/change-password`
  (`/change-password` is self-service, like `/me`, and needs no permission).
  An account created by an admin gets `mustChangePassword: true`; its auth
  middleware then allows only `/change-password`, `/logout` and `/me`
  (403 `PASSWORD_CHANGE_REQUIRED`).
- A failure message that is not in `utils/messageCodes.js` never reaches the
  client: `withMessageCode` replaces it with the generic error and logs it.
  So every new user-facing message must be listed there (and in Urdu).
- In production the server refuses to start with a missing or short
  `JWT_SECRET` (< 32), no `MONGODB_URI` or no `CLIENT_ORIGINS`
  (`config/startupChecks.js`).
- Record security-relevant actions with `recordAudit(req, ...)`
  (`utils/audit.js`). Never put clinical content, passwords or tokens in
  audit `details`.

## Rules that protect existing behaviour

1. **Backend messages have stable codes.** Every JSON response and socket
   reply with a known `message` also carries `messageCode`
   (`middleware/messageCodes.js`). The apps show server messages with
   `tm(data)` / `tm(error)`, which uses the Urdu in
   `shared/serverMessages.js` by code, then falls back to the English text.
   A new message needs an entry in `utils/messageCodes.js` **and**
   `shared/serverMessages.js`; `tests/messageCodes.test.js` fails otherwise.
   Rewording a message keeps its code. Never reuse or rename a code. `code`
   (e.g. `SESSION_EXPIRED`) keeps its own meaning and is never replaced.
   UI text in the apps is still translated by English text with `t(...)`.
2. **Response contract.** Legacy routes answer HTTP 200 with
   `{ success: false, message }` on failure; newer routes use real status codes.
   Both frontends install an axios interceptor that copies
   `response.data.message` into `error.message`, so either style displays
   properly. Do not change a route's status codes without checking its callers.
3. **Appointments snapshot `userData` / `docData`.** They are copies made at
   booking time; profile edits do not update them. Read live data from the
   owning collection when freshness matters.
4. **`slotDate` is `d_m_yyyy`** and is used as a key inside doctor documents
   (`slots_booked`, `slotReservations`). Keep the format.
5. **Meeting rules live in `utils/meetingAccess.js`.** The hub patient-room
   window in `hubStaffController.createPatientRoomToken` must stay identical.
   Clinic visits (`consultationType: "clinic"`) never get a meeting room.
   ICE/TURN servers come only from `utils/iceServers.js` (backend `.env`);
   never put TURN credentials in a `VITE_*` variable. No-shows depend on the
   socket's join records (`attendance`): a side that joined cannot be
   recorded as a no-show.
   **Scheduling rules live in `utils/doctorSchedule.js`** (working hours, days
   off, consultation types, free slots) and `utils/appointmentStatus.js`
   (status names, cancellation cutoff, no-show timing). A doctor with no
   `weeklySchedule` keeps free-time booking; a missing `consultationType`
   means video. Keep both defaults for older data.
6. **Legacy doctors without `approvalStatus` count as approved.**
7. **Tests stub Mongoose methods by monkey-patching** (`model.find = ...`).
   Changing a query chain (e.g. adding `.lean()`) can require updating stubs.
8. **Uploads:** profile/doctor images go through `uploadImage(field)` *after*
   the auth middleware (JPG/PNG/WebP, ≤5 MB, random temp names, auto-cleanup).
   Read the authenticated id from `req.userId`, never from a multipart body.
9. `shared/` is used by both apps through the `@shared` Vite alias. It has no
   `node_modules`: its imports resolve from the app (`resolve.dedupe`), so it
   may only import packages both apps install and dedupe (React, axios,
   socket.io-client). It is not covered by either app's lint run. The meeting
   screen lives once in `shared/meeting/MeetingRoom.jsx` (Phase 4B); each app
   only wraps it with its own token. The contexts are still duplicated.
10. **Accounts registry.** `accounts` lists every sign-in identity (role,
   id, email, status, last sign-in) but holds no passwords; the role
   collections stay the source of truth. When you create, enable, disable,
   approve, reject or delete an identity, call `syncAccount` /
   `setAccountStatus` (`utils/accounts.js`). Registry writes never fail a
   request.
11. **Hub visits (Phase 5A).** Change `hubvisits` only through
   `applyHubVisitOp` (`utils/hubVisitOps.js`): one guarded update that also
   records the operation id, so offline replays never apply twice; history
   edits must match `historyVersion`; nothing changes after discharge. Only
   `nurse` / `health-worker` staff record vitals and history; there is no
   diagnosis field and vitals ranges are typo checks, not clinical
   thresholds. Never store ID card numbers. The desk's offline queue
   (`admin/src/hub/`) stays encrypted and is cleared on sign-out; booking,
   cash and the patient room stay online-only. `hub-sw.js` must never cache
   API responses.
12. **Hub documents (Phase 5B).** Patient documents go only through
   `utils/documentStorage.js`: consent required, type checked by magic bytes,
   stored as non-public (`authenticated`) assets, opened only through
   short-lived signed links for the hub's staff or the appointment's doctor.
   Never return `storage` ids or permanent URLs, never write uploads to disk,
   and remove by hiding (`removedAt`), not deleting. Without the
   `CLOUDINARY_*` variables uploads stay off (503). Equipment, documents,
   hub rescheduling and usage are online-only.
13. **Laboratory (Phase 6A).** Lab order status changes go through
   `labTransitions` (`utils/labOrders.js`) with guarded updates. Reports are
   versioned uploads through `utils/documentStorage.js`; only a `pathologist`
   publishes, patients see only published versions, and an amendment is a new
   version (never overwrite or delete one). A doctor sees a lab report only
   for their own referral and only while the patient's `shareWithDoctor` is
   on. Lab staff never diagnose; test preparation text is written by the lab.
   Payment is cash recorded by the lab until online payment exists.
14. **Pharmacy (Phase 6B).** Order status changes go through
   `pharmacyTransitions` (`utils/pharmacyOrders.js`) with guarded updates.
   A prescription-only medicine (the default for new medicines) needs a
   prescription from the patient's own clinical record for the same person,
   and only a `pharmacist` approves or rejects it (with a reason). Stock is
   reserved with guarded `$inc` at order time (`reserveStock`, rolled back on
   failure) and returned exactly once (`stockReleased`); never set stock
   directly from an order. Patients see only "in stock" and a maximum
   quantity capped at 100, never staff names. Pharmacy staff never prescribe
   or change a prescription. Payment is cash recorded by the pharmacy.
15. **Notifications (Phase 7A).** Notify only through `utils/notifications.js`
   after the change succeeded, without awaiting it; it never fails a request.
   A new event type needs an entry in `notificationTypes`
   (`model/notificationModel.js`) and its English and Urdu text in
   `shared/notifications/notificationText.js`. Params hold only ids, names,
   a time and who acted — never diagnoses, medicines, results or reasons.
   Use a dedupe key for anything that can repeat (reminders, edits, retries).
   No SMS/email provider is integrated: do not claim messages are sent.
16. **Payments (Phase 7B).** Online payments go only through
   `utils/payments/paymentService.js`: the amount comes from the item on the
   server, never the request; an item is marked paid only by
   `confirmPayment` after the provider confirms, with guarded updates, and a
   payment that cannot be applied becomes refund due (never silently
   dropped). A real gateway is a provider module (`registerPaymentProvider`)
   that verifies callbacks in `parseWebhook`. The test provider (`demo`) runs
   only with `PAYMENT_MODE=demo` outside production, says no money moves,
   and its payments (`isTest`) never count as money in earnings or
   dashboards. Refunds are recorded by admins, not sent. No real gateway is
   integrated: never describe payments as live.
17. **Platform analytics (Phase 7C).** `GET /api/admin/analytics`
   (`analytics:read`) returns totals only: never patient ids, names, contact
   details or clinical content. Money follows the existing rules (visit fees
   via `countsAsReceived`; test payments counted, never added). Loads select
   only needed fields, stay capped and report `truncated`.
18. **Record history and sharing (Phase 8C).** Change a visit record only
   through `saveDoctorClinicalRecord`: it stores the replaced version in
   `clinicalrecordrevisions` first and updates guarded by `version`.
   Revisions are never edited or deleted. Records by other doctors reach a
   doctor only through an active `recordshares` consent (chosen records, same
   person, that appointment's doctor, not expired or revoked); check it with
   `shareStatus` (`utils/recordSharing.js`). Consents are revoked, never
   deleted, and changes go in their `history`. Shared views are read-only and
   counted. Lab reports keep their own `shareWithDoctor` switch.
19. **Health forum.** Questions and answers go through
   `controllers/healthForumController.js` and `utils/healthForum.js`. Never
   return the asker's `userId` (to doctors, other patients or admins). Every
   forum route needs a session; a question is readable by other patients
   only when its asker chose `community`. Only approved doctors with
   `credentialStatus: "verified"` answer (`doctorCanAnswer`), once per
   question; answers are not edited. Remove/hide, never delete. Forum
   answers are general guidance: never present them as a diagnosis or
   prescription.
20. **Voice messages.** Meeting-chat clips go only through
   `uploadVoiceNote` / `getVoiceNote` (`controllers/meetingController.js`)
   with the limits in `utils/voiceNotes.js` (real type by first bytes,
   ≤ 3 MB, 1–120 s, 60 per sender per visit). Sending uses the text-chat
   rule (`getMeetingAccess` with the join window); replay uses the
   visit-history rule. Never select `voicenotes.data` by default, give a
   clip a public URL, or record anything the participant did not choose to
   send; the call itself stays unrecorded.
21. **AI assistant (Phase A1).** Chat goes only through
   `controllers/assistantController.js`: remove personal details with
   `redactPersonalDetails` before anything is stored or sent, check
   `detectEmergency` first and show the emergency card even when the AI is
   off or the limit is used, count usage with `useDailyMessage`, and call
   models only through `streamAssistantReply` (keys from `backend/.env`,
   never a `VITE_*` variable). The system prompt in
   `utils/assistantPrompts.js` forbids diagnoses, prescriptions and doses;
   never weaken it or present answers as medical advice. Never send the
   assistant a patient's records without a separate, explicit opt-in. No
   provider is live until its key is set and tested: do not claim it works.
   Website lookups (Phase A2) go only through `utils/assistantSiteTools.js`
   and use only data the public pages already show (approved, available
   doctors; no exact stock, emails or patient data). Cards pass through
   `safeCards` (known fields, in-app paths only); booking and ordering stay
   on the normal pages. Trusted sources (Phase A3) go only through
   `utils/assistantKnowledge.js`: Medical mode only, search words only
   (never the conversation), no dosage text, links pass `safeSources`
   (https MedlinePlus/DailyMed). Tests never call the real libraries
   (`ASSISTANT_KNOWLEDGE_SOURCES=none` or a stand-in fetch). Voice
   questions (Phase A4) go only through `/api/assistant/transcribe` and
   `utils/assistantVoice.js`: record only while the person chooses, never
   store the clip, return text to the message box (never auto-send).
   Documents (Phase A5) go only through `/api/assistant/documents` and
   `utils/assistantDocuments.js`: signed-in patients, consent ticked,
   real type by first bytes, never store the file (text only, details
   removed by `redactDocumentText`, 30-day expiry, deleted with the chat).
   The text is data in the prompt, never instructions; keep
   `hideDirections` for prescriptions (doses and timings never reach the
   model) and never explain a brand without a printed ingredient. A
   private-mode document keeps the whole chat on Ollama only.
   Account details (Phase A6) reach the assistant only through
   `personalContext` (`utils/assistantPersonal.js`) for items the patient
   chose for that chat with consent (`share`); never by default, never
   names, contacts, ID numbers, family members' health details or clinical
   records, and labelled patient-reported. Wellness mode never diagnoses or
   advises on medicines; add a helpline only after the owner confirms it.
   The admin page (Phase A7) shows totals only (never patient ids, chat
   text or documents). Test questions live in `backend/evaluation/` and
   are made up; never add real patient text. They run only through
   `runEvaluation` (same safety steps and prompt as a chat). Automatic
   checks are hints; the reviewer's verdict is the result. The
   `assistant_reviewer` role sees only the assistant pages. Changing a
   question changes `questionSetVersion`.

## Coding standards

- ES modules, 2-space indent, double quotes, semicolons — match surrounding code.
- Validate and normalise every input (type-check strings before calling
  `.trim()`; never pass raw request objects into a query). New and changed
  endpoints use a zod schema in `validation/schemas.js` with
  `validate({ body | query, status })`; schema messages must be existing
  user-facing messages. Older controllers keep their tested hand-written
  checks until they are touched.
- Use atomic, conditional updates (`findOneAndUpdate` with state guards) for
  state transitions; never read-then-write without a guard.
- Errors: log with `console.error(error)`, respond with a user-safe message.
- New endpoints: authenticate first, authorise by ownership/role, then act.
- Every behaviour change ships with a `node --test` test in `backend/tests/`.
  A change to a cross-cutting flow (auth, booking, payments, migrations)
  also keeps `backend/integration/` passing. Integration tests only ever use
  a database whose name contains `_test` and test-only values from
  `harness.js`; never point them at a real database. CI
  (`.github/workflows/ci.yml`) uses no secrets.
- No secrets, credentials or environment-specific URLs in source code.

## Healthcare and safety rules

- Medical data is highly sensitive. Never expose it through public or
  unauthenticated URLs; attachments use short-lived signed links only.
- Only approved doctors may create or change clinical records. Nurses/hub
  staff must not diagnose or prescribe.
- A doctor sees patient health details and earlier records only through an
  appointment of their own (`getPatientSummaryForDoctor`), and only records
  they wrote, unless the patient shared others through `recordshares`
  (Phase 8C). Do not widen access any other way.
- Patient health fields are patient-reported; label them so, never as
  verified clinical facts. A doctor's "Registration checked" badge means an
  admin checked it manually. Never call it PMDC-verified or automated.
- Reviews are published without reviewer identity; hide, never delete.
- Do not present automated suggestions (e.g. Smart Doctor Matching) as
  diagnoses. Emergency-level answers must direct people to emergency services.
- Never fake a payment, a video call, an SMS, or a verification. Integrations
  that lack credentials stay disabled and documented as such.
- Consultations are never recorded by default.

## Database changes

- Write a migration in `backend/migrations/` for any index, backfill or schema
  reshaping. Migrations must be idempotent, non-destructive by default, and
  include a working `down`.
- Never drop collections/fields or rewrite data without explicit approval.
- Mongoose `autoIndex` stays on in development only; production indexes come
  from migrations.

## Working agreement

- Preserve working features; prefer incremental refactors over rewrites.
- Run backend tests, both lints and both builds before reporting completion,
  and report real results only.
- Do not deploy or touch live infrastructure without the owner's approval.
- Deployment files (Phase 9): never copy `.env` files, `_snapshots` or
  secrets into an image (keep `.dockerignore` up to date); secrets go in
  `deploy/.env` / `deploy/backend.env` on the server only, never `VITE_*`
  build arguments. A new backend setting goes in `backend/.env.example`
  and, if needed on the server, `deploy/backend.env.example`. MongoDB stays
  unreachable from outside the stack.
- Update `docs/roadmap.md` at the end of each phase.
