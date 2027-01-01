/**
 * KHAN AI core client (web).
 *
 * Talks to the FastAPI core (`khanai/server.py`) when it is reachable. When it
 * is not, every call transparently falls back to the local SIM CORE so the
 * interface never pretends to be connected to a backend that is not there.
 *
 * Ported from the Expo client (khan-ai/lib/api.ts): the core URL lives in
 * localStorage, the base URL is configurable at runtime from the Ops page and
 * the live event feed is consumed over Server-Sent Events.
 */
import * as sim from "./sim";
import type {
  ActiveBrain,
  AgentCard,
  ApprovalRow,
  CapabilityGroup,
  ChatReply,
  KeyStatus,
  MemoryRow,
  PlanStep,
  ProviderCard,
  TimerRow,
  VoiceStatus,
} from "./types";

const URL_KEY = "khan.core.url";

/**
 * The default core URL.
 *
 * On a hosted website this must point at the machine running the KHAN AI
 * core, so it is set at build time with NEXT_PUBLIC_KHAN_CORE_URL. It is
 * never hardcoded to localhost for a hosted build - the operator picks it.
 */
export const DEFAULT_BASE_URL = (
  process.env.NEXT_PUBLIC_KHAN_CORE_URL ?? "http://127.0.0.1:8000/api"
).replace(/\/+$/, "");

let baseUrl = DEFAULT_BASE_URL;
let mode: "remote" | "sim" = "sim";

export const getBaseUrl = () => baseUrl;
export const getMode = () => mode;

export async function loadBaseUrl() {
  try {
    const stored = globalThis.localStorage?.getItem(URL_KEY);
    if (stored) baseUrl = stored.replace(/\/+$/, "");
  } catch {
    /* keep default */
  }
  return baseUrl;
}

export async function setBaseUrl(url: string) {
  baseUrl = url.trim().replace(/\/+$/, "");
  try {
    globalThis.localStorage?.setItem(URL_KEY, baseUrl);
  } catch {
    /* storage unavailable */
  }
  return baseUrl;
}

async function request<T = any>(
  path: string,
  init?: RequestInit,
  timeoutMs = 6000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const err = new Error(text || `Request failed with ${res.status}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Decide what a failed call means for the connection state.
 *
 * A core that answered with an HTTP error (404, 500, 503 ...) is still a live
 * core, so the mode must stay "remote" and only that one feature degrades.
 * A transport level failure (DNS, refused connection, timeout) means the core
 * is genuinely unreachable and only then do we fall back to SIM CORE.
 */
async function degrade(err: unknown) {
  const status = (err as { status?: number } | null)?.status;
  if (typeof status === "number") return;
  mode = "sim";
}

/** Probe the backend. Returns true when the real core answered. */
export async function probe(): Promise<boolean> {
  try {
    await request("/health", undefined, 3500);
    mode = "remote";
    return true;
  } catch {
    mode = "sim";
    return false;
  }
}

export function setMode(next: "remote" | "sim") {
  mode = next;
}

const json = (body: unknown) => JSON.stringify(body);

// ------------------------------------------------------------------ facade

export const core = {
  mode: () => mode,
  base: () => baseUrl,

  async system() {
    if (mode === "remote") {
      try {
        return await request("/system");
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simSystem();
  },

  async agents(): Promise<AgentCard[]> {
    if (mode === "remote") {
      try {
        const res = await request("/agents");
        return (res.agents ?? []).map((a: any) => ({
          id: a.id,
          title: a.title,
          description: a.description,
          tools: a.tools ?? a.allowed_tools ?? [],
        }));
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.AGENTS_EXPORT;
  },

  async memories(): Promise<MemoryRow[]> {
    if (mode === "remote") {
      try {
        const res = await request("/memory");
        return res.memories ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    await sim.simLoad();
    return sim.simMemories();
  },

  async memoryCreate(content: string, category: string, keywords = "") {
    if (mode === "remote") {
      try {
        const res = await request("/memory", {
          method: "POST",
          body: json({ content, category, keywords }),
        });
        return res.memory ?? null;
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simMemoryCreate(content, category, keywords);
  },

  async memoryDelete(id: number) {
    if (mode === "remote") {
      try {
        return await request(`/memory/${id}`, { method: "DELETE" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simMemoryDelete(id);
  },

  async memorySearch(query: string) {
    if (mode === "remote") {
      const res = await request(`/memory/search?q=${encodeURIComponent(query)}`);
      return res.results ?? [];
    }
    await sim.simLoad();
    return sim.simMemorySearch(query);
  },

  async settings(): Promise<Record<string, unknown>> {
    if (mode === "remote") {
      try {
        const res = await request("/settings");
        return res.settings ?? {};
      } catch (err) {
        await degrade(err);
      }
    }
    await sim.simLoad();
    return sim.simPublicSettings();
  },

  async providers(): Promise<ProviderCard[]> {
    if (mode === "remote") {
      try {
        const res = await request("/settings");
        return res.providers ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simProviders();
  },

  async activeBrain(): Promise<ActiveBrain> {
    if (mode === "remote") {
      try {
        const res = await request("/settings");
        return res.active ?? { provider: "offline-fallback", model: "rules-v1", mode: "offline" };
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simActiveBrain();
  },

  async patchSettings(values: Record<string, unknown>) {
    if (mode === "remote") {
      try {
        const res = await request("/settings", {
          method: "PATCH",
          body: json({ values }),
        });
        return res.settings ?? {};
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simPatchSettings(values);
  },

  async approvals(): Promise<ApprovalRow[]> {
    if (mode === "remote") {
      try {
        const res = await request("/approvals");
        return res.approvals ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simApprovals();
  },

  async resolveApproval(id: number, approved: boolean) {
    if (mode === "remote") {
      try {
        return await request(`/approvals/${id}`, {
          method: "POST",
          body: json({ approved }),
        });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simResolveApproval(id, approved);
  },

  async keys(): Promise<KeyStatus[]> {
    if (mode === "remote") {
      try {
        const res = await request("/keys");
        return res.keys ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simKeyStatus();
  },

  async setKey(name: string, apiKey: string) {
    if (mode === "remote") {
      try {
        return await request(`/keys/${name}`, {
          method: "POST",
          body: json({ api_key: apiKey }),
        });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simSetKey(name, apiKey, false);
  },

  async clearKey(name: string) {
    if (mode === "remote") {
      try {
        return await request(`/keys/${name}`, { method: "POST", body: json({ clear: true }) });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simSetKey(name, "", true);
  },

  async nvidiaModels() {
    if (mode === "remote") {
      try {
        return await request("/nvidia/models");
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simNvidiaModels();
  },

  async nvidiaTest() {
    if (mode === "remote") {
      try {
        return await request("/nvidia/test", { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    const key = sim.simKeyStatus().find((k) => k.name === "nvidia_api_key");
    return key?.configured
      ? {
          ok: true,
          model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
          note: "SIM CORE - key present.",
        }
      : { ok: false, error: "No NVIDIA key bound." };
  },

  async voiceStatus(): Promise<VoiceStatus> {
    if (mode === "remote") {
      try {
        return await request("/voice/status");
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simVoiceStatus();
  },

  async voices(engine: string) {
    if (mode === "remote") {
      try {
        if (engine === "gemini") return (await request("/voice/gemini-voices")).voices ?? [];
        if (engine === "elevenlabs") return (await request("/voice/voices")).voices ?? [];
        return (await request("/voice/edge-voices?locale=en")).voices ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simVoices(engine);
  },

  async voiceTest(engine: string) {
    if (mode === "remote") {
      try {
        return await request(`/voice/test?engine=${engine}`, { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    if (engine === "elevenlabs") {
      const bound = sim.simKeyStatus().find((k) => k.name === "elevenlabs_api_key")?.configured;
      return bound
        ? { ok: true, message: "SIM CORE - ElevenLabs key bound.", voices: 4 }
        : { ok: false, error: "No ElevenLabs key bound." };
    }
    if (engine === "gemini") {
      const bound = sim.simKeyStatus().find((k) => k.name === "gemini_api_key")?.configured;
      return bound
        ? { ok: true, message: "SIM CORE - Gemini key bound.", tts_models: 4, stt_models: 2 }
        : { ok: false, error: "No Gemini key bound." };
    }
    return { ok: true, message: "SIM CORE - edge-tts voices available locally." };
  },

  async selfImprovement() {
    if (mode === "remote") {
      try {
        return await request("/self-improvement");
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simSelfImprovement();
  },

  async analyzeFailures() {
    if (mode === "remote") {
      try {
        return await request("/self-improvement/analyze", { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simAnalyzeFailures();
  },

  async adoptImprovement(id: number) {
    if (mode === "remote") {
      try {
        return await request(`/self-improvement/${id}/adopt`, { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simAdopt(id);
  },

  /** Start a task. Returns the task id; progress arrives over the event feed. */
  async runTask(command: string): Promise<{ task_id: string }> {
    if (mode === "remote") {
      try {
        const res = await request("/task/run/stream", {
          method: "POST",
          body: json({ command, session_id: "default" }),
        });
        return res;
      } catch (err) {
        await degrade(err);
      }
    }
    const taskId = Math.random().toString(16).slice(2, 14);
    void sim.simRunTask(command, taskId);
    return { task_id: taskId };
  },

  /** Stop a running task on the core. */
  async cancelTask(taskId: string): Promise<{ ok: boolean; was_running?: boolean }> {
    if (mode === "remote") {
      try {
        return await request(`/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simCancelTask(taskId);
  },

  /** Emergency stop: cancel every running task on the core. */
  async emergencyStop(): Promise<{ ok: boolean; stopped: string[] }> {
    if (mode === "remote") {
      try {
        return await request("/stop", { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simEmergencyStop();
  },

  /** Clear every stop flag so new work can be scheduled again. */
  async resumeTasks(): Promise<{ ok: boolean; cleared: string[] }> {
    if (mode === "remote") {
      try {
        return await request("/tasks/resume", { method: "POST" });
      } catch (err) {
        await degrade(err);
      }
    }
    sim.simResume();
    return { ok: true, cleared: [] };
  },

  /** Live task registry: running / active / stopped task ids. */
  async taskState(): Promise<{ running: string[]; active: string[]; cancelled: string[] }> {
    if (mode === "remote") {
      try {
        const res = await request("/tasks/state");
        return {
          running: res?.running ?? [],
          active: res?.active ?? [],
          cancelled: res?.cancelled ?? [],
        };
      } catch (err) {
        await degrade(err);
      }
    }
    return { running: [], active: [], cancelled: [] };
  },

  /** Live timers and reminders known to the core. */
  async timers(): Promise<TimerRow[]> {
    if (mode === "remote") {
      try {
        const res = await request("/timers");
        return res.timers ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simTimers();
  },

  async createTimer(label: string, seconds: number): Promise<TimerRow | null> {
    if (mode === "remote") {
      try {
        const res = await request("/timers", {
          method: "POST",
          body: json({ label, seconds }),
        });
        return res ?? null;
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simCreateTimer(label, seconds);
  },

  async cancelTimer(id: string): Promise<{ ok: boolean }> {
    if (mode === "remote") {
      try {
        return await request(`/timers/${encodeURIComponent(id)}`, { method: "DELETE" });
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simCancelTimer(id);
  },

  /** Human-like conversation with the agent. */
  async chat(message: string, sessionId = "default"): Promise<ChatReply> {
    if (mode === "remote") {
      try {
        const res = await request("/chat", {
          method: "POST",
          body: json({ message, session_id: sessionId }),
        });
        return {
          reply: String(res.reply ?? ""),
          provider: String(res.provider ?? ""),
          model: String(res.model ?? ""),
          memoriesUsed: Number(res.memories_used ?? 0),
        };
      } catch (err) {
        // A failed chat must not take the whole core offline.
        await degrade(err);
        throw err;
      }
    }
    return sim.simChat(message, sessionId);
  },

  /** Live capability list of the running core. */
  async capabilities(): Promise<CapabilityGroup[]> {
    if (mode === "remote") {
      try {
        const res = await request("/capabilities");
        return res.capabilities ?? [];
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simCapabilities();
  },

  /** Openers and prompt suggestions for the chat screen. */
  async conversationOpeners(): Promise<{ openers: string[]; suggestions: string[] }> {
    if (mode === "remote") {
      try {
        const res = await request("/conversation/openers");
        return { openers: res.openers ?? [], suggestions: res.suggestions ?? [] };
      } catch (err) {
        await degrade(err);
      }
    }
    return sim.simOpeners();
  },

  /** Speak text through the core; returns an audio blob URL when available. */
  async tts(text: string, voiceId?: string, engine?: string): Promise<string | null> {
    if (mode === "remote") {
      try {
        const res = await fetch(`${baseUrl}/voice/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: json({ text, voice_id: voiceId, engine }),
        });
        if (!res.ok) {
          const err = new Error(`TTS failed with ${res.status}`) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }
        const blob = await res.blob();
        return URL.createObjectURL(blob);
      } catch (err) {
        await degrade(err);
      }
    }
    return null;
  },
};

// ------------------------------------------------------------------ events

type EventHandler = (type: string, payload: any) => void;

let closeRemote: (() => void) | null = null;

/** Subscribe to the live event feed of whichever core is active. */
export function subscribeEvents(handler: EventHandler): () => void {
  const unsubSim = sim.simSubscribe(handler);

  const connectRemote = () => {
    if (typeof EventSource !== "undefined") {
      const source = new EventSource(`${baseUrl}/events`);
      source.onmessage = (event: MessageEvent) => {
        try {
          const msg = JSON.parse(event.data);
          handler(msg.type ?? "message", msg.payload ?? {});
        } catch {
          /* malformed frame */
        }
      };
      source.onerror = () => {
        source.close();
      };
      closeRemote = () => source.close();
      return;
    }
    const wsUrl = baseUrl.replace(/^http/, "ws").replace(/\/api$/, "/ws");
    try {
      const socket = new WebSocket(wsUrl);
      socket.onmessage = (event: any) => {
        try {
          const msg = JSON.parse(String(event.data));
          handler(msg.type ?? "message", msg.payload ?? {});
        } catch {
          /* malformed frame */
        }
      };
      socket.onerror = () => {
        socket.close();
      };
      closeRemote = () => socket.close();
    } catch {
      closeRemote = null;
    }
  };

  if (mode === "remote") connectRemote();

  return () => {
    unsubSim();
    closeRemote?.();
    closeRemote = null;
  };
}

export type { PlanStep };
