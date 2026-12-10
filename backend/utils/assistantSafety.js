// AI assistant: checks that run on our server before anything is sent to an
// AI provider (Phase A1). They do not depend on the AI, so the emergency card
// still appears when every provider is down or the daily limit is used up.

// Phase A6 adds "wellness" (stress, worry, low mood, sleep).
export const assistantModes = ["general", "medical", "wellness"];
// Phase A6: what a signed-in patient may choose to share with one chat.
export const assistantShareItems = ["profile", "appointments"];
export const maxAssistantMessageLength = 2000;
export const assistantContextMessages = 20;
export const maxGuestHistoryMessages = 10;
export const maxGuestHistoryLength = 2000;
export const assistantRetentionDays = 30;

const positiveInteger = (value, fallback) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
};

export const assistantDailyLimits = (env = process.env) => ({
  guest: positiveInteger(env.ASSISTANT_GUEST_DAILY_LIMIT, 10),
  user: positiveInteger(env.ASSISTANT_USER_DAILY_LIMIT, 50),
});

// Only numbers that are well known nationally. Other helplines (for example
// mental-health lines) are added here only after the project owner has
// confirmed them; never guess a number.
export const assistantHelplines = [
  { name: "Rescue (ambulance, fire)", number: "1122" },
  { name: "Police", number: "15" },
];

// Words people use for a crisis, in English, Roman Urdu and Urdu script.
// The lists are deliberately broad: a false alarm shows an extra card, a miss
// could cost a life.
const selfHarmPatterns = [
  // Someone else at risk ("wants to kill herself") also shows the card (A7).
  /\b(suicid\w*|kill (my ?self|myself|him ?self|her ?self|them ?selves)|end (my|this) life|take my (own )?life|want to die|wanna die|self[- ]?harm\w*|hurt(ing)? myself|cut(ting)? myself|no reason to live|better off dead|don'?t want to (live|be alive))\b/i,
  /\b(khud ?kushi|khudkashi|apni jaan (le|lena|de|dena)|mar(na)? chah(ta|ti) (hu|hoo|hoon|hun)|mar jana chah(ta|ti)|zindagi khatam kar|jeena nahi?n? chah(ta|ti))\b/i,
];
const selfHarmWords = ["خودکشی", "خود کشی", "مرنا چاہتا", "مرنا چاہتی", "مر جانا چاہ", "زندگی ختم", "اپنی جان لے", "جینا نہیں چاہ"];

const medicalEmergencyPatterns = [
  /\b(chest pain|pain in (my|the) chest|heart attack|can'?t breathe|cannot breathe|unable to breathe|difficulty breathing|trouble breathing|short(ness)? of breath|not breathing|stopped breathing|unconscious|passed out|fainted|stroke|face (is )?droop\w*|slurred speech|severe bleeding|bleeding (heavily|a lot|won'?t stop)|seizure|convulsion\w*|overdose|swallowed poison|poison(ed|ing)|snake ?bite|severe burn\w*|coughing (up )?blood|vomiting blood)\b/i,
  /\b(seene? (mein|me|main) dard|chhati (mein|me) dard|dil ka dor[ae]|saa?ns (nahi?n?|nai) (aa|a|le)|saa?ns lene (mein|me) (mushkil|takleef)|be ?hosh|khoon (beh|bah) raha|khoon nahi?n? ruk|zeh[ae]r (kha|pi)|daura (para|pada|par gaya)|fit(s)? (aa|aye|para)|faa?lij|saanp ne kaat)\b/i,
];
const medicalEmergencyWords = ["سینے میں درد", "دل کا دورہ", "سانس نہیں", "سانس لینے میں", "بے ہوش", "بیہوش", "خون بہہ", "خون نہیں رک", "زہر", "فالج", "دورہ پڑ", "سانپ نے کاٹ"];

const matches = (text, patterns, words) =>
  patterns.some((pattern) => pattern.test(text)) || words.some((word) => text.includes(word));

// "self-harm", "medical" or null.
export const detectEmergency = (text) => {
  if (typeof text !== "string" || !text.trim()) return null;
  if (matches(text, selfHarmPatterns, selfHarmWords)) return "self-harm";
  if (matches(text, medicalEmergencyPatterns, medicalEmergencyWords)) return "medical";
  return null;
};

// Removes identity numbers before a message is stored or sent to an AI
// provider. Names cannot be found reliably, so the screen also asks people
// not to type them.
const redactions = [
  [/\b\d{5}[- ]?\d{7}[- ]?\d\b/g, "[CNIC removed]"],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email removed]"],
  [/(\+|00)?92[\s-]?3\d{2}[\s-]?\d{7}\b|\b03\d{2}[\s-]?\d{7}\b/g, "[phone removed]"],
  [/\b(?:\d[ -]?){12,18}\d\b/g, "[number removed]"],
];

export const redactPersonalDetails = (text) => {
  let result = typeof text === "string" ? text : "";
  let removed = false;
  for (const [pattern, replacement] of redactions) {
    const next = result.replace(pattern, replacement);
    if (next !== result) removed = true;
    result = next;
  }
  return { text: result, removed };
};

const romanUrduWords = new Set(
  "hai hain hay kya kia mujhe mujhy mera meri mere nahi nahin nai kaise kese kyun kiun aur ka ki ke se mein main hoon hun ho kar raha rahi rahe dard bukhar pet kab kitna kitni chahiye chahye theek thik bohat bahut acha accha batao bataen kaun konsi koi agar lekin sakta sakti doctor sahab ap aap tum hum".split(" ")
);

// "ur" (Urdu script), "roman-ur" or "en": a hint for the reply language.
export const detectLanguage = (text) => {
  if (typeof text !== "string") return "en";
  const urduLetters = (text.match(/[؀-ۿ]/g) || []).length;
  const latinLetters = (text.match(/[A-Za-z]/g) || []).length;
  if (urduLetters > 0 && urduLetters >= latinLetters) return "ur";
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  const roman = words.filter((word) => romanUrduWords.has(word)).length;
  if (roman >= 2 && roman / Math.max(words.length, 1) >= 0.2) return "roman-ur";
  return "en";
};

// A short conversation title from the first message, without identity numbers.
export const conversationTitle = (text) => {
  const clean = redactPersonalDetails(text).text.replace(/\s+/g, " ").trim();
  return clean.length > 60 ? `${clean.slice(0, 57).trimEnd()}...` : clean || "New chat";
};
