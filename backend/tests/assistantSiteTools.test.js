import assert from "node:assert/strict";
import test from "node:test";
import doctorModel from "../model/doctorModel.js";
import hubModel from "../model/hubModel.js";
import labTestModel from "../model/labTestModel.js";
import medicineModel from "../model/medicineModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import {
  cardsAfterReply,
  maxAssistantCards,
  prepareSiteContext,
  safeCards,
  siteGuide,
  specialitiesIn,
} from "../utils/assistantSiteTools.js";
import { buildSystemPrompt } from "../utils/assistantPrompts.js";
import { assistantRateLimitPerMinute } from "../middleware/security.js";

test("the assistant's per-minute limit can be set within safe bounds", () => {
  assert.equal(assistantRateLimitPerMinute({}), 12);
  assert.equal(assistantRateLimitPerMinute({ ASSISTANT_RATE_LIMIT_PER_MINUTE: "30" }), 30);
  assert.equal(assistantRateLimitPerMinute({ ASSISTANT_RATE_LIMIT_PER_MINUTE: "0" }), 12);
  assert.equal(assistantRateLimitPerMinute({ ASSISTANT_RATE_LIMIT_PER_MINUTE: "5000" }), 12);
  assert.equal(assistantRateLimitPerMinute({ ASSISTANT_RATE_LIMIT_PER_MINUTE: "abc" }), 12);
});

// A stand-in for a Mongoose query chain that resolves to `rows`.
const chain = (rows, seen) => {
  const query = {
    select: (fields) => {
      if (seen) seen.select = fields;
      return query;
    },
    limit: () => query,
    sort: () => query,
    lean: async () => rows,
  };
  return query;
};

const siteSpecialities = ["Dermatologist", "General physician", "Gynecologist", "Neurologist", "Pediatricians"];

const doctors = [
  { _id: "d1", name: "Dr. Skin One", speciality: "Dermatologist", fee: 1500, image: "https://img/1.png", credentialStatus: "unsubmitted", email: "x@y.z", password: "hash" },
  { _id: "d2", name: "Dr. Skin Two", speciality: "Dermatologist", fee: 2000, image: "https://img/2.png", credentialStatus: "verified" },
  { _id: "g1", name: "Dr. Gen One", speciality: "General physician", fee: 1000, image: "", credentialStatus: "verified" },
];

const stubCatalog = ({ medicines = [], labTests = [], hubs = [], providers = [] } = {}) => {
  const original = {
    aggregate: doctorModel.aggregate,
    doctorFind: doctorModel.find,
    hubDistinct: hubModel.distinct,
    hubFind: hubModel.find,
    labFind: labTestModel.find,
    medicineFind: medicineModel.find,
    providerFind: serviceProviderModel.find,
  };
  const calls = { doctorQueries: [] };
  doctorModel.aggregate = async () => siteSpecialities.map((name) => ({ _id: name, count: doctors.filter((d) => d.speciality === name).length || 1 }));
  doctorModel.find = (query) => {
    calls.doctorQueries.push(query);
    return chain(doctors.filter((doctor) => doctor.speciality === query.speciality));
  };
  hubModel.distinct = async () => [...new Set(hubs.map((hub) => hub.address.city))];
  hubModel.find = (query) => chain(hubs.filter((hub) => !query["address.city"] || hub.address.city === query["address.city"]));
  labTestModel.find = () => chain(labTests);
  medicineModel.find = (query) =>
    chain(query.$or ? medicines.filter((row) => query.$or.some((part) => Object.values(part)[0].test(row[Object.keys(part)[0]] || ""))) : medicines);
  serviceProviderModel.find = (query) => chain(providers.filter((row) => row.type === query.type));
  return {
    calls,
    restore: () => {
      doctorModel.aggregate = original.aggregate;
      doctorModel.find = original.doctorFind;
      hubModel.distinct = original.hubDistinct;
      hubModel.find = original.hubFind;
      labTestModel.find = original.labFind;
      medicineModel.find = original.medicineFind;
      serviceProviderModel.find = original.providerFind;
    },
  };
};

test("kinds of doctor are recognised in English, Roman Urdu and Urdu", () => {
  assert.deepEqual(specialitiesIn("You should see a dermatologist soon.", siteSpecialities), ["Dermatologist"]);
  assert.deepEqual(specialitiesIn("Consult a General Practitioner (GP) or a skin specialist", siteSpecialities), [
    "Dermatologist",
    "General physician",
  ]);
  assert.deepEqual(specialitiesIn("bachon ka doctor chahiye", siteSpecialities), ["Pediatricians"]);
  assert.deepEqual(specialitiesIn("مجھے ماہر امراض نسواں سے ملنا ہے", siteSpecialities), ["Gynecologist"]);
  assert.deepEqual(specialitiesIn("A pediatrician can check the child", siteSpecialities), ["Pediatricians"]);
  // Not on the website: nothing is matched or invented.
  assert.deepEqual(specialitiesIn("I need a cardiologist", siteSpecialities), []);
  assert.deepEqual(specialitiesIn("Write a poem about rain", siteSpecialities), []);
});

test("website facts and cards come only from public catalog data", async () => {
  const stub = stubCatalog({
    hubs: [{ _id: "h1", name: "City Hub", address: { city: "Lahore", region: "Punjab" }, openingHours: "Mon-Sat 9-5", services: ["Vitals"] }],
    labTests: [
      { _id: "t1", providerId: "lab1", name: "Complete blood count (sample)", code: "CBC", priceRs: 800, turnaroundHours: 24, preparation: "No fasting needed", homeCollection: true },
      { _id: "t2", providerId: "lab1", name: "Lipid profile", code: "LP", priceRs: 1500, turnaroundHours: 24 },
    ],
    medicines: [
      { _id: "m1", providerId: "ph1", name: "Panadol", genericName: "Paracetamol", strength: "500 mg", form: "tablet", priceRs: 40, prescriptionRequired: false, stockQty: 250 },
    ],
    providers: [
      { _id: "lab1", type: "lab", name: "Good Lab", address: { city: "Lahore" } },
      { _id: "ph1", type: "pharmacy", name: "Care Pharmacy", address: { city: "Lahore" } },
    ],
  });
  try {
    const context = await prepareSiteContext({
      message: "Is there a care hub in Lahore? How much is a CBC test, and is Panadol available? I want a dermatologist.",
      mode: "general",
    });
    const facts = context.facts.join("\n");
    assert.match(facts, /Dermatologist \(2\)/);
    assert.match(facts, /City Hub, Lahore, Punjab: open Mon-Sat 9-5/);
    assert.match(facts, /Complete blood count \(sample\) at Good Lab, Lahore: Rs 800, results in about 24 hours, home sample collection offered\. Preparation written by the lab: No fasting needed/);
    assert.match(facts, /Panadol 500 mg \(Paracetamol\), tablet: in stock at Care Pharmacy, Lahore, Rs 40/);
    assert.doesNotMatch(facts, /Lipid/, "only tests named in the question");
    assert.doesNotMatch(facts, /250/, "exact stock is never shared");

    const kinds = context.cards.map((card) => card.kind);
    assert.ok(kinds.includes("doctor") && kinds.includes("speciality") && kinds.includes("hub") && kinds.includes("labTest") && kinds.includes("medicine"));
    assert.ok(context.cards.length <= maxAssistantCards);
    const doctor = context.cards.find((card) => card.kind === "doctor");
    assert.equal(doctor.title, "Dr. Skin Two", "registration-checked doctors first");
    assert.equal(doctor.link, "/appointment/d2");
    assert.equal(doctor.email, undefined);
    assert.equal(doctor.password, undefined);
    // Only approved, available doctors are looked up.
    assert.deepEqual(stub.calls.doctorQueries[0].$or, [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }]);
    assert.equal(stub.calls.doctorQueries[0].available, true);
    const medicine = context.cards.find((card) => card.kind === "medicine");
    assert.equal(medicine.inStock, true);
    assert.equal(medicine.stockQty, undefined);
  } finally {
    stub.restore();
  }
});

test("doctor cards follow the kind of doctor the answer recommends", async () => {
  const stub = stubCatalog();
  try {
    const medical = await prepareSiteContext({ message: "I have an itchy rash for a week", mode: "medical" });
    assert.deepEqual(medical.cards, []);
    const cards = await cardsAfterReply(medical, "Please see a **Dermatologist**. A general physician can also help.");
    assert.deepEqual(
      cards.map((card) => `${card.kind}:${card.title}`),
      [
        "doctor:Dr. Skin Two",
        "doctor:Dr. Skin One",
        "speciality:Dermatologist",
        "doctor:Dr. Gen One",
        "speciality:General physician",
      ]
    );
    assert.equal(cards[2].link, "/doctors/Dermatologist");

    // General chat that never asked for a doctor gets no doctor cards.
    const general = await prepareSiteContext({ message: "Write a poem about skin care", mode: "general" });
    assert.deepEqual(await cardsAfterReply(general, "A dermatologist would say..."), []);
  } finally {
    stub.restore();
  }
});

test("something asked for but not on the website gets the page to look further", async () => {
  const stub = stubCatalog();
  try {
    const context = await prepareSiteContext({ message: "Kya yahan koi cardiologist hai? Aur Panadol dawai available hai?", mode: "general" });
    assert.deepEqual(context.cards.map((card) => card.link), ["/doctors", "/medicines"]);
    assert.match(context.facts.join("\n"), /No medicine named in the question was found/);
  } finally {
    stub.restore();
  }
});

test("cards keep only known fields and in-app paths", () => {
  const cleaned = safeCards([
    { kind: "doctor", title: "Dr. A", link: "/appointment/1", email: "x@y.z" },
    { kind: "page", title: "Evil", link: "https://evil.example" },
    { kind: "page", title: "Evil", link: "//evil.example" },
    { kind: "script", title: "X", link: "/x" },
    { kind: "page", title: "Lab tests", link: "/lab-tests" },
  ]);
  assert.deepEqual(cleaned, [
    { kind: "doctor", title: "Dr. A", link: "/appointment/1" },
    { kind: "page", title: "Lab tests", link: "/lab-tests" },
  ]);
  assert.deepEqual(safeCards("nope"), []);
});

test("the system prompt carries the website guide and facts", () => {
  const prompt = buildSystemPrompt({ mode: "medical", site: [...siteGuide, "Specialities with doctors on this website: Dermatologist (2)."] });
  assert.match(prompt, /How this website works/);
  assert.match(prompt, /Dermatologist \(2\)/);
  assert.ok(prompt.indexOf("How this website works") < prompt.indexOf("Reply in"));
});
