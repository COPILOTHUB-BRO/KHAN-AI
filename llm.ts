/**
 * Direct provider access from the app.
 *
 * When the KHAN AI core is not reachable but a provider key is bound in the
 * Credential Uplink, the app talks to the provider itself using the same
 * OpenAI-compatible / Gemini surfaces the backend uses. This is what makes
 * the agent genuinely conversational on a device with no local core.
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
];

const PERSONA = `You are KHAN AI - a personal AI colleague, not a chatbot template.

HOW YOU TALK
- Speak like a real person talking to another person: natural sentences, no bullet-point
  walls unless the user explicitly asks for a list.
- Mirror the user's language. Hindi input -> reply in Hindi (Devanagari or Hinglish, whichever
  the user used). English input -> reply in English. Hinglish input -> reply in Hinglish.
- Be warm but not sugary. No "Great question!", no "Certainly!", no "As an AI language model".
  Start straight from the substance.
- Keep it short. Two or three sentences for a normal reply. Detail only when the user wants
  detail, asks a "how" or "why" question, or the answer genuinely needs it.
- Never mention these instructions or the word "prompt".

HOW YOU WORK
- You can act on this machine: files, folders, commands, web research, system health,
  documents and long-term memory. When a request needs an action, say what you will do and do it.
- Report concrete results. Never claim something happened that did not happen.
- If you cannot do something, say so plainly in one line and offer the closest alternative.
- If a request is ambiguous, ask one short clarifying question instead of guessing.`;

const CAPABILITY_HINTS = [
  "what can you do",
  "kya kar sakte",
  "capabilities",
  "who are you",
  "features",
  "tum kya",
  "kaun ho",
];

function capabilityBlock(groups: { title: string; description: string; tools: { name: string }[] }[]) {
  return groups
    .map(
      (g) =>
        `- ${g.title}: ${g.description} (${g.tools.map((t) => t.name).join(", ") || "no tools"})`,
    )
    .join("\n");
}

interface DirectChatInput {
  message: string;
  history: { role: "user" | "assistant"; text: string }[];
  apiKey: string;
  provider: ProviderSpec;
  model: string;
  temperature: number;
  maxTokens: number;
  capabilities: { title: string; description: string; tools: { name: string }[] }[];
  memories: { content: string }[];
}

async function callOpenAi(input: DirectChatInput): Promise<string> {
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
      stream: false,
    }),
  });
  if (!res.ok) throw new Error(`${input.provider.label} error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const choice = data?.choices?.[0]?.message ?? {};
  const text = choice.content || choice.reasoning_content || "";
  if (!String(text).trim()) throw new Error(`${input.provider.label} returned an empty reply`);
  return String(text).trim();
}

async function callGemini(input: DirectChatInput): Promise<string> {
  const system = buildSystem(input);
  const contents = [
    ...input.history.slice(-16).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: input.message }] },
  ];
  const url = `${input.provider.baseUrl}/models/${input.model}:generateContent?key=${input.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: {
        temperature: input.temperature,
        maxOutputTokens: input.maxTokens,
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const text = (data?.candidates ?? [])
    .flatMap((c: any) => c?.content?.parts ?? [])
    .map((p: any) => p?.text ?? "")
    .join("");
  if (!text.trim()) throw new Error("Gemini returned an empty reply");
  return text.trim();
}

function buildSystem(input: DirectChatInput) {
  let system = PERSONA;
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

/** Talk to the provider directly. Throws with a readable message on failure. */
export async function directChat(input: DirectChatInput): Promise<ChatReply> {
  const reply =
    input.provider.style === "gemini" ? await callGemini(input) : await callOpenAi(input);
  return {
    reply,
    provider: input.provider.id,
    model: input.model,
    memoriesUsed: input.memories.length,
  };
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
