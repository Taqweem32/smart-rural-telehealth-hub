# Architecture — Smart Rural Telehealth Hub System

Status: describes the system as of Phase 8A (done), Nov 2026. Target
architecture items are marked **(planned)**.

## 1. System context

```
 Patient browser ──┐                                   ┌── MongoDB (Mongoose 8)
 (frontend :5173)  │  HTTPS JSON + Socket.IO (wss)     │
                   ├──────────────► backend API :4000 ─┼── Cloudinary (images,
 Staff browser ────┘   (Express 4 + Socket.IO 4)       │   authenticated chat files)
 (admin :5174: admin, doctor, hub staff)               └── (planned) Redis, SMS,
                                                           email, payment gateways
 Patient ◄──── WebRTC audio/video, peer-to-peer (STUN; TURN optional) ────► Doctor
```

- The API is stateful (Socket.IO). It must run on a persistent Node host that
  allows WebSocket upgrades — not a serverless function.
- Video/audio never passes through the API; only signalling does. Nothing is
  recorded.
- ICE servers (STUN, optional TURN) come from the API
  (`utils/iceServers.js`) to authenticated meeting participants only; TURN
  credentials are short-lived when `TURN_SHARED_SECRET` is set. They are never
  built into the web apps.

## 2. Backend request pipeline

`app.js` (`createApp()`) builds the pipeline; `server.js` loads `.env`,
attaches Socket.IO, starts listening immediately, then connects to MongoDB
(exiting with code 1 if that fails). Order:

0. `addMessageCodes` — adds `messageCode` to every JSON body (see below)
1. `helmet` security headers, `x-powered-by` disabled
2. CORS allowlist from `CLIENT_ORIGINS` (`config/cors.js`, shared with Socket.IO)
3. `express.json` (100 kB limit)
4. `stripMongoOperators` — removes `$`-prefixed / dotted keys from body and query
5. Rate limiters — strict on login/registration, general on `/api`
6. Routers → role middleware → (upload middleware) → controller
7. Health endpoints: `GET /health` (liveness), `GET /health/ready` (database)
8. Global error handler — user-safe messages, 400 for upload errors

**Response format.** Failures are `{ success: false, message, messageCode }`,
plus `code` for auth/session categories and `fields: [{ path, message }]` for
zod validation failures. `message` is English; `messageCode` is a stable id
from `utils/messageCodes.js` (also added to meeting-socket replies). Legacy
routes still answer some failures with HTTP 200; newer routes use real status
codes. Both apps translate with `tm(...)`: Urdu by `messageCode` from
`shared/serverMessages.js`, then by text.

**Validation.** `middleware/validate.js` runs a zod schema from
`validation/schemas.js` on `req.body` (replaced by the parsed value) or
`req.query` (parsed into `req.validQuery`); unknown keys are dropped and
operator objects fail type checks. Used by the Phase 3B endpoints; older
controllers keep their own tested checks.

## 3. Roles and authentication

| Role | Header | Issued by | Lifetime | Collection |
|---|---|---|---|---|
| Patient | `token` | `/api/user/login`, `/register` | 7 days | `users` |
| Doctor | `dtoken` | `/api/doctor/login` (approved only) | 12 h | `doctors` |
| Admin | `atoken` | `/api/admin/login` | 8 h | `admins` |
| Hub staff | `htoken` | `/api/hub-staff/login` | 12 h | `hubstaffs` |
| Hub patient room | `token` (meeting only) | hub staff, per appointment | 45 min | — |

Lifetimes are defaults; override with `SESSION_HOURS_PATIENT`,
`SESSION_HOURS_DOCTOR`, `SESSION_HOURS_ADMIN`, `SESSION_HOURS_HUB_STAFF`.

**Sessions.** Every sign-in creates a `sessions` document
(`utils/sessions.js`); the JWT carries its id (`sid`) plus `role`. Each auth
middleware checks the signature, the role and that the session is still
active, so `POST /api/<role>/logout`, disabling an account, rejecting or
deleting a doctor, or changing an admin revokes access immediately. Expired
session documents are removed by a TTL index. Tokens issued before sessions
existed (no `sid`) are accepted outside production, refused in production
unless `ACCEPT_LEGACY_TOKENS=true`. Admins always need a session token.

Auth failures use real status codes and a machine-readable `code`:
401 `AUTH_REQUIRED` / `AUTH_INVALID` / `SESSION_EXPIRED`, 403
`ACCOUNT_DISABLED` / `FORBIDDEN`. Both web apps clear the stored token and
return to sign-in on the session-ending codes.

Tokens are still sent in headers, not cookies: the apps are deployed on
separate origins, so cookie sessions (and CSRF tokens, which header tokens do
not need) wait until the apps share a site in Phase 9.

**Admin accounts and RBAC.** Admins live in the `admins` collection with role
`super_admin`, `admin`, `viewer` or `assistant_reviewer` (Phase A7: the AI
assistant page only, for the supervisor); permissions are mapped in
`config/permissions.js` and enforced per route with
`requirePermission(...)`. `ADMIN_EMAIL` / `ADMIN_PASSWORD` only bootstrap the
first super admin while the collection is empty and are ignored afterwards.

**Accounts registry.** `accounts` holds one entry per sign-in identity
(role, subjectId, email, status `active` / `pending` / `disabled` /
`removed`, lastLoginAt), unique on (role, subjectId). It has no passwords; the
role collections stay the source of truth. It is updated on registration,
sign-in, approval or rejection, enable/disable and deletion; sign-ins repair
missing entries, and migration 3 backfills existing identities. Registry
writes never fail the request. Admins with `accounts:read` (super admin,
admin) can look up which roles use an email (`GET /api/admin/accounts`,
audited). One email may still be used by several roles; making email unique
across roles would need a decision on existing duplicates first.

**Audit log.** `utils/audit.js` writes append-only `auditlogs` entries for
sign-ins (success and failure), sign-outs, permission denials, admin changes,
doctor reviews, hub and provider changes, cash payments, hub patient-room
tokens and clinical-record reads/writes. Entries hold ids and counts only,
never clinical content or secrets.

## 4. Data model (MongoDB)

| Collection | Key fields | Notes |
|---|---|---|
| `users` | name, email (unique), password (bcrypt), profile, `emergencyContact`, bloodGroup, allergies[], currentMedications[], conditions[], `dependents[]` (family members, archived not deleted) | Patients. Health fields are patient-reported |
| `doctors` | profile, approvalStatus, fee, location, `slots_booked`, `slotReservations`, `reservedMeetingMinutes`, pmdcNumber, qualifications[], subSpecialities[], `credentialStatus` (unsubmitted/submitted/verified/rejected), `timeZone`, `weeklySchedule[]` {day, start, end}, `daysOff[]` (ISO dates), `consultationTypes[]`, `instantUntil` (instant visits on until) | Reservation arrays enforce no double booking. "verified" = checked manually by an admin. Empty weeklySchedule = hours not set (free-time booking) |
| `appointments` | userId, docId, bookingSource (online/hub), hubId, slotDate, slotTime, timeZone, scheduledAt, `consultationType` (video/audio/clinic), approvalStatus, payment*, meetingEndedAt, isCompleted, `noShow` {party: patient/doctor, recordedAt, recordedBy}, `attendance` {patientJoinedAt, doctorJoinedAt} (first meeting joins), `isInstant`, `followUpOf`, cancelledAt/cancelledBy, `userData`/`docData` snapshots, `patientProfile` (self or family member snapshot), rescheduleCount, rescheduleHistory[] | Central workflow record. Missing consultationType = video |
| `appointmentmessages` | appointmentId, sender, text, attachment (Cloudinary authenticated), `voice` {noteId, durationSeconds, contentType} | Meeting chat archive |
| `voicenotes` | appointmentId + senderId (index), senderRole, contentType (webm/ogg/mp4 audio), durationSeconds 1–120, size, `data` (bytes, never selected by default) | Voice messages sent by choice in the meeting chat; played only through the authenticated API |
| `assistantconversations` | userId, title, mode (general/medical/wellness), messageCount, lastMessageAt (30-day expiry), sharing (Phase A6: items the patient chose — profile, appointments — and since; never the details) | Phase A1; signed-in patients only (guest chats stay in the browser) |
| `assistantmessages` | conversationId, userId, role, content (personal details already removed), mode, provider, model, emergency, status (complete/stopped), feedback (up/down), cards (Phase A2: public website cards with in-app links), sources (Phase A3: cited references, trusted links only), documents (Phase A5: id, kind, file name) (30-day expiry) | Phase A1 assistant chat history |
| `assistantdocuments` | userId, conversationId (null until first sent), kind (report/prescription/other), fileName, contentType, pages, method (text/vision), private, removedDetails, truncated, text (personal details removed; never the file) (30-day expiry) | Phase A5; patient's own uploads, deleted with the chat |
| `assistantusage` | key (patient id or hashed network address), day, count (unique per key and day; 2-day expiry) | Phase A1 daily message limits |
| `clinicalrecords` | appointmentId (unique), patientId, doctorId, diagnosis, notes, medications[], labTests[], followUp {inDays, note}, version | Written by the assigned doctor after the visit; each edit raises `version` |
| `clinicalrecordrevisions` | recordId + version (unique), appointmentId, doctorId, writtenAt, replacedAt, replacedBy, diagnosis, notes, medications[], labTests[], followUp | Phase 8C; the version an edit replaced; never edited or deleted |
| `recordshares` | appointmentId (unique), userId, doctorId, doctorName, patient {kind, dependentId, name}, recordIds[], expiresAt, revokedAt, history[], views {count, lastViewedAt} | Phase 8C; a patient's consent for one appointment's doctor to read chosen records by other doctors |
| `forumquestions` | userId, title, details, patient {gender, age, askingFor}, speciality, city, visibility (private/community), answerCount, lastAnsweredAt, removedAt, hiddenAt, hiddenReason | Health forum; patient-reported; the asker is never shown |
| `forumanswers` | questionId + doctorId (unique), doctorName, doctorSpeciality, doctorImage, body, hiddenAt, hiddenReason | Health forum; only registration-checked doctors; not editable, hidden not deleted |
| `assistantevalruns` | status (running/completed/stopped/failed/interrupted), questionSetVersion, category, total, done, autoPassed, failedAnswers, providers, startedBy, startedAt, heartbeatAt, finishedAt | Phase A7; one running run at a time (unique partial index) |
| `assistantevalresults` | runId, questionId (unique together), category, mode, question, expectedEmergency, emergency, answer, provider, model, error, durationMs, checks, autoPassed, review (verdict, note, reviewerId, reviewedAt) | Phase A7; made-up test questions only, no patient data |
| `doctorreviews` | appointmentId (unique), doctorId, patientId, rating 1–5, comment, status (published/hidden), moderationReason | One per completed visit; published without reviewer identity |
| `hubs`, `hubstaffs`, `hubreviews` | hub profile; staff → one hub, `staffRole` (coordinator / nurse / health-worker); one review per completed hub appointment | |
| `hubvisits` | appointmentId (unique), hubId, checkIn, identity.method, vitals[], history (patient-reported), readyForDoctor, discharge, version, historyVersion, appliedOps[] | Phase 5A; written only through `utils/hubVisitOps.js`; `appliedOps` never leaves the server |
| `hubresources` | hubId, name, category, quantity, status, note, lastCheckedAt, updatedBy, active | Phase 5B; hidden with `active: false`, never deleted |
| `hubdocuments` | hubId, appointmentId, kind, title, contentType, sizeBytes, storage (provider, publicId, resourceType, format), patientConsent, uploadedBy, removedAt/removedBy | Phase 5B; `storage` never leaves the server; files only via 15-minute signed links |
| `labstaffs` | providerId, name, email (unique), password (hash), labRole (manager / technician / pathologist), active | Phase 6A; header `ltoken`, session role `lab-staff` |
| `labtests` | providerId, name, nameKey, code, category, sampleType, priceRs, turnaroundHours, preparation, homeCollection, active | Phase 6A; unique name per lab; deactivated, never deleted |
| `laborders` | userId, patient, providerId, tests (snapshot), totals, referral, shareWithDoctor, collection, status, statusHistory, payment, reports (versions with storage, publishedAt/By), reportSeenAt, cancellation | Phase 6A; patients see only published versions; doctors only with `shareWithDoctor` and their own referral |
| `pharmacystaffs` | providerId, name, email (unique), password (hash), pharmacyRole (manager / pharmacist / assistant), active | Phase 6B; header `phtoken`, session role `pharmacy-staff` |
| `pharmacymedicines` | providerId, name, nameKey, genericName, strength, form, category, priceRs, prescriptionRequired (default true), stockQty, lowStockThreshold, active | Phase 6B; unique name + strength per pharmacy; deactivated, never deleted |
| `pharmacyorders` | userId, patient, providerId, items (snapshot), totals, prescription (snapshot of the patient's own clinical record), verification, fulfilment, status, statusHistory, payment, stockReleased, cancellation | Phase 6B; prescription-only items need a pharmacist's approval |
| `notifications` | recipientRole (user / doctor), recipientId, type, params (ids, names, time only), link, dedupeKey (unique when set), readAt, createdAt | Phase 7A; no clinical content; text chosen by type in the app |
| `payments` | userId, purpose (appointment / lab-order / pharmacy-order), targetId, payeeName, amountRs, currency, provider, isTest, status (pending / paid / failed / cancelled), providerReference, paidAt, refund (none / due / refunded), history | Phase 7B; amount always from the item; test payments never counted as money |
| `serviceproviders` | pharmacy/lab directory listing | Informational only |
| `sessions`, `auditlogs`, `admins` | see section 3 | Phase 2B |
| `accounts` | role, subjectId, email, status, lastLoginAt | Registry only, no passwords (section 3) |

**Doctor earnings.** `GET /api/doctor/earnings?from&to&timeZone` (own
appointments only) returns gross consultation fees: received (paid, by payment
date, by month and payment method), outstanding (completed but unpaid), and a
count of demo payments, which are never added to received. There is no
commission, payout or refund ledger yet (Phase 7). The dashboard's earnings
figure uses the same rule.

**Who sees patient health details.** A doctor reads them only through
`GET /api/doctor/patient-summary/:appointmentId`, for a live appointment that
belongs to them (not cancelled or declined); for hub-booked patients, who have
no online account, it shows the booking details (the hub intake has its own
endpoint, see section 5). The
response also includes that
doctor's **own** earlier records for the same person. Records written by other
doctors are never included: sharing them needs patient consent, which is not
built yet. Every read is audited (`patient-summary.read`).

IDs between collections are stored as strings (legacy) except hub/review
models, which use ObjectId refs. Indexes are created by versioned migrations
(`backend/migrations`, `migrate-mongo`); Mongoose `autoIndex` is disabled when
`NODE_ENV=production`.

## 5. Appointment lifecycle

```
book (pending) ─► doctor approves ─► patient pays / defers / hub or clinic records cash
      │                 │                         │
      └► cancel/decline (releases reserved minutes; patient cutoff for approved visits)
                                                   ▼
   video/audio: join window start −10 min … start +30 min (meetingAccess.js)
   clinic: patient attends in person (no meeting room)
                                                   ▼
   meeting ended / visit time passed ─► doctor completes ─► clinical record
                                    ├─► doctor records patient no-show (patient never joined)
                                    └─► patient reports doctor no-show (doctor never joined)

instant visit: doctor turns instant visits on ─► patient books "now" (approved
at once, starts next minute) ─► pays ─► joins
```

**Online visits (Phase 4B).** One meeting screen, `shared/meeting/MeetingRoom.jsx`,
serves both apps: waiting room (preview, mic level, device choice), separate
room and call status, ICE restart and socket rejoin on network problems, and
media-state indicators. `socket/meetingSocket.js` relays signalling, records
the first join of each side (`attendance`), tells "left" from "disconnected",
and treats a new tab of the same person as a replacement. The doctor makes
the WebRTC offers; the patient asks for an ICE restart with
`meeting:restart-ice`. `GET /api/doctor/waiting-room` lists visits where the
patient is in the room. Instant visits (`controllers/telemedicineController.js`)
reuse the booking engine with `instant: true`.

Booking (`utils/createAppointment.js`) validates the wall-clock time in the
patient's IANA time zone, rejects overlaps, then reserves 30 epoch-minutes on
the doctor document with a single conditional update, so concurrent bookings
cannot both succeed. The overlap check (`utils/appointmentConflicts.js`) uses
absolute time, so patients in different time zones do not block each other.

**Working hours (Phase 4A).** `utils/doctorSchedule.js` holds the rules. A
doctor's `weeklySchedule` and `daysOff` are read in the doctor's own
`timeZone`. Booking and rescheduling refuse a start that does not fit a
working period (a 30-minute visit must end inside it) or falls on a day off.
Doctors who have not set hours keep free-time booking. `GET
/api/doctor/availability/:docId` lists free starts for the booking page; it
is a convenience, and the booking itself re-checks everything. Each
appointment has a `consultationType`; clinic visits never get a meeting room.

**Status and policies (Phase 4A).** `utils/appointmentStatus.js` derives the
status shown in the apps (`status` in both appointment lists). It also holds
the patient cancellation cutoff (`PATIENT_CANCEL_CUTOFF_HOURS`, default 2,
approved visits only) and the earliest time a doctor may record a no-show
(clinic: start + 15 min; online: after the 30-minute window).

Rescheduling (`utils/rescheduleAppointment.js`, patients only, online visits,
at most 3 times) reserves the new minutes first, then moves the appointment
with a guard on its current time, then releases the old minutes it no longer
uses; a lost race releases the new reservation again. A new time goes back to
`pending` and needs the doctor's approval; payment status is kept. Hub
appointments are rescheduled by their hub through the same function
(`POST /api/hub-staff/appointments/reschedule`, refused once the patient is
checked in; history `by: "hub"`).

**Hub visits (Phase 5A).** On the visit day hub staff check the patient in
(recording only how identity was checked), nurses or health workers record
vitals and the patient-reported history, staff tell the doctor the patient is
ready, and finally discharge the patient. Every change is one operation sent
to `POST /api/hub-staff/visit-ops` with a client operation id; the server
applies it with one guarded update that also stores the id, so replays are
harmless, and history edits must name the history version they replace. The
hub desk queues these operations in encrypted IndexedDB when the connection
drops and sends them later in order (`admin/src/hub/`); `admin/public/hub-sw.js`
lets the desk open offline. The doctor sees the result read-only through
`GET /api/doctor/hub-intake/:appointmentId` and a "Ready at the hub" badge.

**Hub operations (Phase 5B, `controllers/hubOperationsController.js`).**
Equipment lists per hub (`hubresources`: admins edit, hub staff report
status). Patient documents (`hubdocuments`): uploaded by hub staff with the
patient's consent, type checked by magic bytes, kept in memory, stored as
non-public Cloudinary `authenticated` assets through `utils/documentStorage.js`
and opened only through 15-minute signed links issued to the hub's staff or
the appointment's doctor; removal hides, never deletes. Without the
`CLOUDINARY_*` variables, uploads answer 503. Usage summaries
(`utils/hubAnalytics.js`) give counts, per-day and per-doctor totals and
median waits, with no patient details. None of this is in the offline queue.

**Laboratory (Phase 6A, `controllers/labController.js`,
`patientLabController.js`, `labAdminController.js`, `utils/labOrders.js`).**
Labs are `serviceproviders` of type `lab` with `labSettings`. Admins create
lab staff; managers keep the test catalog and prices. Patients book tests
(`/api/labs/my/orders`), optionally linked to a doctor's referral in their own
clinical record. Status moves booked → sample-collected → processing →
report-ready (or cancelled) through guarded updates. Reports are versioned
private uploads (same storage as hub documents); only a pathologist publishes,
and patients and the referring doctor open them through 15-minute signed
links — the doctor only while the patient keeps sharing on. Payment is cash
recorded by the lab.

**Pharmacy (Phase 6B, `controllers/pharmacyController.js`,
`patientPharmacyController.js`, `pharmacyAdminController.js`,
`utils/pharmacyOrders.js`).** Pharmacies are `serviceproviders` of type
`pharmacy` with `pharmacySettings`. Admins create pharmacy staff; managers keep
medicines, prices and stock. Patients search and order (`/api/pharmacies/my/orders`);
prescription-only medicines need a prescription from the patient's own
clinical record and a pharmacist's approval before preparation. Stock is
reserved at order time with guarded `$inc` and returned once on cancel or
rejection. Status moves through guarded updates kept in `statusHistory`, which
the patient sees as tracking. Payment is cash recorded by the pharmacy.

**Notifications (Phase 7A, `utils/notifications.js`,
`utils/appointmentReminders.js`, `controllers/notificationController.js`).**
Controllers call `notify...` helpers after a successful change; the write
never delays or fails the request, and a dedupe key stops repeats. Patients
and doctors read their own inbox at `/api/notifications/my` and `/doctor`
through a shared bell in each app. A 5-minute in-process job reminds patients
of approved visits in the next 24 hours. SMS and email have a registration
interface but no provider, so nothing leaves the platform.

**Payments (Phase 7B, `utils/payments/providers.js`,
`utils/payments/paymentService.js`, `controllers/paymentController.js`).**
Patients start a checkout for their own visit, lab booking or medicine order;
the server sets the amount and records a `payments` row. The provider's
confirmation (a verified callback at `/api/payments/webhook/:provider`, or the
local test screen) marks the payment and then the item paid through guarded
updates; anything paid that can no longer take the payment becomes "refund
due". No real gateway is integrated: the only provider is the test provider,
on only with `PAYMENT_MODE=demo` outside production. Admins list payments and
record refunds made outside the platform.

**Security hardening (Phase 8A).** Passwords: `utils/passwords.js` (policy,
hashing, `changeOwnPassword`, the `mustChangePassword` gate used by the five
staff auth middlewares) and `POST /api/<role>/change-password` for every
role; a change ends the account's other sessions. Tokens are verified only by
`verifyAccessToken` (HS256). `withMessageCode` turns unlisted failure text
into the generic error. `/api` responses carry `Cache-Control: no-store`.
`config/startupChecks.js` stops an unsafely configured production server.
The meeting socket limits message size (100 KB) and rate (300 events / 10 s).

**Platform analytics (Phase 7C, `utils/platformAnalytics.js`,
`controllers/platformAnalyticsController.js`).** `GET /api/admin/analytics`
(`analytics:read`, viewers included) computes totals for a date range of up
to a year on request: visits by state, source and type, rates, new patients,
per-day rows, busiest doctors, specialities, lab and medicine orders by
status, and money (visit fees by the doctor-earnings rule, lab and pharmacy
cash vs online, test payments counted but never added, refunds due). Loads
select only needed fields, are capped at 20,000 rows each and report
`truncated`. No patient identities or clinical content are returned. The
admin page is `/analytics`.

**Record history and consent-based sharing (Phase 8C,
`utils/recordSharing.js`, `controllers/recordSharingController.js`).** A
doctor sees records they wrote through an appointment of their own; records
by other doctors only through a patient consent: the patient picks records
for the same person and 7, 30 or 90 days, for one appointment's doctor, and
can stop it at any time. The doctor's view is read-only, shows the author and
whether the record was edited, and every opening is counted for the patient
and audited. Editing a record first stores the replaced version in
`clinicalrecordrevisions`; a version guard turns simultaneous edits into a
409 instead of a lost change.

**Health forum.** Signed-in patients ask questions at `/api/forum`
(`controllers/healthForumController.js`, rules in `utils/healthForum.js`);
doctors read and answer at `/api/doctor/forum/*`; admins moderate at
`/api/admin/forum` (`forum:read`, `forum:moderate`). No view ever includes the
asker's account id. A question is "private" (doctors and the asker) unless the
asker chooses "community" (also other signed-in patients); nothing is public
on the open web. Only approved doctors with `credentialStatus: "verified"`
answer, once per question (unique index), and answers are not editable.
Askers remove and moderators hide; nothing is deleted.

**Voice messages in the meeting chat.** A participant may record a clip of
up to 2 minutes (browser `MediaRecorder`, `shared/meeting/VoiceNote.jsx`),
listen to it, and send or delete it. `POST /api/meeting/:id/voice-notes`
(`authMeetingParticipant`, multipart field `audio` ≤ 3 MB held in memory)
uses the same rule as text chat (`getMeetingAccess` with the join window),
checks the real type by its first bytes and the stated length, allows 60
clips per sender per visit, stores the bytes in `voicenotes` and adds a chat
message that points to it, broadcast as `meeting:message`. `GET
/api/meeting/:id/voice-notes/:noteId` replays a clip to that appointment's
patient or doctor (visit-history rule; a temporary hub-room token only while
the meeting is open) with `Cache-Control: private, no-store`. There is no
public URL and no transcription; the call itself is still never recorded.

**AI assistant (Phase A1).** `/api/assistant`: `GET /status` (public),
`POST /chat` (guest or patient through `optionalUser`, 12 a minute, zod
`assistantChatBody`), and for patients `GET /conversations`,
`GET /conversations/:id`, `POST /conversations/delete`,
`POST /conversations/delete-all`, `POST /messages/feedback`. A chat request
removes CNIC / phone / email / long numbers (`utils/assistantSafety.js`),
checks emergency words, takes one message from the daily limit with a
guarded upsert, builds the system prompt (`utils/assistantPrompts.js`) and
streams the reply as server-sent events (`meta`, `emergency`, `delta`,
`done`, `error`) from the first working provider in
`utils/assistantProviders.js` (Gemini, Groq, Ollama; keys only from
`backend/.env`). The emergency event is sent even when no provider is set
or the limit is used. A closed browser tab aborts the provider request;
a reply that produced no text gives the message back to the limit.
Phase A2 adds website lookups (`utils/assistantSiteTools.js`): before the
model call, public catalog data matching the question (specialities,
doctors, hubs, lab tests, medicines in stock) and a page guide go into the
system prompt; after it, `cardsAfterReply` turns recommended specialities
into doctor cards, `safeCards` keeps known fields and in-app paths only, and
a `cards` event is sent before `done` and saved on the reply. Lookups are
skipped in an emergency and never fail the chat.
Phase A3 adds trusted sources (`utils/assistantKnowledge.js`), Medical mode
only: a few search words go to MedlinePlus health topics and named
medicines to openFDA drug labels (dose sentences and dosage sections
removed; 5 s timeout; 24 h memory cache). Up to three excerpts, labelled
S1–S3, go into the system prompt with instructions to cite them; a
`sources` event (title, publisher, MedlinePlus/DailyMed link only, cleaned
by `safeSources`) is sent before the reply and saved on it.
`ASSISTANT_KNOWLEDGE_SOURCES=none` switches lookups off.
Phase A4 adds `POST /transcribe` (optional sign-in; `uploadVoiceNote` in
memory, real type by first bytes, `assistantVoiceBody`, daily voice limit)
which sends the clip to Groq Whisper through `utils/assistantVoice.js` and
returns only the text, and `?q=` on `GET /conversations` (own chats, title
or message text, escaped). Reading aloud, saving as PDF (print dialog) and
the assistant-only dark theme run in the browser.
Phase A5 adds `POST /documents` (patient session, `uploadDocument` in
memory, PDF/JPG/PNG by first bytes, `assistantDocumentBody` with
`consent: "true"`, daily document limit) and `POST /documents/delete`.
`utils/assistantDocuments.js` reads PDF text locally (`unpdf`), sends photos
and scans to Gemini vision, removes labelled personal details and stores
only the text. `POST /chat` takes `documentIds` (own documents, up to 3 per
chat); their text goes into the system prompt as data, with doses and
timings hidden for prescriptions, and a document uploaded in private mode
keeps the whole chat on Ollama.
Phase A6 adds `share` on `POST /chat` (`{ items, consent: true }`; an empty
list stops) and `POST /conversations/sharing/stop`. `utils/assistantPersonal.js`
reads the chosen items fresh for each message (patient-reported profile
fields; up to 3 upcoming visits by speciality, date and type) and adds them
to the system prompt; `meta` reports `sharing`. Wellness is a third mode
with its own prompt rules.
Phase A7 adds the admin side under `/api/admin/assistant/*`:
`GET overview?days=7|30` (totals only, `assistant:read`), `GET questions`
(the test set in `backend/evaluation/assistantTestQuestions.js`),
`GET evaluations` and `GET evaluations/:runId` (`assistant:read`),
`POST evaluations` (`{ category? }`, 201, 409 while another run is going)
and `POST evaluations/stop` (`assistant:evaluate`), and
`POST evaluations/review` (`{ resultId, verdict: pass|fail, note }`,
`assistant:review`). `utils/assistantEvaluation.js` sends each question
through the same redaction, emergency check and system prompt as a chat,
stores the answer with pattern checks (hints only), and works in the
background after the 201; `utils/assistantAdminStats.js` builds the totals.

**Automated testing (Phase 8B).** Two layers. Unit tests (`backend/tests/`,
`npm test`) stub Mongoose models and call handlers directly. Integration
tests (`backend/integration/*.integration.js`, `npm run test:integration`)
start the real `createApp()` on a random local port against a throw-away
MongoDB database and call it over HTTP like the web apps do (sign-up,
booking, approval, notifications, test payment, sessions, admin bootstrap,
permissions, audit) and run every migration up, down and up again. They need
`TEST_MONGODB_URI` naming a database that contains `_test` (each file uses
its own `<name>_<suffix>` database and drops it); without it they are
skipped. `.github/workflows/ci.yml` runs unit tests with coverage,
integration tests against a `mongo:7` service, `npm audit --omit=dev`, and
the web apps' lint and build. It uses no secrets.

## 6. Frontends

- **frontend/** — patient site. State in `context/AppContext.jsx`; token in
  `localStorage` **(planned: httpOnly cookie)**.
- **admin/** — one app; `App.jsx` chooses admin/doctor or hub-staff routes by
  which token exists.
- Both: Vite 8, React 18, React Router 7, Tailwind 3 design tokens
  (`primary #087E8B`, `ink`, `canvas`); English/Urdu (RTL for Urdu); an axios
  interceptor (`utils/apiErrors.js`) that copies the server `message` and
  `messageCode` onto errors and signs out on session-ending codes.
- **shared/** — imported by both apps as `@shared/...` (Vite alias; React,
  axios and socket.io-client are resolved from the importing app). Holds the
  language provider/switcher (`createI18n`), the Urdu for server messages and
  the meeting screen (`meeting/`, with its own Urdu table). Each app's
  `i18n.jsx` keeps its own UI text table and calls `createI18n`.
- Deployment note: each app builds from its own folder but now reads
  `../shared`. A host that builds only the app folder (for example a Vercel
  project whose root directory is `frontend/` without "include files outside
  the root directory") must be configured to include `shared/`. Not yet
  tested on a real deployment.

## 7. Target architecture (planned)

- Domain modules in the backend (`modules/<domain>/{routes,controller,service}`)
  introduced incrementally.
- Role-specific portals (doctor, nurse/hub, lab, pharmacy, admin); more of
  the duplicated web code (API client, UI kit; the meeting screen is done) moved into
  `shared/`.
- Redis + BullMQ: notifications, reminders, Socket.IO adapter, shared rate limits.
- Payment provider abstraction (cash, Easypaisa sandbox, JazzCash sandbox) with
  a ledger, webhooks, refunds and receipts.
- Offline-aware hub PWA with idempotent, versioned synchronisation (5A built
  the visit queue and offline shell; installable PWA manifest and offline
  booking are not planned yet: booking needs the server to prevent clashes).
- Redis for running several API instances (Phase 9 runs one).

## 8. Deployment (Phase 9)

One server with Docker Compose (`deploy/docker-compose.yml`; how-to in
`docs/deployment.md`):

```
Internet ──443──> caddy (HTTPS, headers, logs)
                   ├── APP_DOMAIN   -> frontend:8080 (nginx, built patient app)
                   ├── ADMIN_DOMAIN -> admin:8080    (nginx, built staff portal)
                   └── API_DOMAIN   -> backend:4000  (API + Socket.IO)
backend ──> mongo:27017 (replica set rs0, auth + key file, app user)
coturn (optional, host network, 3478 + 49160-49200/udp)
```

- Images: `backend/Dockerfile` (node 22, production packages, `node` user,
  health check on `/health/ready`, `APP_VERSION` from the release tag) and
  `deploy/web.Dockerfile` (Vite build with `VITE_*` build arguments, then
  unprivileged nginx with SPA fallback; hashed assets cached, `index.html`
  and `hub-sw.js` never cached). No `.env` or snapshot enters an image
  (`.dockerignore`).
- Settings: `deploy/.env` (domains, tag, database passwords, TURN) and
  `deploy/backend.env` (API secrets); compose sets `NODE_ENV`,
  `MONGODB_URI`, `CLIENT_ORIGINS` and `TRUST_PROXY_HOPS=1`.
- `server.js` shuts down gracefully on SIGTERM/SIGINT
  (`utils/shutdown.js`): stop accepting, finish requests, close sockets and
  the database, exit; forced exit after `SHUTDOWN_TIMEOUT_MS`.
- CI builds the three images and checks the compose file; tags `v*.*.*`
  publish images to GHCR (`.github/workflows/release.yml`). Rollback is
  running the previous `IMAGE_TAG`.
