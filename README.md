# Smart Rural Telehealth Hub System

> Final year project. Patients book doctors online or at a nurse-assisted **care hub**, consult over browser video, and receive clinical records, lab referrals and pharmacy orders. Educational project: not a certified clinical system.

## Overview
The Smart Rural Telehealth Hub System is a digital healthcare platform designed to improve healthcare access in rural areas. The system connects rural patients with doctors through telemedicine and digital health services.

## Problem
Many rural communities lack access to qualified healthcare professionals and medical facilities.

## Solution
The system provides:
- Remote doctor consultation (browser video calls, meeting chat, voice messages)
- Patient health record management (visit records, record history and sharing with consent)
- Nurse-assisted rural care hubs (walk-in bookings, vitals, documents, patient room)
- Laboratory and pharmacy portals (lab orders and reports, medicine orders)
- Smart Doctor Matching, health forum and an AI health assistant (general guidance, never a diagnosis)
- English and Urdu interface

## Technologies
- **Backend:** Node.js, Express, MongoDB (Mongoose), Socket.IO
- **Web apps:** React, Vite, Tailwind CSS (patient website + staff portal)
- **Video calls:** WebRTC (peer-to-peer, not recorded)
- **File storage:** Cloudinary (private, short-lived signed links)
- **AI assistant:** Groq / Gemini (optional, keys in `backend/.env`)

## Team
- Taqweem ul Haq
- Zainab Tabbasum
- Um e Sumiya
- Rizwan

## University
- BBSUL
- Department Of IT

## Quick start for group members

### 1. Install the tools

- [Node.js](https://nodejs.org/) 20 or newer (tested with Node 24)
- [MongoDB Community Server](https://www.mongodb.com/try/download/community), running locally on port 27017 (MongoDB Compass is handy for viewing the data)
- Git

### 2. Get the code and install packages

Run these in PowerShell, Command Prompt or any terminal, from the folder where you keep projects:

```bash
git clone https://github.com/Taqweem32/smart-rural-telehealth-hub.git
cd smart-rural-telehealth-hub
npm run setup
```

`npm run setup` installs the packages for the backend, the patient website and the staff portal in one go (takes a few minutes the first time). You need access to this private repository: ask Taqweem to add your GitHub account as a collaborator first.

The `.env` files for `backend/`, `frontend/` and `admin/` are already in this **private** repository, so you don't need to create them. They point at a local MongoDB (`mongodb://127.0.0.1:27017/hms`) and use `PAYMENT_MODE=demo` (no real money moves). **Never make this repository public while the `.env` files are in it:** they contain API keys.

### 3. Create the database tables and sample data (first time only)

Make sure MongoDB is running, then:

```bash
npm run db:setup
```

This creates the indexes and the sample doctors, test patient, hub, lab and pharmacy staff listed below. It only runs against a local database and is safe to run again.

### 4. Run the project

```bash
npm run dev
```

This starts all three apps in one terminal (stop them with `Ctrl + C`):

| App | Opens at |
|---|---|
| Backend API | http://localhost:4000 |
| Patient website | http://localhost:5173 |
| Staff portal (admin, doctor, hub, lab, pharmacy) | http://localhost:5174 |

(You can still run one app at a time: `npm run server` in `backend/`, `npm run dev` in `frontend/` or `admin/`.)

### 5. Login details (local development only)

**First admin login** (staff portal, http://localhost:5174, *Admin* tab):

| Email | Password |
|---|---|
| `admin@example.com` | `admin123` |

The first time you sign in with these, the app creates the super admin account and **asks you to choose a new password (at least 12 characters)**. After that, `admin123` no longer works on your machine: use your new password. Each group member has their own local database, so each of you does this once.

**Doctors** (staff portal, *Doctor* tab), created by `npm run seed:dev`. All 15 sample doctors use the same password:

| Email | Password |
|---|---|
| `richard.james@dev.local` (first doctor) | `DevDoctor#2026` |
| `emily.larson@dev.local` | `DevDoctor#2026` |
| `<first>.<last>@dev.local` for any other sample doctor | `DevDoctor#2026` |

**Other test accounts** created by `npm run seed:dev`:

| Role | Where to sign in | Email | Password |
|---|---|---|---|
| Patient | Patient website | `patient@dev.local` | `DevPatient#2026` |
| Hub coordinator | Staff portal, *Hub staff login* | `hub.coordinator@dev.local` | `DevHubStaff#2026` |
| Hub nurse | Staff portal, *Hub staff login* | `hub.nurse@dev.local` | `DevHubStaff#2026` |
| Lab manager | Staff portal, *Laboratory staff login* | `lab.manager@dev.local` | `DevLabStaff#2026` |
| Lab technician | Staff portal, *Laboratory staff login* | `lab.technician@dev.local` | `DevLabStaff#2026` |
| Lab pathologist | Staff portal, *Laboratory staff login* | `lab.pathologist@dev.local` | `DevLabStaff#2026` |
| Pharmacy manager | Staff portal, *Pharmacy staff login* | `pharmacy.manager@dev.local` | `DevPharmacy#2026` |
| Pharmacist | Staff portal, *Pharmacy staff login* | `pharmacy.pharmacist@dev.local` | `DevPharmacy#2026` |
| Pharmacy assistant | Staff portal, *Pharmacy staff login* | `pharmacy.assistant@dev.local` | `DevPharmacy#2026` |

You can also register a new patient on the website, or a new doctor through *Register here* on the doctor login (an admin must approve it).

These passwords are for local testing only. Never use them on a server that real people use.

### 6. Useful commands

| Task | Command (in `backend/`) |
|---|---|
| Run the backend tests | `npm test` |
| Migration status | `npm run migrate:status` |
| Lint / build a web app | `npm run lint` / `npm run build` (in `frontend/` or `admin/`) |

More detail: [`CLAUDE.md`](CLAUDE.md) (project rules), [`docs/architecture.md`](docs/architecture.md), [`docs/roadmap.md`](docs/roadmap.md), [`docs/deployment.md`](docs/deployment.md).

### Troubleshooting

- **`MongooseServerSelectionError` / backend can't connect:** MongoDB is not running. Start the *MongoDB* Windows service (or run `mongod`).
- **`seed:dev` refuses to run:** it only runs when `MONGODB_URI` points at this computer.
- **`Port 5173 (or 5174) is already in use`:** another copy of the app is still running. Close that terminal (or stop it with `Ctrl + C`) and run `npm run dev` again. The ports are fixed on purpose: the backend only accepts sign-ins from these two addresses.
- **`git clone` says "Repository not found":** your GitHub account hasn't been added to this private repository yet, or Git is signed in with a different account.
- **Camera/microphone not allowed in a video visit:** use `localhost` (not your IP address) or HTTPS.
- **AI assistant or file uploads don't work:** they need the Gemini/Groq and Cloudinary keys in `backend/.env`; if a key has expired, ask the project owner for a new one.

---

# Hospital Management System (original prototype notes)

## This is a Fullstack Hospital Management System project built using the MERN stack, with three distinct user roles: User, Doctor, and Admin.

1. **User Features**:
   Users can register or log in to explore the list of available doctors by their specializations or use Smart Doctor Matching to receive recommendations based on their care area, urgency, language and doctor preferences, nearby location, and available appointment slots. They can book appointments, choose to pay after doctor approval, view all upcoming and past appointments, and update their personal information in the "My Profile" section.

2. **Doctor Features**:
   Doctors can log in to view and manage their appointments and update their profiles. Through their personalized dashboard, they can track total earnings, the number of appointments, and patient interactions. Doctors have the option to complete or cancel appointments directly from their dashboard, enabling efficient appointment management.

3. **Admin Features**:
   The admin can log in to oversee all aspects of the system. They have access to an Admin Dashboard that displays the total number of doctors, patients, and booked appointments. The admin can review doctor self-registration applications, approve or reject them, edit doctor profiles, and delete doctors when they have no active appointments.

_This project demonstrates a comprehensive hospital management solution, supporting an intuitive user experience, robust role-specific features, and secure online payments, providing seamless interaction for patients, doctors, and administrators._

## Smart Doctor Matching

Patients can open **Find a Doctor** or select **Find my doctor** on the home page, then answer a short questionnaire. The care-area choices map to the specialties currently supported by the app; this is navigation guidance, not a diagnosis. Emergency-level urgency directs patients to local emergency services instead of routine booking.

Doctor language, gender, and office coordinates can be entered when an admin adds a doctor or updated from the doctor profile. Coordinates are optional; doctors without coordinates can still be recommended, but cannot be distance-ranked. Patients can allow browser location for distance ranking or continue without it. The app uses patient coordinates only in the browser and does not save them.

On a doctor’s booking page, patients can choose any minute of the day during the next 20 days. Each appointment reserves 30 minutes, and the API rejects overlapping bookings, including simultaneous booking attempts. Cancelled appointments release their reserved time.

All displayed doctor fees and appointment amounts use PKR. Existing database amounts are not automatically converted; review existing doctor fees and update them to the intended PKR amounts before taking any real payment.

## Appointment approval and video visits

1. A patient books a future appointment. It starts as **Pending doctor approval**; payment is not yet available.
2. The assigned doctor approves or declines it from the doctor portal. Declining cancels the unpaid appointment and releases the time.
3. After approval, the patient can pay now or defer payment. Payment is required before joining the meeting. With `PAYMENT_MODE=demo`, the Easypaisa-labeled checkout is a simulation: it records a demo payment and charges no money.
4. The **Join video visit** option becomes available 10 minutes before the scheduled start and closes 30 minutes after it starts. Both patient and doctor join from their respective appointment lists. The call uses WebRTC media in the browsers with Socket.IO signaling; audio/video are peer-to-peer and are not recorded by this app.
5. The meeting room provides real-time text chat and allows the doctor or patient to share JPG, PNG, WebP, and PDF files up to 5 MB. Files are stored as authenticated Cloudinary assets and are exposed to appointment participants through short-lived signed download links. Chat messages are stored in MongoDB.

After an appointment is completed or cancelled, its patient and assigned doctor can open the read-only **Visit conversation** from their appointment lists. The conversation remains attached to that appointment; it is not merged with other visits. Attachment links are freshly signed when history is loaded. Hub guest bookings remain separate from online patient accounts, and temporary hub access does not grant lasting history access; do not link records by matching phone numbers. This conversation archive is not a formal prescription, lab order, or complete clinical record.

Either participant can end the active meeting for both sides. This is final: the end timestamp is saved on the appointment and neither participant can rejoin. Ending the meeting does not itself mark the appointment complete; the doctor can still complete the appointment through the appointment workflow.

For local call-flow testing, set `PAYMENT_MODE=demo` in `backend/.env`. This mode must not be used to represent real payments. A live Easypaisa merchant integration is not included: obtain merchant access and implement/verify Easypaisa's current checkout, callback, and signature-validation requirements before accepting real payments. Never collect a user's Easypaisa PIN or OTP in this application.

The API must run on a persistent Node.js host that supports WebSocket upgrades; a serverless-only API deployment will not support the Socket.IO signaling needed for calls and live chat. Set `CLIENT_ORIGINS` to a comma-separated list of allowed web-app origins. For calls between users on restrictive networks, configure a TURN service in `backend/.env` (`TURN_URLS` with `TURN_SHARED_SECRET`, or a hosted provider's credentials); never put TURN credentials in a `VITE_*` variable. A Docker Compose setup for one server (HTTPS, MongoDB replica set, optional TURN relay, backups, tagged releases) is described in `docs/deployment.md`. Public deployments must use HTTPS so browsers allow camera/microphone access. Localhost is permitted for development.

## Rural care hubs

The admin portal has a **Care hubs** page to create and maintain hub profiles with public contact details, opening hours, services, languages, accessibility notes, and exact map coordinates. Hubs can be deactivated without deleting their history. Admins create individual hub staff accounts and assign each account to one hub; staff access is limited to that hub.

Patients can open **Care hubs** in the patient app, search by hub name/city/district, or optionally share browser location to sort nearby active hubs by distance. Location is only used for the search request and is not stored. Patients can call a hub or open its map directions. Online appointment booking remains unchanged and does not require a hub.

Hub staff can sign in through the admin/doctor portal's **Hub staff login** link. The desk supports phone and walk-in bookings for patients who do not have an online account, while requiring the patient's name and phone number and a specific approved, available doctor and exact time. New hub appointments still need doctor approval. After approval, hub staff may record a cash payment only after receiving it at the hub; this records an in-person cash payment and does not process an online transaction. The hub's consultation screen uses a short-lived, appointment-scoped patient access token to join the existing video meeting without giving staff the patient's account credentials. Patient-room access is restricted to that appointment's normal 10-minute-before/30-minute-after window and still requires doctor approval and a recorded payment.

After the doctor marks a hub appointment complete, staff may record the patient's review only with the patient's permission. Each completed hub appointment can contribute one review, which is shown as a verified visit rating in the public hub directory.

Set `VITE_PATIENT_APP_URL` in the admin/doctor portal deployment to the patient app's base URL (for example, `http://localhost:5173` in local Vite development) so the hub desk can open the patient consultation screen in a separate tab. Use HTTPS for deployed apps. Browser video calls still require a working internet connection at the hub and may require a TURN service on restrictive networks; hub bookings are not an offline telemedicine call.

## Prescriptions, lab referrals, and provider directory

After an approved, paid appointment's meeting has ended or the doctor has marked it complete, the assigned doctor can save an appointment-scoped clinical record with an assessment, care notes, structured medicine instructions, and requested lab tests. Only that appointment's patient and assigned doctor can access the record. Patients can print or save it as a PDF, then choose a pharmacy or lab from the public directory and contact the provider themselves. Location sharing is optional; the app does not send health records to providers, place medicine orders, book lab tests, process provider payments, or guarantee that a listed provider is licensed or available.

Admins maintain provider listings and should verify their contact details, service information, and coordinates before activating them. Listings can be paused without deleting them. Provider web links are informational and open at the patient's request. Pharmacy fulfillment and laboratory orders/results require a future provider portal and explicit patient-authorized exchange workflow. The separate clinical record model follows the distinction between medication requests and diagnostic service requests in [FHIR R4 MedicationRequest](https://hl7.org/fhir/R4/medicationrequest.html) and [FHIR R4 ServiceRequest](https://hl7.org/fhir/R4/servicerequest.html); this app is not currently FHIR-integrated.

This is an educational telehealth demo, not a compliant clinical system. Do not use real patient records or rely on it for emergency care without a proper security, privacy, clinical, and regulatory review. Online refunds are not automated: paid appointments cannot be cancelled from the app and require separate clinic refund handling.

## English and Urdu interface

The patient site and doctor/admin portal each provide an **اردو / English** language switch. The selected language is saved in that browser for the respective app. Choosing Urdu updates the interface language and switches the page to right-to-left layout. Patient/doctor-entered content, names, addresses, and other profile data are shown as entered and are not automatically translated.

## Doctor registration and approval

Doctors can select **Doctor Login** on the staff portal and use **Register here** to submit their professional details and profile image. New applications remain pending and unavailable until an admin approves them from **Doctor applications & profiles**. Pending and rejected doctors cannot sign in or join appointment meetings, and their profiles are excluded from patient doctor lists. Existing doctor records without an approval status remain treated as approved for backward compatibility. Admins can update doctor details and optionally replace the profile image. Deletion is blocked while any non-cancelled, incomplete appointment exists so active bookings and meetings are not orphaned.

**Live Preview** : https://hms-frontend-kappa.vercel.app/
<br/>
<br/>
**Admin/Doctor Portal** : https://hms-admin-nine.vercel.app/

## Here are some references images

## User Sction

### User Registration & Login

<img src="frontend/src/readme_images/userSignup.png" alt="User Registration" style="padding:0 10px;"/>

<img src="frontend/src/readme_images/userLogin.png" alt="User Login" style="padding:0 10px;"/>

### Home Screen

<img src="frontend/src/readme_images/home1.png" alt="Home" style="padding:0 10px;"/>

<img src="frontend/src/readme_images/home-findbySpeciality.png" alt="Home" style="padding:0 10px;"/>

<img src="frontend/src/readme_images/footer.png" alt="Footer" style="padding:0 10px;"/>

### All Doctors Page

<img src="frontend/src/readme_images/allDoctors.png" alt="All Doctors" style="padding:0 10px;"/>

### About Us

<img src="frontend/src/readme_images/about.png" alt="About Us" style="padding:0 10px;"/>

### Contact Information

<img src="frontend/src/readme_images/contactUs.png" alt="Contact Information" style="padding:0 10px;"/>

## Admin Section

### Admin Login

<img src="frontend/src/readme_images/adminLogin.png" alt="Admin Login" style="padding:0 10px;"/>

### Admin Dashboard

<img src="frontend/src/readme_images/adminDashboard.png" alt="Admin Dashboard" style="padding:0 10px;"/>

### All Appointments

<img src="frontend/src/readme_images/adminAppointments.png" alt="All Appointments" style="padding:0 10px;"/>

### Add Doctor Form

<img src="frontend/src/readme_images/adminAddDoctor.png" alt="Add Doctor" style="padding:0 10px;"/>

### All Doctor

<img src="frontend/src/readme_images/adminAllDoctor.png" alt="All Doctors" style="padding:0 10px;"/>

## Doctor Section

### Doctor Login

<img src="frontend/src/readme_images/doctorLogin.png" alt="Doctor Login" style="padding:0 10px;"/>

### Doctor Dashboard

<img src="frontend/src/readme_images/doctorDashboard.png" alt="Doctor Dashboard" style="padding:0 10px;"/>

### Doctor Appointments

<img src="frontend/src/readme_images/doctorAppointmnets.png" alt="Doctor Appointments" style="padding:0 10px;"/>

### Doctor Profile

<img src="frontend/src/readme_images/doctorProfile.png" alt="Doctor Profile" style="padding:0 10px;"/>

### Thank You for Visiting 🎊 🎉 🙏
