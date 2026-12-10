import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  clearKnowledgeCache,
  fetchDrugLabel,
  findTrustedSources,
  healthSearchTerm,
  isTrustedSourceUrl,
  knowledgeSources,
  medicinesIn,
  safeSources,
  searchMedlinePlus,
  sourcesPrompt,
  withoutDoses,
} from "../utils/assistantKnowledge.js";

// A fetch stand-in: answers MedlinePlus and openFDA requests from fixtures
// and records every URL, so no test reaches the internet.
const medlineXml = `<?xml version="1.0"?><nlmSearchResult><list>
<document rank="0" url="https://medlineplus.gov/dengue.html">
<content name="title">&lt;span class="qt0"&gt;Dengue&lt;/span&gt;</content>
<content name="FullSummary">&lt;p&gt;Dengue is an infection caused by a virus &amp;amp; spread by mosquitoes.&lt;/p&gt;</content>
</document>
<document rank="1" url="https://example.com/fake.html">
<content name="title">Fake</content><content name="FullSummary">Not trusted</content>
</document></list></nlmSearchResult>`;

const label = {
  set_id: "00653b7c-7099-487e-9a01-e89781c21323",
  purpose: ["Purpose Pain reliever/fever reducer"],
  warnings: ["Stomach bleeding warning: this product contains an NSAID. Take 1 tablet every 4 to 6 hours."],
  dosage_and_administration: ["adults: take 200 mg"],
};

const fakeFetch = (overrides = {}) => {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    if (overrides.fail) throw new Error("network down");
    if (url.startsWith("https://wsearch.nlm.nih.gov/")) {
      return { ok: true, text: async () => overrides.xml ?? medlineXml };
    }
    if (url.startsWith("https://api.fda.gov/")) {
      if (overrides.labelStatus) return { ok: false, status: overrides.labelStatus, body: null };
      return { ok: true, json: async () => ({ results: [overrides.label ?? label] }) };
    }
    throw new Error(`unexpected url ${url}`);
  };
  return { impl, calls };
};

beforeEach(() => clearKnowledgeCache());

test("search words come from English, Roman Urdu and Urdu questions", () => {
  assert.equal(healthSearchTerm("What are the warning signs of dengue fever?"), "dengue warning signs fever");
  // Roman Urdu: only the mapped health words are used, not the Urdu grammar words.
  assert.equal(healthSearchTerm("mujhe bukhar aur khansi hai"), "fever cough");
  assert.equal(healthSearchTerm("مجھے سر درد ہے"), "headache");
  assert.equal(healthSearchTerm("hello"), "hello");
  // Medicine names go to the drug label lookup, not the topic search.
  assert.equal(healthSearchTerm("Is Panadol safe if I have a dengue fever?"), "dengue fever");
  assert.equal(healthSearchTerm("how can you help?"), "");
  assert.ok(healthSearchTerm("word ".repeat(50)).length <= 120);
});

test("brand names map to the generic names on U.S. drug labels", () => {
  assert.deepEqual(medicinesIn("Can I take Panadol with Brufen?"), ["acetaminophen", "ibuprofen"]);
  assert.deepEqual(medicinesIn("is augmentin safe"), ["amoxicillin and clavulanate potassium"]);
  assert.deepEqual(medicinesIn("no medicine here"), []);
  assert.deepEqual(medicinesIn("x", ["Paracetamol", "", null]), ["acetaminophen"]);
  assert.equal(medicinesIn("panadol brufen disprin flagyl").length, 2, "at most two labels");
});

test("only https links to MedlinePlus and DailyMed are trusted", () => {
  assert.equal(isTrustedSourceUrl("https://medlineplus.gov/dengue.html"), true);
  assert.equal(isTrustedSourceUrl("https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=1"), true);
  assert.equal(isTrustedSourceUrl("http://medlineplus.gov/dengue.html"), false);
  assert.equal(isTrustedSourceUrl("https://medlineplus.gov.evil.com/"), false);
  assert.equal(isTrustedSourceUrl("javascript:alert(1)"), false);
  assert.equal(isTrustedSourceUrl("not a url"), false);
});

test("MedlinePlus results are read as plain text and untrusted links are dropped", async () => {
  const { impl, calls } = fakeFetch();
  const results = await searchMedlinePlus("dengue", { fetchImpl: impl });
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Dengue");
  assert.equal(results[0].url, "https://medlineplus.gov/dengue.html");
  assert.equal(results[0].excerpt, "Dengue is an infection caused by a virus & spread by mosquitoes.");
  assert.match(calls[0], /db=healthTopics&retmax=2&term=dengue$/);
  // Cached: a second question with the same words does not call again.
  await searchMedlinePlus("Dengue", { fetchImpl: impl });
  assert.equal(calls.length, 1);
  assert.deepEqual(await searchMedlinePlus("", { fetchImpl: impl }), []);
});

test("drug labels never carry a dose", async () => {
  assert.equal(withoutDoses("Do not use with alcohol. Take 2 tablets every 6 hours."), "Do not use with alcohol.");
  assert.equal(withoutDoses("Overdose can harm the liver. Ask a doctor."), "Ask a doctor.");
  assert.equal(withoutDoses("Use every 4 hours as needed."), "");

  const { impl, calls } = fakeFetch();
  const source = await fetchDrugLabel("ibuprofen", { fetchImpl: impl, env: {} });
  assert.equal(source.title, "Ibuprofen: U.S. drug label");
  assert.equal(source.url, `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${label.set_id}`);
  assert.match(source.excerpt, /Purpose: Pain reliever\/fever reducer/);
  assert.match(source.excerpt, /contains an NSAID/);
  assert.doesNotMatch(source.excerpt, /200 mg|tablet|every 4/);
  assert.doesNotMatch(calls[0], /api_key/);

  clearKnowledgeCache();
  await fetchDrugLabel("ibuprofen", { fetchImpl: impl, env: { OPENFDA_API_KEY: "test-key" } });
  assert.match(calls[1], /&api_key=test-key$/);

  clearKnowledgeCache();
  const bad = fakeFetch({ label: { set_id: "../evil", purpose: ["x"] } });
  assert.equal(await fetchDrugLabel("ibuprofen", { fetchImpl: bad.impl, env: {} }), null);
  const missing = fakeFetch({ labelStatus: 404 });
  assert.equal(await fetchDrugLabel("unknowncillin", { fetchImpl: missing.impl, env: {} }), null);
});

test("sources are looked up only in Medical mode and can be switched off", async () => {
  assert.deepEqual(knowledgeSources({}), ["medlineplus", "openfda"]);
  assert.deepEqual(knowledgeSources({ ASSISTANT_KNOWLEDGE_SOURCES: "none" }), []);
  assert.deepEqual(knowledgeSources({ ASSISTANT_KNOWLEDGE_SOURCES: " MedlinePlus , other" }), ["medlineplus"]);

  const { impl, calls } = fakeFetch();
  const message = "Can I take brufen for dengue?";
  assert.deepEqual(await findTrustedSources({ message, mode: "general", env: {}, fetchImpl: impl }), []);
  assert.deepEqual(
    await findTrustedSources({ message, mode: "medical", env: { ASSISTANT_KNOWLEDGE_SOURCES: "none" }, fetchImpl: impl }),
    []
  );
  assert.equal(calls.length, 0);

  const sources = await findTrustedSources({ message, mode: "medical", env: {}, fetchImpl: impl });
  assert.deepEqual(
    sources.map((source) => [source.id, source.kind, source.title]),
    [
      ["S1", "druglabel", "Ibuprofen: U.S. drug label"],
      ["S2", "medlineplus", "Dengue"],
    ]
  );

  const onlyTopics = await findTrustedSources({
    message,
    mode: "medical",
    env: { ASSISTANT_KNOWLEDGE_SOURCES: "medlineplus" },
    fetchImpl: impl,
  });
  assert.deepEqual(onlyTopics.map((source) => source.kind), ["medlineplus"]);
});

test("a failed library is skipped and the chat goes on", async () => {
  const { impl } = fakeFetch({ fail: true });
  const errors = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(
      await findTrustedSources({ message: "panadol and dengue", mode: "medical", env: {}, fetchImpl: impl }),
      []
    );
  } finally {
    console.error = errors;
  }
});

test("the prompt asks for labels and no doses; the browser gets only safe fields", async () => {
  assert.deepEqual(sourcesPrompt([]), []);
  const { impl } = fakeFetch();
  const sources = await findTrustedSources({ message: "brufen dengue", mode: "medical", env: {}, fetchImpl: impl });
  const prompt = sourcesPrompt(sources).join("\n");
  assert.match(prompt, /\[S1\]/);
  assert.match(prompt, /never make up sources/);
  assert.match(prompt, /never give a dose/);
  assert.match(prompt, /\[S2\] Dengue \(MedlinePlus/);

  const safe = safeSources([
    ...sources,
    { id: "S9", kind: "medlineplus", title: "Bad", url: "https://evil.example/" },
    { id: "X1", kind: "medlineplus", title: "Bad id", url: "https://medlineplus.gov/a.html" },
    null,
  ]);
  assert.equal(safe.length, 2);
  assert.deepEqual(Object.keys(safe[0]).sort(), ["id", "kind", "publisher", "title", "url"]);
  assert.equal(JSON.stringify(safe).includes("excerpt"), false);
  assert.deepEqual(safeSources("nope"), []);
});
