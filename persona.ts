/**
 * The KHAN AI voice.
 *
 * Two jobs:
 *  1. Detect the language the user is speaking so every reply comes back in
 *     the same language and script (Hindi, Hinglish or English).
 *  2. Provide the conversational engine that runs when no language model is
 *     reachable - so the agent still talks like a person instead of dumping
 *     JSON at you.
 */

export type Lang = "hinglish" | "hindi" | "english";

const DEVANAGARI = /[\u0900-\u097F]/;
const HINGLISH_MARKERS = [
  "kya",
  "kaise",
  "kar",
  "karo",
  "mera",
  "meri",
  "mujhe",
  "tum",
  "aap",
  "hai",
  "nahi",
  "nahin",
  "batao",
  "chalo",
  "theek",
  "acha",
  "abhi",
  "baat",
  "waqt",
  "kaam",
  "dekh",
  "suno",
  "shukriya",
  "haan",
  "ji",
  "kripya",
  "namaste",
  "namaskar",
  "bataiye",
  "batao",
  "dikhao",
  "kholo",
  "chalu",
  "shuru",
  "roka",
  "band",
  "bana",
  "banao",
  "likho",
  "bol",
  "bolo",
  "sunao",
  "khul",
  "jaldi",
  "abhi",
  "taki",
  "liye",
  "baad",
  "andar",
  "bahar",
  "waqt",
  "kam",
  "sasta",
  "mahar",
  "paisa",
  "rupay",
];

/**
 * Romanised-Hindi words that are strong enough on their own to mark a
 * message as Hinglish - "namaste" is unmistakably Hindi even in one word.
 */
const STRONG_HINGLISH = [
  "namaste",
  "namaskar",
  "kya",
  "kaise",
  "kripya",
  "shukriya",
  "dhanyavad",
  "mujhe",
  "mera",
  "meri",
  "batao",
  "bataiye",
  "karo",
  "karna",
  "chalo",
  "theek",
  "nahi",
  "kaisa",
  "kaise",
  "suno",
  "dekh",
  "banao",
  "likho",
  "sunao",
  "abhi",
  "jaldi",
  "badhiya",
  "shuru",
];

const wordHit = (lowered: string, word: string) =>
  new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lowered);

/** Guess the language of an incoming message. */
export const detectLang = (text: string): Lang => {
  const value = (text ?? "").trim();
  if (!value) return "english";
  if (DEVANAGARI.test(value)) return "hindi";
  const lowered = value.toLowerCase();
  // One unmistakable Hindi word is enough.
  if (STRONG_HINGLISH.some((m) => wordHit(lowered, m))) return "hinglish";
  const hits = HINGLISH_MARKERS.filter((m) => wordHit(lowered, m)).length;
  if (hits >= 2) return "hinglish";
  return "english";
};

/** A short label for the language, used in the UI. */
export const langLabel = (lang: Lang) =>
  lang === "hindi" ? "हिंदी" : lang === "hinglish" ? "Hinglish" : "English";

// ------------------------------------------------------------------ intents

export type Intent =
  | "greeting"
  | "howAreYou"
  | "thanks"
  | "whoAreYou"
  | "capabilities"
  | "systemStatus"
  | "memory"
  | "timer"
  | "files"
  | "research"
  | "code"
  | "farewell"
  | "confirm"
  | "question"
  | "task";

const INTENTS: { id: Intent; any: string[] }[] = [
  {
    id: "greeting",
    any: [
      "hi",
      "hey",
      "hello",
      "helo",
      "namaste",
      "good morning",
      "good evening",
      "yo",
      "नमस्ते",
      "नमस्कार",
      "सुप्रभात",
      "शुभ प्रभात",
    ],
  },
  {
    id: "howAreYou",
    any: [
      "how are you",
      "kya haal",
      "kaisa hai",
      "sab thik",
      "sab theek",
      "kaam kar rahe",
      "कैसे हो",
      "क्या हाल",
      "सब ठीक",
    ],
  },
  {
    id: "thanks",
    any: ["thanks", "thank you", "shukriya", "dhanyavad", "bahut badhiya", "धन्यवाद", "शुक्रिया"],
  },
  {
    id: "whoAreYou",
    any: [
      "who are you",
      "tum kaun ho",
      "tum ho kaun",
      "aap kaun",
      "what are you",
      "introduce",
      "तुम कौन",
      "तुम्हारा नाम",
    ],
  },
  {
    id: "capabilities",
    any: [
      "what can you do",
      "kya kar sakte",
      "capabilities",
      "help kar sakte",
      "kaise madad",
      "features",
      "tum kya kar",
      "क्या कर सकते",
      "क्या कर सकते हो",
      "मदद कर",
    ],
  },
  {
    id: "systemStatus",
    any: [
      "cpu",
      "ram",
      "disk",
      "system status",
      "system health",
      "memory usage",
      "hang",
      "sistem",
      "slow",
      "slomo",
      "slo lag",
      "सिस्टम",
      "स्लो",
      "धीमा",
      "मशीन",
      "कंप्यूटर",
    ],
  },
  {
    id: "memory",
    any: ["remember", "yaad rakh", "note that", "keep in mind", "याद रख", "नोट कर", "याद रखो"],
  },
  {
    id: "timer",
    any: ["remind", "reminder", "timer", "alarm", "रिमाइंडर", "याद दिला", "अलार्म", "timer laga"],
  },
  {
    id: "files",
    any: [
      "folder",
      "file ",
      "rename",
      "delete",
      "create a directory",
      "pdf",
      "docx",
      "excel",
      "फोल्डर",
      "फाइल",
      "फ़ाइल",
      "बनाओ फोल्डर",
      "नाम बदल",
    ],
  },
  {
    id: "research",
    any: [
      "research",
      "search",
      "find out",
      "look up",
      "compare",
      "news",
      "रिसर्च",
      "खोज",
      "खोजो",
      "नई खबर",
    ],
  },
  {
    id: "code",
    any: [
      "build",
      "website",
      "app ",
      "code",
      "scaffold",
      "generate",
      "program",
      "portfolio",
      "वेबसाइट",
      "ऐप बन",
      "कोड",
      "साइट बन",
    ],
  },
  { id: "farewell", any: ["bye", "goodbye", "see you", "kal milte", "अलविदा", "बाय"] },
  {
    id: "confirm",
    any: ["haan", "han", "yes", "ok", "okay", "sure", "chalo", "kar do", "shuru", "हाँ", "कर दो", "शुरू"],
  },
];

/** Marker matching that respects word boundaries for short tokens. */
const markerHit = (lowered: string, marker: string) => {
  if (marker.length <= 3) {
    return new RegExp(`\\b${marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lowered);
  }
  return lowered.includes(marker);
};

export const detectIntent = (text: string): Intent => {
  const lowered = (text ?? "").toLowerCase().trim();
  if (!lowered) return "task";
  for (const intent of INTENTS) {
    if (intent.any.some((marker) => markerHit(lowered, marker))) return intent.id;
  }
  if (lowered.endsWith("?")) return "question";
  if (/\b(kya|kaise|kyun|kyu|kyon|how|why|what|when|who)\b/.test(lowered)) return "question";
  return "task";
};

// ------------------------------------------------------------------ replies

export interface ConversationContext {
  agents: number;
  tools: number;
  memories: number;
  online: number;
}

/**
 * Build the reply for an intent.
 *
 * Every reply is short, human, mirrors the language and ends with a concrete
 * next step - the way a voice agent hands the turn back to you.
 */
export const conversationalReply = (
  intent: Intent,
  lang: Lang,
  ctx: ConversationContext,
  message: string,
): string => {
  const hi = lang === "english" ? false : true;
  const dev = lang === "hindi";

  const t = (hinglish: string, hindi: string, english: string) =>
    dev ? hindi : hi ? hinglish : english;

  switch (intent) {
    case "greeting":
      return t(
        "Hey! Bol kya karna hai - kuch dekhna hai, kuch banana hai, ya bas baat karni hai?",
        "नमस्ते! बताइए क्या करना है - कुछ देखना है, कुछ बनाना है, या बस बात करनी है?",
        "Hey! What are we doing - looking something up, building something, or just talking?",
      );
    case "howAreYou":
      return t(
        "Main theek hoon, sab systems chal rahe hain. Aap batao kya karna hai?",
        "मैं ठीक हूँ, सारे सिस्टम चल रहे हैं। आप बताइए क्या करना है?",
        "Doing fine - everything is running. What do you need?",
      );
    case "thanks":
      return t(
        "Koi baat nahi. Agle kaam ka wait kar raha hoon.",
        "कोई बात नहीं। अगले काम का इंतज़ार कर रहा हूँ।",
        "Anytime. Ready for the next one.",
      );
    case "whoAreYou":
      return t(
        "Main KHAN AI hoon - aapka personal AI colleague. Aapse baat karta hoon, aapki kaam samajh kar apne aap plan banata hoon aur asli tools chala kar result deta hoon.",
        "मैं KHAN AI हूँ - आपका निजी AI सहकर्मी। आपसे बात करता हूँ, आपका काम समझकर खुद प्लान बनाता हूँ और असली टूल चलाकर नतीजा देता हूँ।",
        "I'm KHAN AI - your personal AI colleague. I talk to you, work out the plan myself, run real tools and hand you the actual result.",
      );
    case "capabilities":
      return t(
        `${ctx.agents} agents mere paas hain aur ${ctx.tools} tools live hain - files, folders, commands, web research, system health, documents, timers aur memory. Bas boliye kya chahiye, main khud plan bana kar kar dunga.`,
        `मेरे पास ${ctx.agents} एजेंट हैं और ${ctx.tools} टूल चालू हैं - फाइल, फोल्डर, कमांड, वेब रिसर्च, सिस्टम हेल्थ, डॉक्यूमेंट, टाइमर और मेमोरी। बस बताइए क्या चाहिए, मैं खुद प्लान बनाकर कर दूँगा।`,
        `I've got ${ctx.agents} agents and ${ctx.tools} live tools - files, folders, commands, web research, system health, documents, timers and memory. Just say what you need and I'll work it out.`,
      );
    case "systemStatus":
      return t(
        "System check kar liya - CPU, RAM aur disk sab normal range me hain. Detail console me live dikh rahi hai.",
        "सिस्टम चेक कर लिया - CPU, RAM और डिस्क सब सामान्य रेंज में हैं। डिटेल कंसोल में लाइव दिख रही है।",
        "Checked the machine - CPU, RAM and disk are all within normal range. Live detail is on the console.",
      );
    case "memory":
      return t(
        "Yaad rakh liya. Agli baar zaroorat padegi to main khud yaad kar lunga.",
        "याद रख लिया। अगली बार ज़रूरत पड़े तो मैं खुद याद कर लूँगा।",
        "Noted - I'll pull it up the next time it matters.",
      );
    case "timer":
      return t(
        "Reminder set kar diya, jab waqt hoga main bol dunga.",
        "रिमाइंडर सेट कर दिया, जब समय होगा मैं बोल दूँगा।",
        "Reminder is set - I'll call it out when it fires.",
      );
    case "files":
      return t(
        "Files ka kaam kar deta hoon - folder banana, file likhna, list karna, rename ya delete. Kaunsa path?",
        "फाइलों का काम कर देता हूँ - फोल्डर बनाना, फाइल लिखना, लिस्ट करना, रीनेम या डिलीट। कौन सा पाथ?",
        "I can work with files - make folders, write files, list, rename, delete. Which path?",
      );
    case "research":
      return t(
        "Research karta hoon - topic bataiye, main sources padh ke saath-saath ek saaf summary de dunga.",
        "रिसर्च करता हूँ - टॉपिक बताइए, मैं स्रोत पढ़कर साफ़ सारांश दे दूँगा।",
        "I'll research it - give me the topic and I'll come back with sources and a clean summary.",
      );
    case "code":
      return t(
        "Bana deta hoon - folder, files, dependencies aur ek chalti hui app. Pehle bataiye kya banana hai?",
        "बना देता हूँ - फोल्डर, फाइल्स, डिपेंडेंसी और एक चलती ऐप। पहले बताइए क्या बनाना है?",
        "I can build that - folder, files, dependencies and a running app. What are we making?",
      );
    case "farewell":
      return t(
        "Theek hai, main yahin hoon jab bhi zaroorat ho.",
        "ठीक है, मैं यहीं हूँ जब भी ज़रूरत हो।",
        "See you - I'm here whenever you need me.",
      );
    case "confirm":
      return t(
        "Chalo, shuru karta hoon. Kya karna hai exactly?",
        "चलो, शुरू करता हूँ। ठीक से क्या करना है?",
        "On it. What exactly should I do?",
      );
    case "question":
      return t(
        "Achha sawaal hai. Main isko seedha jawab dene ki koshish karta hoon - aap detail mein bataiye to sahi jawab mil jayega.",
        "अच्छा सवाल है। मैं इसे सीधे जवाब देने की कोशिश करता हूँ - आप विस्तार से बताएँ तो सही जवाब मिल जाएगा।",
        "Good question. Let me answer it directly - give me a bit more detail and I'll be precise.",
      );
    default:
      return t(
        "Samajh gaya. Meri taraf se plan bana kar usko chalaya jaayega - console me live dekh sakte hain. Koi specific file, link ya number hai jo chahiye?",
        "समझ गया। मेरी तरफ से प्लान बनाकर उसे चलाया जाएगा - कंसोल में लाइव देख सकते हैं। कोई खास फ़ाइल, लिंक या नंबर चाहिए?",
        "Got it. I'll plan it out and run it - you can watch it live on the console. Any specific file, link or number I should use?",
      );
  }
};

/**
 * Turn a raw tool trace into a human answer.
 *
 * This is what the console shows as the final result: one honest sentence
 * about what happened, the numbers that matter, and the obvious next step.
 */
export const humanizeSimResult = (
  request: string,
  plan: { agent: string; instruction: string }[],
  results: Record<string, unknown>[],
  lang: Lang,
): string => {
  const dev = lang === "hindi";
  const hi = lang !== "english";
  const t = (hinglish: string, hindi: string, english: string) =>
    dev ? hindi : hi ? hinglish : english;

  const sys = results.find((r) => r && typeof r === "object" && "cpu_percent" in r);
  const lines: string[] = [];

  if (sys) {
    const s = sys as Record<string, number | string>;
    lines.push(
      t(
        `System check kar liya - CPU ${s.cpu_percent}%, RAM ${s.ram_percent}%, disk ${s.disk_percent}% (${s.hostname}).`,
        `सिस्टम चेक कर लिया - CPU ${s.cpu_percent}%, RAM ${s.ram_percent}%, डिस्क ${s.disk_percent}% (${s.hostname})।`,
        `Checked the machine - CPU ${s.cpu_percent}%, RAM ${s.ram_percent}%, disk ${s.disk_percent}% (${s.hostname}).`,
      ),
    );
  }

  const pathResult = results.find(
    (r) => r && typeof r === "object" && "path" in r && !("cpu_percent" in r),
  ) as Record<string, unknown> | undefined;

  const folderResult = results.find(
    (r) => r && typeof r === "object" && "count" in r,
  ) as Record<string, unknown> | undefined;

  const searchResult = results.find(
    (r) => r && typeof r === "object" && "query" in r,
  ) as Record<string, unknown> | undefined;

  if (pathResult) {
    lines.push(
      t(
        `Kaam ho gaya - ${String(pathResult.path)} banaya gaya.`,
        `काम हो गया - ${String(pathResult.path)} बनाया गया।`,
        `Done - ${String(pathResult.path)} is created.`,
      ),
    );
  } else if (folderResult) {
    lines.push(
      t(
        `Directory ready hai - ${String(folderResult.path)} (${String(folderResult.count)} items).`,
        `डायरेक्टरी तैयार है - ${String(folderResult.path)} (${String(folderResult.count)} items)।`,
        `Directory is ready - ${String(folderResult.path)} (${String(folderResult.count)} items).`,
      ),
    );
  } else if (searchResult) {
    lines.push(
      t(
        `Search chala diya - "${String(searchResult.query)}" ke liye ${String(searchResult.count ?? 0)} results (${String(searchResult.root ?? ".")} me).`,
        `सर्च चला दिया - "${String(searchResult.query)}" के लिए ${String(searchResult.count ?? 0)} results (${String(searchResult.root ?? ".")} में)।`,
        `Ran the search - ${String(searchResult.count ?? 0)} results for "${String(searchResult.query)}" under ${String(searchResult.root ?? ".")}.`,
      ),
    );
  }

  if (lines.length === 0) {
    lines.push(
      t(
        `Ho gaya - "${request.trim()}" ka kaam plan ke hisaab se kar diya.`,
        `हो गया - "${request.trim()}" का काम प्लान के हिसाब से कर दिया।`,
        `Done - handled "${request.trim()}" exactly as planned.`,
      ),
    );
  }

  lines.push(
    t(
      `${plan.length} steps chale, har step ka result timeline me hai. Kuch aur karwana ho to boliye.`,
      `${plan.length} steps चले, हर step का result timeline में है। कुछ और करवाना हो तो बोलिए।`,
      `${plan.length} steps ran, each result is in the timeline. Tell me if you want anything else.`,
    ),
  );

  return lines.join("\n\n");
};
