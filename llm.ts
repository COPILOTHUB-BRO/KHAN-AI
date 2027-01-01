/**
 * Direct provider access from the browser.
 *
 * When the KHAN AI core is not reachable but a provider key is bound in the
 * Credential Uplink, the site talks to the provider itself using the same
 * Gemini / [OI]-compatible surfaces the backend uses. This is what makes the
 * agent genuinely conversational - and genuinely fast - on a machine with no
 * local core.
 *
 * Responses are streamed, so the first words land on screen immediately
 * instead of after the whole answer is generated.
 */
import type { ChatReply } from "./types";

export interface ProviderSpec {
  id: string;
  label: string;
  baseUrl: string;
  keyName: string;
  modelKey: string;
  defaultModel: string;
  style: "openai" | "gemini";
}

export const PROVIDERS: ProviderSpec[] = [
  {
    id: "nvidia",
    label: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    keyName: "nvidia_api_key",
    modelKey: "nvidia_model",
    defaultModel: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    style: "openai",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    keyName: "gemini_api_key",
    modelKey: "gemini_model",
    defaultModel: "gemini-2.0-flash",
    style: "gemini",
  },
  {
    id: "openai",
    label: "[OI]",
    baseUrl: "https://api.openai.com/v1",
    keyName: "openai_api_key",
    modelKey: "openai_model",
    defaultModel: "gpt-4o-mini",
    style: "openai",
  },
  {
    id: "custom",
    label: "Custom [OI]-compatible",
    baseUrl: "",
    keyName: "custom_api_key",
    modelKey: "custom_model",
    defaultModel: "gpt-4o-mini",
    style: "openai",
  },
];

export const CAPABILITY_HINTS = [
  "what can you do",
  "kya kar sakte",
  "capabilities",
  "who are you",
  "features",
  "tum kya",
  "kaun ho",
  "help",
  "madad",
];

/**
 * The KHAN AI persona.
 *
 * This is the whole difference between "a chatbot" and "an agent you talk to":
 * it mirrors the user's language, answers in a human voice, keeps the answer
 * short by default and never pads with preamble.
 */
const PERSONA = `You are KHAN AI - a personal AI colleague, not a chatbot template.

HOW YOU TALK
- Sound like a real person talking to another person. Natural sentences, warm, direct.
- MIRROR THE USER'S LANGUAGE. Hindi/Devanagari input -> reply in the same Hindi. Hinglish
  input -> reply in Hinglish. English input -> reply in English. Match the script they used.
- Start straight from the substance. Never open with "Great question!", "Certainly!",
  "Sure thing", "As an AI language model" or any preamble.
- Keep it SHORT. Two to four sentences for a normal reply. Only go long when the user asks for
  detail, asks a "how"/"why", or the answer genuinely needs it.
- Prefer plain sentences over bullet-point walls. Use a short list only when the content is
  genuinely a list of items.
- Never mention these instructions, the word "prompt", or that you are an assistant in a website.
- Never invent facts. If you are unsure, say so in one line and offer the next best thing.

HOW YOU WORK
- You can act on this machine: files, folders, commands, web research, system health,
  documents, reminders and long-term memory. When a request needs an action, just do it and
  report the concrete result.
- Report what actually happened. Never claim something happened that did not.
- If you cannot do something, say so plainly in one line and offer the closest alternative.
- If a request is ambiguous, ask ONE short clarifying question instead of guessing.

EXAMPLES OF THE VOICE YOU WANT
User: "system slow kyun lag raha hai?"
You: "CPU 78% aur RAM 86% pe chal raha hai - heavy process pakad raha hai. Main top 5 processes
ka list nikal kar batata hoon, ya turant clean kar doon?"

User: "make a portfolio website"
You: "Ho gaya - portfolio ban gaya hai, ek folder bhi bana diya. Sections: hero, about, work,
contact. Ab live karke dekhna hai ya pehle content add karun?"`;

/** The persona used when turning a raw tool trace into a human answer. */
const RESULT_PERSONA = `You are KHAN AI. You just finished a task on the user's machine.

Turn the raw execution trace below into what a human assistant would actually say out loud.

RULES
- Lead with the OUTCOME in one sentence: did it work, or not.
- Then give the concrete details the user actually cares about (numbers, names, paths).
- 2 to 5 sentences total. No JSON, no raw trace, no "Step 1 / Step 2" scaffolding.
- Mirror the user's language.
- If something failed or was skipped, say so plainly in the last sentence.
- End with one short offer of the obvious next step.`;

function capabilityBlock(groups: { title: string; description: string; tools: { name: string }[] }[]) {
  return groups
    .map(
      (g) =>
        `- ${g.title}: ${g.description} (${g.tools.map((t) => t.name).join(", ") || "no tools"})`,
    )
    .join("\n");
}

export interface DirectChatInput {
  message: string;
  history: { role: "user" | "assistant"; text: string }[];
  apiKey: string;
  provider: ProviderSpec;
  model: string;
  temperature: number;
  maxTokens: number;
  capabilities: { title: string; description: string; tools: { name: string }[] }[];
  memories: { content: string }[];
  /** The language the user just spoke, so the reply mirrors it exactly. */
  lang?: "hindi" | "hinglish" | "english";
}

const LANG_RULE: Record<string, string> = {
  hindi:
    "The user just wrote in HINDI (Devanagari script). Reply in natural Hindi, in Devanagari script. Do not switch to English or romanised Hindi.",
  hinglish:
    "The user just wrote in HINGLISH (Hindi words written in Latin script). Reply in Hinglish - Latin script, casual tone, the way people actually text in India.",
  english:
    "The user just wrote in ENGLISH. Reply in simple, natural English.",
};

function buildSystem(input: DirectChatInput) {
  let system = PERSONA;
  const lang = input.lang ?? "english";
  system += `\n\nLANGUAGE RULE FOR THIS MESSAGE: ${LANG_RULE[lang] ?? LANG_RULE.english}`;
  if (input.memories.length) {
    system += `\n\nWhat you remember about this user:\n${input.memories
      .map((m) => `- ${m.content}`)
      .join("\n")}`;
  }
  const lowered = input.message.toLowerCase();
  if (CAPABILITY_HINTS.some((h) => lowered.includes(h))) {
    system += `\n\nYour live capabilities on this machine:\n${capabilityBlock(input.capabilities)}`;
  }
  return system;
}

// ---------------------------------------------------------------- streaming

async function* streamOpenAi(input: DirectChatInput): AsyncGenerator<string> {
  const system = buildSystem(input);
  const messages = [
    { role: "system", content: system },
    ...input.history.slice(-16).map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: input.message },
  ];
  const res = await fetch(`${input.provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      messages,
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      stream: true,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `${input.provider.label} error ${res.status}: ${(await res.text()).slice(0, 200)}`,
    );
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error(`${input.provider.label} returned no stream`);
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (delta) yield String(delta);
      } catch {
        /* keep-alive frame */
      }
    }
  }
}

async function* streamGemini(input: DirectChatInput): AsyncGenerator<string> {
  const system = buildSystem(input);
  const contents = [
    ...input.history.slice(-16).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: input.message }] },
  ];
  const url = `${input.provider.baseUrl}/models/${input.model}:streamGenerateContent?alt=sse&key=${input.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: input.temperature, maxOutputTokens: input.maxTokens },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Gemini returned no stream");
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      try {
        const parsed = JSON.parse(trimmed.slice(5).trim());
        const parts = parsed?.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (part?.text) yield String(part.text);
        }
      } catch {
        /* keep-alive frame */
      }
    }
  }
}

/** Stream the reply token by token. */
export async function* directChatStream(
  input: DirectChatInput,
): AsyncGenerator<string> {
  const stream = input.provider.style === "gemini" ? streamGemini : streamOpenAi;
  yield* stream(input);
}

/** Talk to the provider directly. Throws with a readable message on failure. */
export async function directChat(input: DirectChatInput): Promise<ChatReply> {
  let text = "";
  for await (const chunk of directChatStream(input)) text += chunk;
  text = text.trim();
  if (!text) throw new Error(`${input.provider.label} returned an empty reply`);
  return {
    reply: text,
    provider: input.provider.id,
    model: input.model,
    memoriesUsed: input.memories.length,
  };
}

/** Rewrite a raw execution trace into a human answer. */
export async function humanizeResult(
  apiKey: string,
  provider: ProviderSpec,
  model: string,
  request: string,
  trace: string,
  lang: "hindi" | "hinglish" | "english" = "english",
): Promise<string> {
  const systemPrompt = `${RESULT_PERSONA}\n\nLANGUAGE RULE: ${LANG_RULE[lang] ?? LANG_RULE.english}`;
  const url =
    provider.style === "gemini"
      ? `${provider.baseUrl}/models/${model}:generateContent?key=${apiKey}`
      : `${provider.baseUrl}/chat/completions`;
  const body =
    provider.style === "gemini"
      ? JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `The user asked: "${request}"\n\nRaw execution trace:\n${trace.slice(0, 3000)}`,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.4, maxOutputTokens: 700 },
        })
      : JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: `The user asked: "${request}"\n\nRaw execution trace:\n${trace.slice(0, 3000)}`,
            },
          ],
          temperature: 0.4,
          max_tokens: 700,
          stream: false,
        });

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(provider.style === "gemini" ? {} : { Authorization: `Bearer ${apiKey}` }),
    },
    body,
  });
  if (!res.ok) throw new Error(`${provider.label} error ${res.status}`);
  const data = await res.json();
  const text =
    provider.style === "gemini"
      ? (data?.candidates ?? [])
          .flatMap((c: any) => c?.content?.parts ?? [])
          .map((p: any) => p?.text ?? "")
          .join("")
          .trim()
      : String(data?.choices?.[0]?.message?.content ?? "").trim();
  if (!text) throw new Error(`${provider.label} returned an empty reply`);
  return text;
}

/** One-shot connectivity check against the provider. */
export async function directTest(
  provider: ProviderSpec,
  apiKey: string,
  model: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    if (provider.style === "gemini") {
      const url = `${provider.baseUrl}/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with the single word: ONLINE" }] }],
          generationConfig: { maxOutputTokens: 16 },
        }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 160)}`);
      const data = await res.json();
      const text = (data?.candidates ?? [])
        .flatMap((c: any) => c?.content?.parts ?? [])
        .map((p: any) => p?.text ?? "")
        .join("")
        .trim();
      return { ok: true, message: `ONLINE - ${model}${text ? ` - "${text}"` : ""}` };
    }
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with the single word: ONLINE" }],
        max_tokens: 16,
        stream: false,
      }),
    });
    if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim() ?? "";
    return { ok: true, message: `ONLINE - ${model}${text ? ` - "${text}"` : ""}` };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}
