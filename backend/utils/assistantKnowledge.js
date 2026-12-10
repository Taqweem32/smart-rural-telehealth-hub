// AI assistant: trusted health sources (Phase A3).
//
// For Medical questions the server looks up short reference texts from
// public medical libraries and gives them to the model to cite as [S1],
// [S2], ... The person sees the list of sources with links.
//
//   MedlinePlus health topics (U.S. National Library of Medicine), free, no key
//     https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&term=...
//   openFDA drug labels (U.S. Food and Drug Administration), free, optional key
//     https://api.fda.gov/drug/label.json  (linked on DailyMed)
//
// Only a few search words leave the server (identity numbers are already
// removed), never the whole conversation. Dose sections of drug labels are
// never used. Lookups that fail or take too long are skipped.
//
// Settings (backend/.env, optional):
//   ASSISTANT_KNOWLEDGE_SOURCES  "medlineplus,openfda" (default) or "none"
//   OPENFDA_API_KEY              raises openFDA's daily limit

export const knowledgeSourceNames = ["medlineplus", "openfda"];
const lookupTimeoutMs = 5000;
const cacheTtlMs = 24 * 60 * 60 * 1000;
const maxCacheEntries = 300;
const maxExcerptLength = 1400;
const maxSources = 3;

export const knowledgeSources = (env = process.env) => {
  const value = String(env.ASSISTANT_KNOWLEDGE_SOURCES ?? knowledgeSourceNames.join(",")).toLowerCase();
  return [...new Set(value.split(",").map((name) => name.trim()).filter((name) => knowledgeSourceNames.includes(name)))];
};

// Links shown to people may only point to these libraries.
const trustedHosts = ["medlineplus.gov", "dailymed.nlm.nih.gov"];
export const isTrustedSourceUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && trustedHosts.includes(url.hostname);
  } catch {
    return false;
  }
};

// Small in-memory cache so a common question does not call the library each time.
const cache = new Map();
export const clearKnowledgeCache = () => cache.clear();
const cached = async (key, load, now) => {
  const hit = cache.get(key);
  if (hit && now() - hit.at < cacheTtlMs) return hit.value;
  const value = await load();
  if (cache.size >= maxCacheEntries) cache.delete(cache.keys().next().value);
  cache.set(key, { at: now(), value });
  return value;
};

const decodeEntities = (text) =>
  String(text)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (match, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");

const plainText = (html) =>
  decodeEntities(decodeEntities(html))
    .replace(/<\/(p|li|h\d)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const shorten = (text, length = maxExcerptLength) =>
  text.length > length ? `${text.slice(0, length).replace(/\s+\S*$/, "")} ...` : text;

// Health words in Urdu and Roman Urdu, so those questions also find English
// library pages. English words are used as they are.
const healthWords = [
  [/\b(bukha+r|bukhar)\b|بخار/i, "fever"],
  [/\b(kha+nsi)\b|کھانسی/i, "cough"],
  [/\b(zukam|zukaam|nazla)\b|نزلہ|زکام/i, "common cold"],
  [/\b(sa?ir (ka )?dard|sar dard)\b|سر درد|سر میں درد/i, "headache"],
  [/\b(pe?a?i?t (ka |mein )?dard)\b|پیٹ (میں )?درد/i, "abdominal pain"],
  [/\b(dast|daston?|loose motions?)\b|دست|اسہال/i, "diarrhea"],
  [/\b(ulti|ultiyan|qay|qai)\b|الٹی|قے/i, "vomiting"],
  [/\b(sugar|ziabetes|zayabetes|shakar ki bimari)\b|شوگر|ذیابیطس/i, "diabetes"],
  [/\b(blood pressure|bp|fishar)\b|بلڈ پریشر|فشار خون/i, "high blood pressure"],
  [/\b(dama|damma)\b|دمہ/i, "asthma"],
  [/\b(yarqan|yarkan|peeliya|hepatitis|kala yarqan)\b|یرقان|ہیپاٹائٹس/i, "hepatitis"],
  [/\b(tb|tibi|tee bee)\b|ٹی بی|تپ دق/i, "tuberculosis"],
  [/\b(malaria|maleria)\b|ملیریا/i, "malaria"],
  [/\b(typhoid|taifaid|miyadi bukhar)\b|ٹائیفائیڈ|میعادی بخار/i, "typhoid fever"],
  [/\b(dengue|dengi|dangue)\b|ڈینگی/i, "dengue"],
  [/\b(kharish|khujli)\b|خارش|کھجلی/i, "itching"],
  [/\b(daane|dane|dhapar)\b|دانے/i, "rash"],
  [/\b(jor(on)? (ka |mein )?dard)\b|جوڑوں (کا |میں )?درد/i, "joint pain"],
  [/\b(kamar (ka |mein )?dard)\b|کمر (کا |میں )?درد/i, "back pain"],
  [/\b(hamal|haamla|hamla)\b|حمل|حاملہ/i, "pregnancy"],
  [/\b(khoon ki kami)\b|خون کی کمی/i, "anemia"],
  [/\b(udasi|depression)\b|ڈپریشن|اداسی/i, "depression"],
  [/\b(ghabrahat|pareshani|anxiety)\b|گھبراہٹ|بے چینی/i, "anxiety"],
  [/\b(gurde?|gurday)\b|گردے|گردہ/i, "kidney disease"],
  [/\b(pathri)\b|پتھری/i, "kidney stones"],
  [/\b(motapa)\b|موٹاپا/i, "obesity"],
  [/\b(gala kharab|gale (mein|ka) dard)\b|گلا خراب|گلے (میں|کا) درد/i, "sore throat"],
  [/\b(bachon?|bachay|bachche|bachchon?)\b|بچوں|بچے|بچہ/i, "children"],
];

const stopWords = new Set(
  "a an the and or but if then so of to in on at by for with from about into over after before is are was were be been being am do does did have has had i me my mine we our you your he she it they them their this that these those what which who whom whose when where why how can could should would will shall may might must please tell explain know want need get give much many some any more most very just also not no yes there here than too only own same other such each few both all as up down out off again further once doctor doctors website site help question safe safely okay ok fine take taking use using medicine medicines tablet tablets".split(
    " "
  )
);

// The search words for MedlinePlus, or "" when nothing useful is left.
export const healthSearchTerm = (message) => {
  const terms = [];
  for (const [pattern, english] of healthWords) if (pattern.test(message)) terms.push(english);
  // Medicine names are looked up as drug labels instead; in a topic search
  // they would hide the illness the person asked about.
  const english = (String(message).match(/[A-Za-z][A-Za-z'-]{2,}/g) || [])
    .map((word) => word.toLowerCase())
    .filter((word) => !stopWords.has(word) && !medicineNames.some(([pattern]) => pattern.test(word)));
  // Roman Urdu words are not English; keep English words only when the
  // message reads as English (most letters form known-looking words).
  const romanUrdu = /\b(hai|hain|kya|kaise|kyun|mujhe|mera|meri|mere|ko|ka|ki|ke|se|aur|nahi|kab|kitna|chahiye|karein|karna)\b/i.test(message);
  const words = romanUrdu ? [] : english;
  return [...new Set([...terms, ...words])].slice(0, 8).join(" ").slice(0, 120);
};

// Common medicine names (brands sold in Pakistan and generic names) mapped to
// the generic name openFDA uses.
const medicineNames = [
  [/\b(panadol|calpol|paracetamol|acetaminophen)\b|پیناڈول|پیراسیٹامول/i, "acetaminophen"],
  [/\b(brufen|ibuprofen)\b|بروفین/i, "ibuprofen"],
  [/\b(disprin|aspirin)\b|ڈسپرین|اسپرین/i, "aspirin"],
  [/\b(flagyl|metronidazole)\b|فلیجل/i, "metronidazole"],
  [/\b(ponstan|mefenamic acid)\b|پونسٹان/i, "mefenamic acid"],
  [/\b(risek|omeprazole)\b|رسک/i, "omeprazole"],
  [/\b(augmentin)\b|آگمنٹن/i, "amoxicillin and clavulanate potassium"],
  [/\b(amoxil|amoxicillin)\b/i, "amoxicillin"],
  [/\b(cetirizine|zyrtec)\b/i, "cetirizine"],
  [/\b(loratadine)\b/i, "loratadine"],
  [/\b(metformin|glucophage)\b/i, "metformin"],
  [/\b(amlodipine|norvasc)\b/i, "amlodipine"],
  [/\b(losartan)\b/i, "losartan"],
  [/\b(atorvastatin|lipitor)\b/i, "atorvastatin"],
  [/\b(ciprofloxacin)\b/i, "ciprofloxacin"],
  [/\b(azithromycin)\b/i, "azithromycin"],
  [/\b(salbutamol|albuterol|ventolin)\b/i, "albuterol"],
  [/\b(insulin)\b|انسولین/i, "insulin"],
];

export const medicinesIn = (message, extraGenericNames = []) => {
  const found = medicineNames.filter(([pattern]) => pattern.test(message)).map(([, generic]) => generic);
  for (const name of extraGenericNames) {
    const generic = String(name || "").toLowerCase().trim();
    if (!generic) continue;
    found.push(generic === "paracetamol" ? "acetaminophen" : generic);
  }
  return [...new Set(found)].slice(0, 2);
};

const timedFetch = async (fetchImpl, url, headers = {}) => {
  const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(lookupTimeoutMs) });
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    return null;
  }
  return response;
};

export const searchMedlinePlus = async (term, { fetchImpl = globalThis.fetch, now = Date.now } = {}) => {
  if (!term) return [];
  return cached(
    `medlineplus:${term.toLowerCase()}`,
    async () => {
      const response = await timedFetch(
        fetchImpl,
        `https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&retmax=2&term=${encodeURIComponent(term)}`
      );
      if (!response) return [];
      const xml = await response.text();
      const results = [];
      for (const match of xml.matchAll(/<document\b[^>]*\burl="([^"]+)"[^>]*>([\s\S]*?)<\/document>/g)) {
        const url = decodeEntities(match[1]);
        const field = (name) => match[2].match(new RegExp(`<content name="${name}">([\\s\\S]*?)</content>`))?.[1] || "";
        const title = plainText(field("title"));
        const summary = plainText(field("FullSummary"));
        if (title && summary && isTrustedSourceUrl(url)) {
          results.push({ kind: "medlineplus", title, url, publisher: "MedlinePlus, U.S. National Library of Medicine", excerpt: shorten(summary) });
        }
      }
      return results.slice(0, 2);
    },
    now
  );
};

// Label sections that describe uses and safety. Dosage sections are never read.
const labelSections = [
  ["purpose", "Purpose"],
  ["indications_and_usage", "Uses"],
  ["do_not_use", "Do not use"],
  ["ask_doctor", "Ask a doctor"],
  ["stop_use", "Stop use"],
  ["pregnancy_or_breast_feeding", "Pregnancy or breast-feeding"],
  ["boxed_warning", "Boxed warning"],
  ["contraindications", "Contraindications"],
  ["warnings", "Warnings"],
];

// Sentences that state an amount are removed so no dose reaches the answer.
const doseSentence =
  /\d[\d.,\s]*(mg|mcg|µg|g|ml|mL|units?|tablets?|caplets?|capsules?|teaspoons?|tablespoons?|drops?|doses?|puffs?)\b|\b(dose|dosage|dosing|overdose)\b|\bevery\s+\d/i;
export const withoutDoses = (text) =>
  String(text)
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !doseSentence.test(sentence))
    .join(" ")
    .trim();

export const fetchDrugLabel = async (generic, { fetchImpl = globalThis.fetch, now = Date.now, env = process.env } = {}) =>
  cached(
    `openfda:${generic}`,
    async () => {
      const key = env.OPENFDA_API_KEY ? `&api_key=${encodeURIComponent(env.OPENFDA_API_KEY)}` : "";
      const response = await timedFetch(
        fetchImpl,
        `https://api.fda.gov/drug/label.json?search=openfda.generic_name:${encodeURIComponent(`"${generic}"`)}&limit=1${key}`
      );
      if (!response) return null;
      const label = (await response.json())?.results?.[0];
      const setId = typeof label?.set_id === "string" && /^[a-f\d-]{36}$/i.test(label.set_id) ? label.set_id : null;
      if (!label || !setId) return null;
      const parts = [];
      for (const [field, heading] of labelSections) {
        const value = Array.isArray(label[field]) ? label[field].join(" ") : "";
        const cleaned = withoutDoses(plainText(value).replace(new RegExp(`^${heading}\\s*`, "i"), ""));
        if (cleaned) parts.push(`${heading}: ${shorten(cleaned, 350)}`);
      }
      if (!parts.length) return null;
      const name = generic.replace(/\b\w/g, (letter) => letter.toUpperCase());
      return {
        kind: "druglabel",
        title: `${name}: U.S. drug label`,
        url: `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${setId}`,
        publisher: "U.S. Food and Drug Administration (via DailyMed)",
        excerpt: shorten(parts.join(" | ")),
      };
    },
    now
  );

// Sources for one Medical question, numbered S1, S2, ...
export const findTrustedSources = async ({
  message,
  mode,
  medicineGenericNames = [],
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = Date.now,
}) => {
  const enabled = knowledgeSources(env);
  if (mode !== "medical" || !enabled.length) return [];
  const drugs = enabled.includes("openfda") ? medicinesIn(message, medicineGenericNames) : [];
  const term = enabled.includes("medlineplus") ? healthSearchTerm(message) : "";
  const settle = (promise) => promise.catch((error) => {
    console.error("Assistant source lookup failed:", error?.name || "error");
    return null;
  });
  const [topics, ...labels] = await Promise.all([
    settle(searchMedlinePlus(term, { fetchImpl, now })),
    ...drugs.map((generic) => settle(fetchDrugLabel(generic, { fetchImpl, now, env }))),
  ]);
  const found = [...labels.filter(Boolean), ...(topics || [])];
  const unique = found.filter((source, index) => found.findIndex((other) => other.url === source.url) === index);
  return unique.slice(0, maxSources).map((source, index) => ({ id: `S${index + 1}`, ...source }));
};

export const sourcesPrompt = (sources) =>
  sources.length
    ? [
        "Trusted reference texts for this question follow, each labelled [S1], [S2], ... Base medical facts on them when they are relevant and put the label after the sentence it supports, like [S1]. If they do not cover something, you may use careful general knowledge without a label. Never cite a label that is not listed and never make up sources.",
        "Drug labels are from the United States: brand names and approved uses in Pakistan may differ, and you must never give a dose even if asked.",
        ...sources.map((source) => `[${source.id}] ${source.title} (${source.publisher}): ${source.excerpt}`),
      ]
    : [];

// Sources sent to the browser or stored keep only known fields and trusted links.
export const safeSources = (sources) =>
  (Array.isArray(sources) ? sources : [])
    .filter((source) => source && /^S\d$/.test(source.id) && isTrustedSourceUrl(source.url))
    .slice(0, maxSources)
    .map((source) => ({
      id: source.id,
      kind: source.kind === "druglabel" ? "druglabel" : "medlineplus",
      title: String(source.title || "").slice(0, 200),
      publisher: String(source.publisher || "").slice(0, 120),
      url: source.url,
    }));
