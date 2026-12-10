// AI assistant: website lookups (Phase A2).
//
// Before the model answers, the server looks up live, public website data
// that matches the question (specialities, doctors, care hubs, lab tests,
// medicines in stock) and gives it to the model as facts, so it never has to
// invent doctors, prices or stock. After the answer, the specialities the
// answer recommends become doctor cards. Cards carry only an in-app path;
// the patient books through the normal pages.
//
// Only data the website already shows publicly is used: never patient data,
// exact stock counts, staff names or contact details beyond what the public
// pages list.

import doctorModel from "../model/doctorModel.js";
import hubModel from "../model/hubModel.js";
import labTestModel from "../model/labTestModel.js";
import medicineModel from "../model/medicineModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";

export const maxAssistantCards = 8;
const maxDoctorsPerSpeciality = 3;
const maxCatalogNames = 2000;

const approvedDoctor = {
  $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }],
  available: true,
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalise = (value) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();

// Whole-word match that also works next to Urdu letters and punctuation.
const containsWord = (text, word) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(word)}($|[^\\p{L}\\p{N}])`, "iu").test(text);

// Ways people name a kind of doctor (English, Roman Urdu, Urdu). Each maps to
// the website's own speciality whose name matches `speciality`.
const specialityWords = [
  {
    speciality: /general physician/i,
    words: /\b(general physicians?|general practitioners?|gp|family (doctor|physician)s?)\b|جنرل فزیشن|فیملی ڈاکٹر|عام ڈاکٹر/i,
  },
  {
    speciality: /gyn(a)?ecolog/i,
    words: /\b(gyn(a)?ecolog\w*|gynae|obstetrician\w*|lady doctors?|ob\/?gyn)\b|گائناکالوجسٹ|ماہر امراض نسواں|لیڈی ڈاکٹر/i,
  },
  {
    speciality: /dermatolog/i,
    words: /\b(dermatolog\w*|skin (specialist|doctor)s?)\b|ماہر امراض جلد|جلد کے (ڈاکٹر|ماہر)|ڈرماٹولوجسٹ/i,
  },
  {
    speciality: /pa?ediatric/i,
    words: /\b(pa?ediatric\w*|child(ren'?s)? (specialist|doctor)s?|bachon? k[ae] doctor)\b|ماہر امراض اطفال|بچوں کے (ڈاکٹر|ماہر)|پیڈیاٹریشن/i,
  },
  {
    speciality: /neurolog/i,
    words: /\b(neurolog\w*|nerve specialists?)\b|نیورولوجسٹ|ماہر امراض اعصاب/i,
  },
  {
    speciality: /gastroenterolog/i,
    words: /\b(gastroenterolog\w*|stomach specialists?|gastro)\b|ماہر امراض معدہ|معدے کے (ڈاکٹر|ماہر)/i,
  },
  { speciality: /cardiolog/i, words: /\b(cardiolog\w*|heart specialists?)\b|دل کے (ڈاکٹر|ماہر)|کارڈیالوجسٹ/i },
  { speciality: /psychiatr/i, words: /\b(psychiatr\w*)\b|ماہر نفسیات|سائیکاٹرسٹ/i },
  { speciality: /orthop(a)?ed/i, words: /\b(orthop(a)?ed\w*|bone specialists?)\b|ہڈیوں کے (ڈاکٹر|ماہر)/i },
  { speciality: /\bent\b|otolaryng/i, words: /\b(ent (specialist|doctor)s?|otolaryngolog\w*)\b|ناک کان گلا/i },
  { speciality: /ophthalm|eye/i, words: /\b(ophthalmolog\w*|eye (specialist|doctor)s?)\b|آنکھوں کے (ڈاکٹر|ماہر)/i },
];

// Specialities (as the website names them) mentioned in a piece of text.
export const specialitiesIn = (text, siteSpecialities) => {
  const found = new Set();
  const lower = normalise(text);
  for (const name of siteSpecialities) {
    const singular = normalise(name).replace(/s$/, "");
    if (singular.length >= 4 && containsWord(lower, singular)) found.add(name);
    if (containsWord(lower, normalise(name))) found.add(name);
  }
  for (const entry of specialityWords) {
    if (!entry.words.test(text)) continue;
    const match = siteSpecialities.find((name) => entry.speciality.test(name));
    if (match) found.add(match);
  }
  return siteSpecialities.filter((name) => found.has(name));
};

// What the person seems to be looking for on the website.
const intents = {
  doctor: /\b(doctors?|book|booking|appointment|consult\w*|daktar|specialist)\b|ڈاکٹر|اپائنٹمنٹ|معائنہ/i,
  hub: /\b(hubs?|care hubs?|clinic|centre|center|nearby|near me|nearest|markaz|qareeb|kareeb)\b|مرکز|قریب|کلینک|ہب/i,
  medicine: /\b(medicines?|medications?|pharmac(y|ies)|dawa(i|ai)?|dawai|tablets?|syrups?|capsules?)\b|دوا|دوائی|فارمیسی/i,
  lab: /\b(labs?|laborator(y|ies)|blood tests?|lab tests?|urine tests?|test (price|cost|karwa\w*))\b|لیب|ٹیسٹ|لیبارٹری/i,
};

// In-app pages the assistant can send people to (paths of the patient app).
const sitePages = [
  { key: "doctors", title: "Find a doctor", link: "/doctors", words: /\b(book|booking|appointment|find (a )?doctor|doctors? list)\b|اپائنٹمنٹ|ڈاکٹر تلاش/i },
  { key: "smart-match", title: "Smart match", link: "/find-doctor", words: /\b(smart match|which doctor|kaunsa doctor|kis doctor)\b|کون سا ڈاکٹر|کس ڈاکٹر/i },
  { key: "hubs", title: "Care hubs", link: "/hubs", words: intents.hub },
  { key: "medicines", title: "Medicines", link: "/medicines", words: /\b(order (a )?medicines?|buy medicines?|pharmac(y|ies)|dawai (mangwa|order))\b|دوا (منگوا|آرڈر)|فارمیسی/i },
  { key: "lab-tests", title: "Lab tests", link: "/lab-tests", words: /\b(book (a )?(lab )?tests?|lab tests?|laborator(y|ies)|blood tests?)\b|لیب ٹیسٹ|ٹیسٹ بک/i },
  { key: "my-appointments", title: "My appointments", link: "/my-appointments", words: /\b(my appointments?|cancel|reschedul\w*|join (the )?(video|call|visit)|video call|online visit)\b|میری اپائنٹمنٹ|منسوخ|ویڈیو کال/i },
  { key: "record-sharing", title: "Record sharing", link: "/record-sharing", words: /\b(share (my )?records?|record sharing|consent)\b|ریکارڈ شیئر/i },
  { key: "health-forum", title: "Ask a doctor", link: "/health-forum", words: /\b(health forum|forum|ask a doctor)\b|فورم/i },
  { key: "my-lab-tests", title: "My lab tests", link: "/my-lab-tests", words: /\b(my (lab )?(tests?|reports?)|test results?|lab reports?)\b|میری رپورٹ|ٹیسٹ کا نتیجہ/i },
  { key: "my-medicine-orders", title: "My medicine orders", link: "/my-medicine-orders", words: /\b(my (medicine )?orders?|order status|track (my )?order)\b|میرا آرڈر/i },
  { key: "change-password", title: "Change password", link: "/change-password", words: /\b(change (my )?password|reset password)\b|پاس ورڈ/i },
];

// Short, accurate guide to the website for every conversation.
export const siteGuide = [
  "How this website works (use these page names; buttons are shown under your answer, so never write URLs):",
  "- Doctors: list of approved doctors by speciality; open a doctor to choose a time and book a video, audio or clinic visit.",
  "- Smart match: answers a few questions about what the patient needs and suggests suitable doctors (it is not a diagnosis).",
  "- Care hubs: nurse-assisted centres where a patient can have a doctor visit in person with staff help.",
  "- My appointments: see, cancel or join booked visits; online visits open from here.",
  "- Lab tests: book tests at a laboratory listed on the website; results appear in My lab tests.",
  "- Medicines: order from a pharmacy on the website; prescription-only medicines need a prescription written in a visit on this website, and a pharmacist checks it.",
  "- Record sharing: the patient chooses which earlier visit records another doctor may see.",
  "- Ask a doctor (Health forum): post a general health question; doctors whose registration was checked answer.",
];

const doctorCard = (doctor) => ({
  kind: "doctor",
  id: String(doctor._id),
  title: String(doctor.name || ""),
  subtitle: String(doctor.speciality || ""),
  feeRs: Number(doctor.fee) || 0,
  image: typeof doctor.image === "string" ? doctor.image : "",
  checked: doctor.credentialStatus === "verified",
  link: `/appointment/${doctor._id}`,
});

const specialityCard = (speciality, count) => ({
  kind: "speciality",
  title: speciality,
  count,
  link: `/doctors/${encodeURIComponent(speciality)}`,
});

const pageCard = (page) => ({ kind: "page", title: page.title, link: page.link });

const loadSpecialityCounts = async () => {
  const rows = await doctorModel.aggregate([
    { $match: approvedDoctor },
    { $group: { _id: "$speciality", count: { $sum: 1 } } },
  ]);
  return new Map(
    rows.filter((row) => typeof row._id === "string" && row._id).map((row) => [row._id, row.count])
  );
};

const loadDoctorCards = async (speciality, limit = maxDoctorsPerSpeciality) => {
  const doctors = await doctorModel
    .find({ ...approvedDoctor, speciality })
    .select("name speciality fee image credentialStatus")
    .limit(30)
    .lean();
  return doctors
    .sort((first, second) => Number(second.credentialStatus === "verified") - Number(first.credentialStatus === "verified"))
    .slice(0, limit)
    .map(doctorCard);
};

const loadHubs = async (message) => {
  const cities = (await hubModel.distinct("address.city", { active: true })).filter(Boolean);
  const city = cities.find((name) => containsWord(normalise(message), normalise(name)));
  const hubs = await hubModel
    .find({ active: true, ...(city ? { "address.city": city } : {}) })
    .select("name address.city address.region openingHours services")
    .limit(5)
    .lean();
  return { hubs, city, cities };
};

// Catalog entries whose name (or code) appears in the message.
const namesIn = (message, rows, fields) => {
  const lower = normalise(message);
  return rows.filter((row) =>
    fields.some(({ field, minLength, plain }) => {
      let value = normalise(row[field]);
      if (plain) value = value.replace(/\([^)]*\)/g, "").trim();
      return value.length >= minLength && containsWord(lower, value);
    })
  );
};

const loadMedicines = async (message) => {
  const names = await medicineModel
    .find({ active: true })
    .select("name genericName")
    .limit(maxCatalogNames)
    .lean();
  const matched = namesIn(message, names, [
    { field: "name", minLength: 4 },
    { field: "genericName", minLength: 4 },
  ]);
  if (!matched.length) return [];
  const terms = [...new Set(matched.flatMap((row) => [row.name, row.genericName].filter(Boolean)))].slice(0, 5);
  const pattern = new RegExp(terms.map(escapeRegex).join("|"), "i");
  const medicines = await medicineModel
    .find({ active: true, $or: [{ name: pattern }, { genericName: pattern }] })
    .select("providerId name genericName strength form priceRs prescriptionRequired stockQty")
    .limit(50)
    .lean();
  const pharmacies = await serviceProviderModel
    .find({ _id: { $in: [...new Set(medicines.map((row) => String(row.providerId)))] }, type: "pharmacy", active: true })
    .select("name address.city")
    .lean();
  const byId = new Map(pharmacies.map((row) => [String(row._id), row]));
  return medicines
    .filter((row) => byId.has(String(row.providerId)))
    .map((row) => ({
      kind: "medicine",
      id: String(row._id),
      title: [row.name, row.strength].filter(Boolean).join(" "),
      subtitle: [byId.get(String(row.providerId)).name, byId.get(String(row.providerId)).address?.city].filter(Boolean).join(", "),
      form: String(row.form || ""),
      genericName: String(row.genericName || ""),
      priceRs: Number(row.priceRs) || 0,
      inStock: (row.stockQty || 0) > 0,
      prescriptionRequired: Boolean(row.prescriptionRequired),
      link: "/medicines",
    }))
    .sort((first, second) => Number(second.inStock) - Number(first.inStock) || first.priceRs - second.priceRs)
    .slice(0, 4);
};

const loadLabTests = async (message) => {
  const tests = await labTestModel
    .find({ active: true })
    .select("providerId name code priceRs turnaroundHours preparation homeCollection")
    .limit(maxCatalogNames)
    .lean();
  const matched = namesIn(message, tests, [
    { field: "name", minLength: 4, plain: true },
    { field: "code", minLength: 3 },
  ]);
  if (!matched.length) return [];
  const labs = await serviceProviderModel
    .find({ _id: { $in: [...new Set(matched.map((row) => String(row.providerId)))] }, type: "lab", active: true })
    .select("name address.city")
    .lean();
  const byId = new Map(labs.map((row) => [String(row._id), row]));
  return matched
    .filter((row) => byId.has(String(row.providerId)))
    .map((row) => ({
      kind: "labTest",
      id: String(row._id),
      title: String(row.name || ""),
      subtitle: [byId.get(String(row.providerId)).name, byId.get(String(row.providerId)).address?.city].filter(Boolean).join(", "),
      priceRs: Number(row.priceRs) || 0,
      turnaroundHours: Number(row.turnaroundHours) || 0,
      homeCollection: Boolean(row.homeCollection),
      preparation: String(row.preparation || "").slice(0, 300),
      link: "/lab-tests",
    }))
    .sort((first, second) => first.priceRs - second.priceRs)
    .slice(0, 4);
};

const medicineFact = (card) =>
  `- ${card.title}${card.genericName ? ` (${card.genericName})` : ""}, ${card.form}: ${card.inStock ? "in stock" : "out of stock"} at ${card.subtitle}, Rs ${card.priceRs}${card.prescriptionRequired ? ", prescription needed" : ""}`;

const labFact = (card) =>
  `- ${card.title} at ${card.subtitle}: Rs ${card.priceRs}, results in about ${card.turnaroundHours} hours${card.homeCollection ? ", home sample collection offered" : ""}${card.preparation ? `. Preparation written by the lab: ${card.preparation}` : ""}`;

const hubFact = (hub) =>
  `- ${hub.name}, ${[hub.address?.city, hub.address?.region].filter(Boolean).join(", ")}: open ${hub.openingHours}${hub.services?.length ? `; services: ${hub.services.slice(0, 6).join(", ")}` : ""}`;

// Looks up website data for one question. Returns facts for the model,
// cards to show, and what is needed to add doctor cards after the answer.
export const prepareSiteContext = async ({ message, mode }) => {
  const wanted = Object.fromEntries(Object.entries(intents).map(([key, pattern]) => [key, pattern.test(message)]));
  const specialityCounts = await loadSpecialityCounts();
  const siteSpecialities = [...specialityCounts.keys()].sort();
  const askedSpecialities = specialitiesIn(message, siteSpecialities);

  const [hubResult, medicines, labTests, askedDoctors] = await Promise.all([
    wanted.hub ? loadHubs(message) : null,
    loadMedicines(message),
    loadLabTests(message),
    Promise.all(askedSpecialities.slice(0, 2).map((speciality) => loadDoctorCards(speciality))),
  ]);

  const facts = [
    "Live information from this website's database follows. Use only this for facts about this website. Never invent doctors, specialities, prices, stock, hubs or tests that are not listed; if something is not listed, say it could not be found on the website and suggest the closest page.",
    siteSpecialities.length
      ? `Specialities with doctors on this website: ${siteSpecialities.map((name) => `${name} (${specialityCounts.get(name)})`).join(", ")}. When you recommend a kind of doctor, use one of these names if it fits.`
      : "No doctors are listed on this website right now.",
  ];
  const cards = [];

  askedSpecialities.slice(0, 2).forEach((speciality, index) => {
    const doctors = askedDoctors[index];
    if (doctors.length) {
      facts.push(`Doctors in ${speciality}: ${doctors.map((card) => `${card.title} (fee Rs ${card.feeRs}${card.checked ? ", registration checked by admin" : ""})`).join("; ")}.`);
    }
    cards.push(...doctors, specialityCard(speciality, specialityCounts.get(speciality)));
  });

  if (hubResult) {
    if (hubResult.hubs.length) {
      facts.push(`Care hubs${hubResult.city ? ` in ${hubResult.city}` : ""}:`, ...hubResult.hubs.map(hubFact));
    } else {
      facts.push("No active care hubs are listed on this website right now.");
    }
    if (!hubResult.city && hubResult.cities.length) facts.push(`Cities with care hubs: ${hubResult.cities.join(", ")}.`);
    cards.push(
      ...hubResult.hubs.slice(0, 3).map((hub) => ({
        kind: "hub",
        id: String(hub._id),
        title: String(hub.name || ""),
        subtitle: [hub.address?.city, hub.address?.region].filter(Boolean).join(", "),
        openingHours: String(hub.openingHours || ""),
        link: "/hubs",
      }))
    );
  }

  if (medicines.length) {
    facts.push("Medicines found on this website (availability and price only; never give a dose):", ...medicines.map(medicineFact));
    cards.push(...medicines);
  } else if (wanted.medicine) {
    facts.push("No medicine named in the question was found in the website's pharmacies.");
  }

  if (labTests.length) {
    facts.push("Lab tests found on this website:", ...labTests.map(labFact));
    cards.push(...labTests);
  } else if (wanted.lab) {
    facts.push("No lab test named in the question was found on the website.");
  }

  // A kind of doctor, medicine or test that was asked for but not found still
  // gets the page where the person can look further.
  const askedMissingSpeciality =
    !askedSpecialities.length && specialityWords.some((entry) => entry.words.test(message));
  const fallbackPages = new Set([
    ...(askedMissingSpeciality || (wanted.doctor && !askedSpecialities.length) ? ["doctors"] : []),
    ...(wanted.medicine && !medicines.length ? ["medicines"] : []),
    ...(wanted.lab && !labTests.length ? ["lab-tests"] : []),
  ]);
  for (const page of sitePages) {
    const wantedPage = page.words.test(message) || fallbackPages.has(page.key);
    if (wantedPage && !cards.some((card) => card.link === page.link)) cards.push(pageCard(page));
  }

  return {
    facts,
    cards: cards.slice(0, maxAssistantCards),
    siteSpecialities,
    specialityCounts,
    // Wellness (Phase A6) may recommend a psychologist or psychiatrist.
    includeReplyDoctors: mode === "medical" || mode === "wellness" || wanted.doctor,
  };
};

// After the answer: doctors for the specialities the answer recommends.
export const cardsAfterReply = async (context, replyText) => {
  if (!context) return [];
  const cards = [...context.cards];
  if (context.includeReplyDoctors) {
    const shown = new Set(cards.filter((card) => card.kind === "speciality").map((card) => card.title));
    const recommended = specialitiesIn(replyText, context.siteSpecialities).filter((name) => !shown.has(name));
    for (const [index, speciality] of recommended.slice(0, 2).entries()) {
      // Keep room for the "all doctors in this speciality" card.
      const room = maxAssistantCards - cards.length - 1;
      if (room < 1) break;
      const doctors = await loadDoctorCards(speciality, Math.min(room, index === 0 ? maxDoctorsPerSpeciality : 2));
      cards.push(...doctors, specialityCard(speciality, context.specialityCounts.get(speciality)));
    }
  }
  return cards.slice(0, maxAssistantCards);
};

// Cards stored with a message or sent to the browser keep only known fields
// and in-app paths.
const cardFields = [
  "kind", "id", "title", "subtitle", "feeRs", "image", "checked", "count", "openingHours", "form",
  "genericName", "priceRs", "inStock", "prescriptionRequired", "turnaroundHours", "homeCollection",
  "preparation", "link",
];
const cardKinds = new Set(["doctor", "speciality", "hub", "medicine", "labTest", "page"]);

export const safeCards = (cards) =>
  (Array.isArray(cards) ? cards : [])
    .filter((card) => card && cardKinds.has(card.kind) && typeof card.link === "string" && /^\/(?!\/)/.test(card.link))
    .slice(0, maxAssistantCards)
    .map((card) => Object.fromEntries(cardFields.filter((field) => card[field] !== undefined).map((field) => [field, card[field]])));
