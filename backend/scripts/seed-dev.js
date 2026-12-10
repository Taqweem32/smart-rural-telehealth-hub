// Local development seed: sample doctors and one test patient.
//
//   npm run seed:dev        (from backend/, with MongoDB running locally)
//
// Refuses to run unless MONGODB_URI points at this machine and NODE_ENV is
// not "production". Safe to run again: records are matched by email and
// only created when missing; nothing else in the database is changed.
//
// The doctors are the prototype's sample list (frontend/src/assets/assets.js),
// marked in their profile text as sample data. They are approved so they
// appear on the site, but their credentials are NOT marked as checked.
// Photos are served by the patient app's dev server (SEED_IMAGE_BASE).
//
// No administrator is created: the first admin still comes from
// ADMIN_EMAIL / ADMIN_PASSWORD on first sign-in.
//
// Local test sign-ins created here (local database only, never production):
//   patient  patient@dev.local          / DevPatient#2026
//   doctors  <first>.<last>@dev.local   / DevDoctor#2026   (e.g. richard.james@dev.local)
//   hub      hub.coordinator@dev.local  / DevHubStaff#2026 (coordinator)
//            hub.nurse@dev.local        / DevHubStaff#2026 (nurse)
//   lab      lab.manager@dev.local      / DevLabStaff#2026 (manager)
//            lab.technician@dev.local   / DevLabStaff#2026 (technician)
//            lab.pathologist@dev.local  / DevLabStaff#2026 (pathologist)
//   pharmacy pharmacy.manager@dev.local    / DevPharmacy#2026 (manager)
//            pharmacy.pharmacist@dev.local / DevPharmacy#2026 (pharmacist)
//            pharmacy.assistant@dev.local  / DevPharmacy#2026 (assistant)
// The sample hub ("Sample Care Hub (dev)"), sample lab ("Sample Laboratory
// (dev)") and sample pharmacy ("Sample Pharmacy (dev)"), with their sample
// prices and stock, are clearly marked as sample data.
import "dotenv/config";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import doctorModel from "../model/doctorModel.js";
import hubModel from "../model/hubModel.js";
import hubStaffModel from "../model/hubStaffModel.js";
import hubResourceModel from "../model/hubResourceModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import labStaffModel from "../model/labStaffModel.js";
import labTestModel from "../model/labTestModel.js";
import medicineModel from "../model/medicineModel.js";
import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import userModel from "../model/userModel.js";
import { accountRegistry, syncAccount } from "../utils/accounts.js";

const patientPassword = "DevPatient#2026";
const doctorPassword = "DevDoctor#2026";
const hubStaffPassword = "DevHubStaff#2026";
const labStaffPassword = "DevLabStaff#2026";
const pharmacyStaffPassword = "DevPharmacy#2026";
const imageBase = (process.env.SEED_IMAGE_BASE || "http://localhost:5173/src/assets").replace(/\/$/, "");

const sampleDoctors = [
  ["Richard James", "General physician", "MBBS", "4 Years", 1500, "Lahore"],
  ["Emily Larson", "Gynecologist", "MBBS", "3 Years", 2000, "Karachi"],
  ["Sarah Patel", "Dermatologist", "MBBS", "1 Years", 1800, "Islamabad"],
  ["Christopher Lee", "Pediatricians", "MBBS", "2 Years", 1600, "Multan"],
  ["Jennifer Garcia", "Neurologist", "MBBS", "4 Years", 2500, "Lahore"],
  ["Andrew Williams", "Neurologist", "MBBS", "4 Years", 2500, "Peshawar"],
  ["Christopher Davis", "General physician", "MBBS", "4 Years", 1500, "Faisalabad"],
  ["Timothy White", "Gynecologist", "MBBS", "3 Years", 2000, "Rawalpindi"],
  ["Ava Mitchell", "Dermatologist", "MBBS", "1 Years", 1800, "Quetta"],
  ["Jeffrey King", "Pediatricians", "MBBS", "2 Years", 1600, "Hyderabad"],
  ["Zoe Kelly", "Neurologist", "MBBS", "4 Years", 2500, "Sialkot"],
  ["Patrick Harris", "Neurologist", "MBBS", "4 Years", 2500, "Gujranwala"],
  ["Chloe Evans", "General physician", "MBBS", "4 Years", 1500, "Bahawalpur"],
  ["Ryan Martinez", "Gynecologist", "MBBS", "3 Years", 2000, "Sukkur"],
  ["Amelia Hill", "Dermatologist", "MBBS", "1 Years", 1800, "Abbottabad"],
];

const assertLocalDatabase = (uri) => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("seed-dev refuses to run with NODE_ENV=production");
  }
  let host;
  try {
    host = new URL(uri).hostname;
  } catch {
    throw new Error("MONGODB_URI is not a valid URL");
  }
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) {
    throw new Error(`seed-dev only runs against a local database (MONGODB_URI host is ${host})`);
  }
};

const run = async () => {
  const uri = process.env.MONGODB_URI;
  assertLocalDatabase(uri);
  await mongoose.connect(uri);
  accountRegistry.isAvailable = () => true;

  const doctorHash = await bcrypt.hash(doctorPassword, 10);
  let createdDoctors = 0;
  for (const [index, [name, speciality, degree, experience, fee, city]] of sampleDoctors.entries()) {
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}@dev.local`;
    if (await doctorModel.exists({ email })) continue;
    const doctor = await doctorModel.create({
      name: `Dr. ${name}`,
      email,
      password: doctorHash,
      image: `${imageBase}/doc${index + 1}.png`,
      approvalStatus: "approved",
      available: true,
      speciality,
      gender: "Not specified",
      languages: ["English", "Urdu"],
      degree,
      experience,
      about:
        "Sample doctor profile for local development and testing. Not a real doctor; do not use for medical advice.",
      fee,
      address: { line1: "Sample clinic address", line2: `${city}, Pakistan` },
      date: Date.now(),
    });
    await syncAccount({ role: "doctor", subjectId: doctor._id, email, status: "active" });
    createdDoctors += 1;
  }

  let createdPatient = false;
  const patientEmail = "patient@dev.local";
  if (!(await userModel.exists({ email: patientEmail }))) {
    const patient = await userModel.create({
      name: "Test Patient",
      email: patientEmail,
      password: await bcrypt.hash(patientPassword, 10),
    });
    await syncAccount({ role: "patient", subjectId: patient._id, email: patientEmail, status: "active" });
    createdPatient = true;
  }

  // Phase 5A: a sample hub with a coordinator and a nurse.
  const hubName = "Sample Care Hub (dev)";
  let hub = await hubModel.findOne({ name: hubName });
  if (!hub) {
    hub = await hubModel.create({
      name: hubName,
      phone: "000-0000000",
      address: { line1: "Sample hub address (not real)", city: "Lahore", region: "Punjab" },
      location: { latitude: 31.5204, longitude: 74.3587 },
      openingHours: "Mon-Sat 09:00-17:00 (sample)",
      services: ["Video consultations", "Vitals check"],
      languages: ["Urdu", "English"],
    });
  }
  let createdStaff = 0;
  const staffHash = await bcrypt.hash(hubStaffPassword, 10);
  for (const [email, name, staffRole] of [
    ["hub.coordinator@dev.local", "Sample Coordinator", "coordinator"],
    ["hub.nurse@dev.local", "Sample Nurse", "nurse"],
  ]) {
    if (await hubStaffModel.exists({ email })) continue;
    const staff = await hubStaffModel.create({ hubId: hub._id, name, email, password: staffHash, staffRole });
    await syncAccount({ role: "hub-staff", subjectId: staff._id, email, status: "active" });
    createdStaff += 1;
  }

  // Phase 5B: a few sample equipment items for the sample hub.
  let createdResources = 0;
  for (const [name, category, quantity] of [
    ["Digital BP monitor (sample)", "measurement-device", 2],
    ["Pulse oximeter (sample)", "measurement-device", 1],
    ["Consultation screen and webcam (sample)", "video-equipment", 1],
    ["Backup internet device (sample)", "connectivity", 1],
  ]) {
    if (await hubResourceModel.exists({ hubId: hub._id, name })) continue;
    await hubResourceModel.create({ hubId: hub._id, name, category, quantity });
    createdResources += 1;
  }

  // Phase 6A: a sample laboratory with three staff roles and a small catalog.
  const labName = "Sample Laboratory (dev)";
  let sampleLab = await serviceProviderModel.findOne({ name: labName, type: "lab" });
  if (!sampleLab) {
    sampleLab = await serviceProviderModel.create({
      name: labName,
      type: "lab",
      phone: "000-0000000",
      address: { line1: "Sample lab address (not real)", city: "Lahore", region: "Punjab" },
      location: { latitude: 31.5204, longitude: 74.3587 },
      openingHours: "Mon–Sat 08:00–18:00 (sample)",
      services: ["Sample data"],
      labSettings: { homeCollection: true, homeCollectionFeeRs: 300 },
    });
  }
  const labHash = await bcrypt.hash(labStaffPassword, 10);
  let createdLabStaff = 0;
  for (const [email, name, labRole] of [
    ["lab.manager@dev.local", "Sample Lab Manager", "manager"],
    ["lab.technician@dev.local", "Sample Lab Technician", "technician"],
    ["lab.pathologist@dev.local", "Sample Pathologist", "pathologist"],
  ]) {
    if (await labStaffModel.exists({ email })) continue;
    const staff = await labStaffModel.create({ providerId: sampleLab._id, name, email, password: labHash, labRole });
    await syncAccount({ role: "lab-staff", subjectId: staff._id, email, status: "active" });
    createdLabStaff += 1;
  }
  let createdLabTests = 0;
  for (const [name, code, sampleType, priceRs, turnaroundHours, homeCollection] of [
    ["Complete blood count (sample)", "CBC", "blood", 800, 24, true],
    ["Fasting blood sugar (sample)", "FBS", "blood", 400, 12, true],
    ["Urine routine examination (sample)", "UR", "urine", 500, 24, false],
    ["Lipid profile (sample)", "LP", "blood", 1800, 48, true],
  ]) {
    const nameKey = name.toLowerCase();
    if (await labTestModel.exists({ providerId: sampleLab._id, nameKey })) continue;
    await labTestModel.create({ providerId: sampleLab._id, name, nameKey, code, sampleType, priceRs, turnaroundHours, homeCollection });
    createdLabTests += 1;
  }

  // Phase 6B: a sample pharmacy with three staff roles and a small stock.
  // Names, prices and stock are sample data, not real product information.
  const pharmacyName = "Sample Pharmacy (dev)";
  let samplePharmacy = await serviceProviderModel.findOne({ name: pharmacyName, type: "pharmacy" });
  if (!samplePharmacy) {
    samplePharmacy = await serviceProviderModel.create({
      name: pharmacyName,
      type: "pharmacy",
      phone: "000-0000000",
      address: { line1: "Sample pharmacy address (not real)", city: "Lahore", region: "Punjab" },
      location: { latitude: 31.5204, longitude: 74.3587 },
      openingHours: "Mon–Sat 09:00–21:00 (sample)",
      services: ["Sample data"],
      pharmacySettings: { delivery: true, deliveryFeeRs: 150 },
    });
  }
  const pharmacyHash = await bcrypt.hash(pharmacyStaffPassword, 10);
  let createdPharmacyStaff = 0;
  for (const [email, name, pharmacyRole] of [
    ["pharmacy.manager@dev.local", "Sample Pharmacy Manager", "manager"],
    ["pharmacy.pharmacist@dev.local", "Sample Pharmacist", "pharmacist"],
    ["pharmacy.assistant@dev.local", "Sample Pharmacy Assistant", "assistant"],
  ]) {
    if (await pharmacyStaffModel.exists({ email })) continue;
    const staff = await pharmacyStaffModel.create({ providerId: samplePharmacy._id, name, email, password: pharmacyHash, pharmacyRole });
    await syncAccount({ role: "pharmacy-staff", subjectId: staff._id, email, status: "active" });
    createdPharmacyStaff += 1;
  }
  let createdMedicines = 0;
  for (const [name, genericName, strength, form, priceRs, prescriptionRequired, stockQty] of [
    ["Paracetamol (sample)", "paracetamol", "500 mg", "tablet", 5, false, 200],
    ["Oral rehydration salts (sample)", "oral rehydration salts", "1 sachet", "other", 25, false, 40],
    ["Amoxicillin (sample)", "amoxicillin", "500 mg", "capsule", 30, true, 60],
    ["Metformin (sample)", "metformin", "500 mg", "tablet", 12, true, 8],
  ]) {
    const nameKey = `${name} ${strength}`.toLowerCase();
    if (await medicineModel.exists({ providerId: samplePharmacy._id, nameKey })) continue;
    await medicineModel.create({
      providerId: samplePharmacy._id,
      name,
      nameKey,
      genericName,
      strength,
      form,
      priceRs,
      prescriptionRequired,
      stockQty,
      lowStockThreshold: 10,
    });
    createdMedicines += 1;
  }

  console.log(
    `seed-dev: ${createdDoctors} sample doctors created (${sampleDoctors.length - createdDoctors} already present); test patient ${createdPatient ? "created" : "already present"}; ${createdStaff} hub staff created; ${createdResources} sample equipment items created; ${createdLabStaff} lab staff and ${createdLabTests} sample lab tests created; ${createdPharmacyStaff} pharmacy staff and ${createdMedicines} sample medicines created.`
  );
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
