"use client";

/**
 * The KHAN AI web console store.
 *
 * A single React context that owns the connection to the core, the live event
 * feed, the action timeline, the chat thread, memory, timers and the shared
 * room. Every screen of the website reads from here.
 *
 * Ported from the Expo client (khan-ai/lib/store.tsx) to the web: the voice
 * pipeline now uses the browser speech APIs instead of expo-speech.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { core, loadBaseUrl, probe, setBaseUrl, subscribeEvents } from "./core";
import { clearLocalKey, getLocalKey, listLocalKeys, maskKey, setLocalKey } from "./credentials";
import {
  CAPABILITY_HINTS,
  PROVIDERS,
  directChatStream,
  directTest,
  humanizeResult,
  type ProviderSpec,
} from "./llm";
import { detectLang, langLabel, type Lang } from "./persona";
import { guestKey, room as roomApi } from "./room";
import { speakWithBrowser, startStt, stopSpeaking as stopBrowserSpeaking } from "./speech";
import type {
  ActiveBrain,
  AgentCard,
  ApprovalRow,
  AssistantMode,
  CapabilityGroup,
  ChatMessage,
  ChatReply,
  KeyStatus,
  LogEntry,
  LogTone,
  MemoryRow,
  OrbState,
  PlanStep,
  ProviderCard,
  RoomMessage,
  RoomPresence,
  TimerRow,
  TimelineEntry,
  VoiceStatus,
} from "./types";

const CHAT_KEY = "khan.chat.v1";

interface CoreContextValue {
  mode: "remote" | "sim";
  assistantMode: AssistantMode;
  setAssistantMode: (mode: AssistantMode) => void;
  baseUrl: string;
  backendUp: boolean | null;
  system: any;
  agents: AgentCard[];
  memories: MemoryRow[];
  approvals: ApprovalRow[];
  settings: Record<string, any>;
  providers: ProviderCard[];
  brain: ActiveBrain;
  keys: KeyStatus[];
  voice: VoiceStatus | null;
  logs: LogEntry[];
  plan: PlanStep[];
  activeStep: number;
  taskId: string | null;
  state: OrbState;
  finalAnswer: string;
  busy: boolean;
  threat: "NOMINAL" | "ACTIVE" | "ELEVATED";
  speechEnabled: boolean;
  timeline: TimelineEntry[];
  timers: TimerRow[];
  taskRegistry: { running: string[]; active: string[]; cancelled: string[] };
  handsFree: boolean;
  wakeWord: string;
  listening: boolean;
  lastHeard: string;
  log: (kind: string, text: string, tone?: LogTone) => void;
  refresh: () => Promise<void>;
  connectTo: (url: string) => Promise<boolean>;
  runCommand: (command: string) => Promise<void>;
  stopTask: () => Promise<void>;
  emergencyStop: () => Promise<void>;
  resumeTasks: () => Promise<void>;
  resolveApproval: (id: number, approved: boolean) => Promise<void>;
  saveSetting: (key: string, value: unknown) => Promise<void>;
  saveKey: (name: string, value: string) => Promise<void>;
  clearKey: (name: string) => Promise<void>;
  testKey: (name: string) => Promise<{ ok: boolean; message: string }>;
  addMemory: (content: string, category: string) => Promise<void>;
  deleteMemory: (id: number) => Promise<void>;
  searchMemories: (query: string) => Promise<MemoryRow[]>;
  chat: (message: string) => Promise<ChatReply>;
  chatMessages: ChatMessage[];
  chatBusy: boolean;
  lastLang: Lang;
  clearChat: () => void;
  capabilities: CapabilityGroup[];
  capabilitiesLoading: boolean;
  loadCapabilities: () => Promise<void>;
  conversationOpeners: () => Promise<{ openers: string[]; suggestions: string[] }>;
  refreshTimers: () => Promise<void>;
  createTimer: (label: string, seconds: number) => Promise<void>;
  cancelTimer: (id: string) => Promise<void>;
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  startListening: (onText: (text: string) => void) => Promise<boolean>;
  stopListening: () => void;
  setSpeechEnabled: (value: boolean) => void;
  setHandsFree: (value: boolean) => void;
  // live room
  roomMessages: RoomMessage[];
  roomPresence: RoomPresence | null;
  roomBusy: boolean;
  roomName: string;
  guestName: string;
  setGuestName: (name: string) => void;
  loadRoom: () => Promise<void>;
  sendRoomMessage: (text: string) => Promise<void>;
}

const CoreContext = createContext<CoreContextValue | null>(null);

const nowTime = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Make sure the user never sees the internal agent protocol.
 *
 * Some providers echo `{"thought": ..., "final": ...}` back as the reply.
 * Only the human sentence is shown.
 */
const cleanReply = (text: string): string => {
  const trimmed = (text ?? "").trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object") return trimmed;
    for (const key of ["final", "answer", "reply", "text", "content"]) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  } catch {
    /* not JSON after all */
  }
  return trimmed;
};

/**
 * Pick the provider to talk to directly from the browser.
 *
 * The provider is chosen from the operator's settings, but any provider with a
 * key bound in the local vault is usable - so a bound key always wins over the
 * SIM CORE, even when no core is running.
 */
export interface ActiveProvider {
  provider: ProviderSpec;
  apiKey: string;
  model: string;
}

export const resolveProvider = (
  settings: Record<string, any>,
  preferred?: string,
): ActiveProvider | null => {
  const wanted = String(preferred ?? settings?.llm_provider ?? "").trim();
  const ordered = [
    ...PROVIDERS.filter((p) => p.id === wanted),
    ...PROVIDERS.filter((p) => p.id !== wanted),
  ];
  for (const spec of ordered) {
    const apiKey = getLocalKey(spec.keyName);
    if (!apiKey) continue;
    // A custom endpoint needs its own base URL before it can be used.
    const baseUrl =
      spec.id === "custom"
        ? String(settings?.custom_base_url ?? "").trim().replace(/\/+$/, "")
        : spec.baseUrl;
    if (!baseUrl) continue;
    const provider = { ...spec, baseUrl };
    const model =
      String(settings?.[provider.modelKey] ?? "").trim() || provider.defaultModel;
    return { provider, apiKey, model };
  }
  return null;
};

/** One-line summary of tool arguments for the pilot timeline. */const summarizeArgs = (args: any): string | undefined => {
  if (!args || typeof args !== "object") return undefined;
  const parts = Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .slice(0, 4)
    .map(([k, v]) => {
      const value = typeof v === "string" ? v : JSON.stringify(v);
      return `${k}=${String(value).slice(0, 60)}`;
    });
  return parts.length ? parts.join(" · ") : undefined;
};

/** One-line summary of a tool result for the pilot timeline. */
const summarizeResult = (result: any): string | undefined => {
  if (!result || typeof result !== "object") return undefined;
  const candidates = ["stdout", "output", "text", "content", "path", "note", "message"];
  for (const key of candidates) {
    const value = result[key];
    if (typeof value === "string" && value.trim()) return value.slice(0, 160);
  }
  const keys = Object.keys(result).filter((k) => k !== "ok" && k !== "risk");
  return keys.length ? keys.slice(0, 5).join(", ") : undefined;
};

const readStoredChat = (): ChatMessage[] => {
  try {
    const raw = globalThis.localStorage?.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeStoredChat = (messages: ChatMessage[]) => {
  try {
    globalThis.localStorage?.setItem(CHAT_KEY, JSON.stringify(messages.slice(-60)));
  } catch {
    /* storage unavailable */
  }
};

export function CoreProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<"remote" | "sim">("sim");
  const [assistantMode, setAssistantModeState] = useState<AssistantMode>("talk");
  const [baseUrl, setBase] = useState("");
  const [backendUp, setBackendUp] = useState<boolean | null>(null);
  const [system, setSystem] = useState<any>(null);
  const [agents, setAgents] = useState<AgentCard[]>([]);
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [providers, setProviders] = useState<ProviderCard[]>([]);
  const [brain, setBrain] = useState<ActiveBrain>({
    provider: "offline-fallback",
    model: "rules-v1",
    mode: "offline",
  });
  const [keys, setKeys] = useState<KeyStatus[]>([]);
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [plan, setPlan] = useState<PlanStep[]>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [state, setState] = useState<OrbState>("idle");
  const [finalAnswer, setFinalAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [speechEnabled, setSpeechEnabledState] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [lastLang, setLastLang] = useState<Lang>("english");
  const [capabilities, setCapabilities] = useState<CapabilityGroup[]>([]);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [timers, setTimers] = useState<TimerRow[]>([]);
  const [taskRegistry, setTaskRegistry] = useState<{
    running: string[];
    active: string[];
    cancelled: string[];
  }>({ running: [], active: [], cancelled: [] });
  const [handsFree, setHandsFreeState] = useState(false);
  const [listening, setListening] = useState(false);
  const [lastHeard, setLastHeard] = useState("");
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([]);
  const [roomPresence, setRoomPresence] = useState<RoomPresence | null>(null);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomName, setRoomName] = useState("Lobby");
  const [guestName, setGuestNameState] = useState("Guest");
  const logId = useRef(0);
  const chatId = useRef(0);
  const timelineId = useRef(0);
  const speechRef = useRef<HTMLAudioElement | null>(null);
  const sttSessionRef = useRef<{ stop: () => void } | null>(null);
  const speechEnabledRef = useRef(speechEnabled);
  const handsFreeRef = useRef(handsFree);
  const speakRef = useRef<((text: string) => Promise<void>) | null>(null);
  const refreshTimersRef = useRef<(() => Promise<void>) | null>(null);
  const wakeWordRef = useRef("khan");
  const settingsRef = useRef<Record<string, any>>({});

  const log = useCallback((kind: string, text: string, tone: LogTone = "info") => {
    setLogs((prev) =>
      [{ id: `l${logId.current++}`, kind, text, time: nowTime(), tone }, ...prev].slice(0, 200),
    );
  }, []);

  const pushTimeline = useCallback((entry: Omit<TimelineEntry, "id" | "time">) => {
    setTimeline((prev) =>
      [{ ...entry, id: `t${timelineId.current++}`, time: nowTime() }, ...prev].slice(0, 120),
    );
  }, []);

  const setAssistantMode = useCallback((next: AssistantMode) => {
    setAssistantModeState(next);
  }, []);

  const setHandsFree = useCallback((value: boolean) => {
    handsFreeRef.current = value;
    setHandsFreeState(value);
  }, []);

  const refresh = useCallback(async () => {
    const [sys, ags, mem, appr, cfg, prov, act, kys, voiceStatus] = await Promise.all([
      core.system(),
      core.agents(),
      core.memories(),
      core.approvals(),
      core.settings(),
      core.providers(),
      core.activeBrain(),
      core.keys(),
      core.voiceStatus().catch(() => null),
    ]);
    setSystem(sys);
    setAgents(ags);
    setMemories(mem);
    setApprovals(appr);
    setSettings(cfg);
    settingsRef.current = cfg;
    setProviders(prov);
    setBrain(act);
    setKeys(kys);
    setVoice(voiceStatus);
    // The local vault is the browser's own copy - surface it so the operator
    // can see which keys this device can use even when no core is running.
    const local = listLocalKeys();
    if (local.length) {
      const merged = kys.map((k) => {
        const hit = local.find((l) => l.name === k.name);
        if (!hit) return k;
        return {
          ...k,
          configured: true,
          masked: maskKey(hit.value),
          source: `${k.source || "core"}+browser`,
        };
      });
      setKeys(merged);
    }
    setMode(core.mode());
    setBackendUp(core.mode() === "remote");
    wakeWordRef.current = String(cfg?.wake_word ?? "khan");
  }, []);

  useEffect(() => {
    (async () => {
      const url = await loadBaseUrl();
      setBase(url);
      await probe();
      setMode(core.mode());
      setBackendUp(core.mode() === "remote");
      setChatMessages(readStoredChat());
      if (core.mode() === "sim") {
        log("core", "KHAN AI core not reachable - SIM CORE is answering in the browser", "warn");
      }
      await refresh();
    })();
  }, [refresh, log]);

  // live event feed
  useEffect(() => {
    const unsub = subscribeEvents((type, payload) => {
      switch (type) {
        case "task_started":
          setTaskId(payload.task_id);
          setPlan([]);
          setActiveStep(0);
          setFinalAnswer("");
          setState("thinking");
          setTimeline([]);
          log("task", `Task started: ${payload.request}`, "info");
          pushTimeline({
            kind: "plan",
            title: "Task received",
            detail: payload.request,
            tone: "info",
          });
          break;
        case "task_planned":
          setPlan(payload.plan?.steps ?? []);
          log("plan", `Plan: ${payload.plan?.understanding ?? ""}`, "info");
          log(
            "plan",
            (payload.plan?.steps ?? [])
              .map((s: any, i: number) => `${i + 1}. [${s.agent}] ${s.instruction}`)
              .join(" -> "),
            "info",
          );
          pushTimeline({
            kind: "plan",
            title: "Plan created",
            detail:
              payload.plan?.understanding ??
              `${(payload.plan?.steps ?? []).length} step(s) queued`,
            tone: "info",
          });
          break;
        case "task_step":
          setActiveStep(payload.index ?? 0);
          setState("executing");
          if (payload.status !== "running") {
            log(
              "step",
              `Step ${payload.index}/${payload.total} - ${payload.agent} - ${payload.instruction}`,
              payload.status === "failed" ? "error" : "info",
            );
            pushTimeline({
              kind: payload.status === "failed" ? "error" : "step",
              title: `${payload.agent?.toUpperCase?.() ?? "AGENT"} · step ${payload.index}/${payload.total}`,
              detail:
                payload.status === "failed"
                  ? (payload.output ?? payload.instruction)
                  : payload.instruction,
              tone: payload.status === "failed" ? "error" : "success",
            });
          }
          break;
        case "agent_tool":
          log("tool", `${payload.agent} -> ${payload.tool}`, "info");
          pushTimeline({
            kind: "tool",
            title: `${payload.agent?.toUpperCase?.() ?? "AGENT"} → ${payload.tool}`,
            detail: payload.thought || summarizeArgs(payload.args),
            tone: "info",
          });
          break;
        case "agent_tool_result": {
          const r = payload.result ?? {};
          log(
            "tool",
            `${payload.tool}: ${r.ok === false ? (r.error ?? "failed") : "ok"}`,
            r.ok === false ? "error" : "success",
          );
          pushTimeline({
            kind: "tool",
            title: `${payload.tool} ${r.ok === false ? "failed" : "done"}`,
            detail: r.ok === false ? r.error : summarizeResult(r),
            tone: r.ok === false ? "error" : "success",
          });
          break;
        }
        case "approval_required":
          log("approval", "Waiting for your approval", "warn");
          setApprovals((prev) => [...prev, payload.approval]);
          pushTimeline({
            kind: "approval",
            title: `Approval required · ${payload.approval?.action ?? "action"}`,
            detail: summarizeArgs(payload.approval?.arguments),
            tone: "warn",
          });
          break;
        case "task_complete": {
          const rawSummary = String(payload.summary ?? "");
          setState("idle");
          log("done", "Task completed", "success");
          pushTimeline({
            kind: "result",
            title: "Task complete",
            detail: rawSummary.slice(0, 240),
            tone: "success",
          });
          void refresh();
          // Turn the raw trace into a human sentence when a provider is bound.
          const active = resolveProvider(settingsRef.current);
          if (active) {
            const trace = String(payload.trace ?? rawSummary ?? "");
            humanizeResult(
              active.apiKey,
              active.provider,
              active.model,
              String(payload.request ?? ""),
              trace,
              detectLang(String(payload.request ?? "")),
            )
              .then((human) => {
                setFinalAnswer(human);
                pushTimeline({
                  kind: "result",
                  title: "Result",
                  detail: human,
                  tone: "success",
                });
              })
              .catch(() => setFinalAnswer(rawSummary));
          } else {
            setFinalAnswer(rawSummary);
          }
          break;
        }
        case "task_cancelled":
          setFinalAnswer("");
          setState("idle");
          log("stop", payload.summary ?? "Task stopped", "warn");
          pushTimeline({
            kind: "cancelled",
            title: "Execution stopped",
            detail: payload.summary,
            tone: "warn",
          });
          break;
        case "timer_fired":
          log("timer", payload.message ?? "Timer finished", "success");
          pushTimeline({
            kind: "result",
            title: "Reminder",
            detail: payload.message ?? payload.label,
            tone: "success",
          });
          if (speechEnabledRef.current) {
            void speakRef.current?.(payload.message ?? "Reminder finished");
          }
          void refreshTimersRef.current?.();
          break;
        case "room_message": {
          const incoming = payload as RoomMessage;
          if (!incoming?.id) break;
          setRoomMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming].slice(-80);
          });
          break;
        }
        case "task_failed":
          setState("error");
          log("error", `Task failed: ${payload.error}`, "error");
          pushTimeline({
            kind: "error",
            title: "Task failed",
            detail: payload.error,
            tone: "error",
          });
          break;
        default:
          break;
      }
    });
    return unsub;
  }, [log, pushTimeline, refresh]);

  // periodic telemetry
  useEffect(() => {
    const timer = setInterval(async () => {
      const sys = await core.system().catch(() => null);
      if (sys) setSystem(sys);
      const appr = await core.approvals().catch(() => null);
      if (appr) setApprovals(appr);
      const registry = await core.taskState().catch(() => null);
      if (registry) setTaskRegistry(registry);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const connectTo = useCallback(
    async (url: string) => {
      const next = await setBaseUrl(url);
      setBase(next);
      const up = await probe();
      setMode(core.mode());
      setBackendUp(up);
      log(
        "core",
        up
          ? `KHAN AI core connected at ${next}`
          : `No core at ${next} - SIM CORE stays in control`,
        up ? "success" : "warn",
      );
      await refresh();
      return up;
    },
    [log, refresh],
  );

  const runCommand = useCallback(
    async (command: string) => {
      const text = command.trim();
      if (!text || busy) return;
      setBusy(true);
      setState("thinking");
      setFinalAnswer("");
      log("you", text, "info");
      try {
        const res = await core.runTask(text);
        setTaskId(res.task_id);
      } catch (err) {
        setState("error");
        log("error", String(err), "error");
      } finally {
        setBusy(false);
      }
    },
    [busy, log],
  );

  const stopTask = useCallback(async () => {
    const id = taskId;
    let wasRunning = false;
    if (id) {
      try {
        const res = await core.cancelTask(id);
        wasRunning = Boolean(res?.was_running);
      } catch {
        /* the core may already be gone */
      }
    }
    setPlan([]);
    setActiveStep(0);
    setState("idle");
    setFinalAnswer("");
    log(
      "stop",
      id
        ? wasRunning
          ? "Execution stopped by operator"
          : "Nothing was running - the task had already finished"
        : "Nothing was running",
      "warn",
    );
    pushTimeline({
      kind: "cancelled",
      title: "Stopped by operator",
      detail: id
        ? wasRunning
          ? `Task ${id.slice(0, 8)} was cancelled`
          : `Task ${id.slice(0, 8)} had already finished`
        : "No active task",
      tone: "warn",
    });
  }, [log, pushTimeline, taskId]);

  /** Stop whatever KHAN AI is saying right now (barge-in). */
  const stopSpeaking = useCallback(() => {
    try {
      speechRef.current?.pause();
      speechRef.current = null;
    } catch {
      /* ignore */
    }
    stopBrowserSpeaking();
    setState((s) => (s === "speaking" ? "idle" : s));
  }, []);

  const emergencyStop = useCallback(async () => {
    try {
      const res: any = await core.emergencyStop();
      const stopped = Array.isArray(res?.stopped) ? res.stopped : [];
      stopSpeaking();
      setPlan([]);
      setActiveStep(0);
      setState("idle");
      setFinalAnswer("");
      log(
        "stop",
        stopped.length
          ? `Emergency stop - ${stopped.length} task(s) cancelled`
          : "Emergency stop pressed",
        "error",
      );
      pushTimeline({
        kind: "cancelled",
        title: "EMERGENCY STOP",
        detail: stopped.length ? `${stopped.length} task(s) cancelled` : "All tasks halted",
        tone: "error",
      });
    } catch (err) {
      log("error", String(err), "error");
    }
  }, [log, pushTimeline, stopSpeaking]);

  /** Re-arm the assistant: clear the stop flags so new work can be scheduled. */
  const resumeTasks = useCallback(async () => {
    try {
      await core.resumeTasks();
      log("core", "Assistant re-armed - new tasks can run again", "success");
      pushTimeline({
        kind: "status",
        title: "Resumed",
        detail: "Stop flags cleared. New tasks can be scheduled.",
        tone: "success",
      });
    } catch (err) {
      log("error", String(err), "error");
    }
  }, [log, pushTimeline]);

  const resolveApproval = useCallback(
    async (id: number, approved: boolean) => {
      try {
        const res: any = await core.resolveApproval(id, approved);
        setApprovals((prev) => prev.filter((a) => a.id !== id));
        log(
          "approval",
          approved ? "Approved - action executed" : "Rejected",
          approved ? "success" : "warn",
        );
        if (res?.result?.error) log("error", res.result.error, "error");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log],
  );

  const saveSetting = useCallback(
    async (key: string, value: unknown) => {
      try {
        const next = await core.patchSettings({ [key]: value });
        setSettings(next);
        log("settings", `${key} updated`, "success");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log],
  );

  const saveKey = useCallback(
    async (name: string, value: string) => {
      const trimmed = value.trim();
      try {
        // The local vault is what lets the browser talk to the provider
        // directly - the core keeps its own copy for backend runs.
        if (trimmed) setLocalKey(name, trimmed);
        else clearLocalKey(name);
        await core.setKey(name, trimmed);
        log("uplink", `${name} key stored for this browser`, "success");
        await refresh();
      } catch (err) {
        log("error", `Could not store ${name}: ${String(err)}`, "error");
      }
    },
    [log, refresh],
  );

  const clearKey = useCallback(
    async (name: string) => {
      try {
        clearLocalKey(name);
        await core.clearKey(name);
        log("uplink", `${name} key removed`, "warn");
        await refresh();
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refresh],
  );

  const testKey = useCallback(
    async (name: string) => {
      try {
        // Provider keys are tested against the real provider, from here.
        const spec = PROVIDERS.find((p) => p.keyName === name);
        if (spec) {
          const apiKey = getLocalKey(name);
          if (!apiKey) return { ok: false, message: "No key bound in this browser" };
          const model =
            String(settings?.[spec.modelKey] ?? "").trim() || spec.defaultModel;
          return await directTest(spec, apiKey, model);
        }
        if (name === "elevenlabs_api_key") {
          const res: any = await core.voiceTest("elevenlabs");
          return {
            ok: Boolean(res.ok),
            message: res.ok ? `ONLINE - ${res.voices ?? 0} voices` : String(res.error ?? "failed"),
          };
        }
        if (name === "gemini_api_key") {
          const res: any = await core.voiceTest("gemini");
          return {
            ok: Boolean(res.ok),
            message: res.ok
              ? `ONLINE - ${(res.tts_models ?? []).length} TTS / ${(res.stt_models ?? []).length} STT models`
              : String(res.error ?? "failed"),
          };
        }
        if (name === "nvidia_api_key") {
          const res: any = await core.nvidiaTest();
          return {
            ok: Boolean(res.ok),
            message: res.ok ? `ONLINE - ${res.model}` : String(res.error ?? "failed"),
          };
        }
        const entry = keys.find((k) => k.name === name);
        return {
          ok: Boolean(entry?.configured),
          message: entry?.configured
            ? "STORED - the core will use it on the next request"
            : "No key bound yet",
        };
      } catch (err) {
        return { ok: false, message: String(err) };
      }
    },
    [keys, settings],
  );

  const addMemory = useCallback(
    async (content: string, category: string) => {
      try {
        await core.memoryCreate(content, category);
        const mem = await core.memories();
        setMemories(mem);
        log("memory", `Stored memory in ${category}`, "success");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log],
  );

  const deleteMemory = useCallback(
    async (id: number) => {
      try {
        await core.memoryDelete(id);
        const mem = await core.memories();
        setMemories(mem);
        log("memory", "Memory deleted", "warn");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log],
  );

  const searchMemories = useCallback(async (query: string) => {
    try {
      return await core.memorySearch(query);
    } catch {
      return [];
    }
  }, []);

  const clearChat = useCallback(() => {
    setChatMessages([]);
    writeStoredChat([]);
  }, []);

  const chat = useCallback(
    async (message: string): Promise<ChatReply> => {
      const text = message.trim();
      if (!text) {
        return { reply: "", provider: "none", model: "none", memoriesUsed: 0 };
      }
      const userMessage: ChatMessage = {
        id: `m${chatId.current++}`,
        role: "user",
        text,
        time: nowTime(),
      };
      const next = [...chatMessages, userMessage];
      setChatMessages(next);
      writeStoredChat(next);
      setChatBusy(true);
      setState("thinking");
      setLastLang(detectLang(text));

      const history = chatMessages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .slice(-12)
        .map((m) => ({ role: m.role as "user" | "assistant", text: m.text }));

      // 1. A bound provider key: talk to it directly and stream the answer.
      const active = resolveProvider(settings);
      if (active) {
        // The capability list is only needed for "what can you do" style asks,
        // so it is fetched lazily - never on the hot path of a normal reply.
        let capList = capabilities;
        if (!capList.length && CAPABILITY_HINTS.some((h) => text.toLowerCase().includes(h))) {
          const fetched = await core.capabilities().catch(() => [] as CapabilityGroup[]);
          capList = fetched;
          setCapabilities(fetched);
        }
        const replyId = `m${chatId.current++}`;
        const placeholder: ChatMessage = {
          id: replyId,
          role: "assistant",
          text: "",
          time: nowTime(),
          provider: active.provider.id,
          model: active.model,
          pending: true,
        };
        setChatMessages([...next, placeholder]);
        writeStoredChat([...next, placeholder]);

        let streamed = "";
        let lastFlush = 0;
        const flush = (force = false) => {
          const now = Date.now();
          if (!force && now - lastFlush < 48) return;
          lastFlush = now;
          const snapshot = streamed;
          setChatMessages((prev) =>
            prev.map((m) => (m.id === replyId ? { ...m, text: snapshot } : m)),
          );
        };
        try {
          for await (const chunk of directChatStream({
            message: text,
            history,
            apiKey: active.apiKey,
            provider: active.provider,
            model: active.model,
            temperature: Number(settings.temperature ?? 0.5),
            maxTokens: Number(settings.max_tokens ?? 1024),
            capabilities: capList.map((g) => ({
              title: g.title,
              description: g.description,
              tools: g.tools.map((t) => ({ name: t.name })),
            })),
            memories: memories.slice(0, 8).map((m) => ({ content: m.content })),
            lang: detectLang(text),
          })) {
            streamed += chunk;
            flush();
          }
          flush(true);
          const finalText = cleanReply(streamed.trim());
          const finished: ChatMessage = {
            ...placeholder,
            text: finalText,
            pending: false,
          };
          setChatMessages((prev) => {
            const out = prev.map((m) => (m.id === replyId ? finished : m));
            writeStoredChat(out);
            return out;
          });
          setState("idle");
          if (speechEnabledRef.current) void speakRef.current?.(finalText);
          setChatBusy(false);
          return {
            reply: finalText,
            provider: active.provider.id,
            model: active.model,
            memoriesUsed: memories.length,
          };
        } catch (err) {
          log("error", `Direct provider call failed: ${String(err)}`, "warn");
          setChatMessages((prev) => prev.filter((m) => m.id !== replyId));
        }
      }

      // 2. The running core.
      try {
        const res = await core.chat(text);
        const reply: ChatMessage = {
          id: `m${chatId.current++}`,
          role: "assistant",
          text: cleanReply(res.reply),
          time: nowTime(),
          provider: res.provider,
          model: res.model,
        };
        const withReply = [...next, reply];
        setChatMessages(withReply);
        writeStoredChat(withReply);
        setState("idle");
        if (speechEnabledRef.current) void speakRef.current?.(reply.text);
        return res;
      } catch (err) {
        setState("error");
        log("error", String(err), "error");
        return { reply: "", provider: "error", model: "none", memoriesUsed: 0 };
      } finally {
        setChatBusy(false);
      }
    },
    [chatMessages, capabilities, log, memories, settings],
  );

  const loadCapabilities = useCallback(async () => {
    setCapabilitiesLoading(true);
    try {
      const groups = await core.capabilities();
      setCapabilities(groups);
    } catch {
      setCapabilities([]);
    } finally {
      setCapabilitiesLoading(false);
    }
  }, []);

  const conversationOpeners = useCallback(async () => {
    try {
      return await core.conversationOpeners();
    } catch {
      return { openers: [], suggestions: [] };
    }
  }, []);

  const refreshTimers = useCallback(async () => {
    try {
      const rows = await core.timers();
      setTimers(rows);
    } catch {
      /* keep the last known list */
    }
  }, []);

  const createTimer = useCallback(
    async (label: string, seconds: number) => {
      try {
        await core.createTimer(label, seconds);
        await refreshTimers();
        log("timer", `Reminder set: ${label} (${seconds}s)`, "success");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refreshTimers],
  );

  const cancelTimer = useCallback(
    async (id: string) => {
      try {
        await core.cancelTimer(id);
        await refreshTimers();
        log("timer", "Reminder cancelled", "warn");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refreshTimers],
  );

  const speak = useCallback(async (text: string) => {
    if (!text) return;
    setState("speaking");
    const url = await core.tts(text).catch(() => null);
    if (url) {
      try {
        const audio = new Audio(url);
        speechRef.current = audio;
        audio.onended = () => setState("idle");
        audio.onerror = () => {
          speakWithBrowser(text);
          setState("idle");
        };
        await audio.play();
        return;
      } catch {
        /* fall through to the browser engine */
      }
    }
    speakWithBrowser(text);
    setTimeout(() => setState((s) => (s === "speaking" ? "idle" : s)), 1200);
  }, []);

  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  useEffect(() => {
    refreshTimersRef.current = refreshTimers;
  }, [refreshTimers]);

  const stopListening = useCallback(() => {
    sttSessionRef.current?.stop();
    sttSessionRef.current = null;
    setListening(false);
  }, []);

  const startListening = useCallback(
    async (onText: (text: string) => void) => {
      stopListening();
      const session = startStt(
        (text) => {
          setLastHeard(text);
          onText(text);
        },
        {
          lang: String(settings.stt_language ?? "en-US"),
          continuous: handsFreeRef.current,
          wakeWord: handsFreeRef.current ? wakeWordRef.current : "",
        },
      );
      if (!session) {
        log("voice", "This browser has no speech recognition - use the keyboard instead", "warn");
        return false;
      }
      sttSessionRef.current = session;
      setListening(true);
      return true;
    },
    [log, settings.stt_language, stopListening],
  );

  const setSpeechEnabled = useCallback((value: boolean) => {
    speechEnabledRef.current = value;
    setSpeechEnabledState(value);
    if (!value) stopBrowserSpeaking();
  }, []);

  // --------------------------------------------------------------- room

  const loadRoom = useCallback(async () => {
    try {
      const presence = await roomApi.join(roomName, guestKey());
      setRoomPresence(presence);
      const messages = await roomApi.messages(roomName, 60);
      setRoomMessages(messages);
    } catch {
      setRoomPresence(null);
    }
  }, [roomName]);

  const sendRoomMessage = useCallback(
    async (text: string) => {
      const value = text.trim();
      if (!value || roomBusy) return;
      setRoomBusy(true);
      try {
        const res = await roomApi.send(roomName, guestName || "Guest", value, guestKey());
        if (res) {
          setRoomMessages((prev) => {
            const known = new Set(prev.map((m) => m.id));
            const add = [res.message, res.reply].filter((m) => !known.has(m.id));
            return [...prev, ...add].slice(-80);
          });
        } else {
          log("room", "The room needs a running KHAN AI core", "warn");
        }
      } catch (err) {
        log("error", String(err), "error");
      } finally {
        setRoomBusy(false);
      }
    },
    [guestName, log, roomBusy, roomName],
  );

  const setGuestName = useCallback((name: string) => {
    setGuestNameState(name);
  }, []);

  // keep presence alive while the room is open
  useEffect(() => {
    const timer = setInterval(() => {
      void roomApi.join(roomName, guestKey()).then((p) => {
        if (p) setRoomPresence(p);
      });
    }, 8000);
    return () => clearInterval(timer);
  }, [roomName]);

  const threat: "NOMINAL" | "ACTIVE" | "ELEVATED" = approvals.length
    ? "ELEVATED"
    : busy
      ? "ACTIVE"
      : "NOMINAL";

  const value = useMemo<CoreContextValue>(
    () => ({
      mode,
      assistantMode,
      setAssistantMode,
      baseUrl,
      backendUp,
      system,
      agents,
      memories,
      approvals,
      settings,
      providers,
      brain,
      keys,
      voice,
      logs,
      plan,
      activeStep,
      taskId,
      state,
      finalAnswer,
      busy,
      threat,
      speechEnabled,
      timeline,
      timers,
      taskRegistry,
      handsFree,
      wakeWord: wakeWordRef.current,
      listening,
      lastHeard,
      log,
      refresh,
      connectTo,
      runCommand,
      stopTask,
      emergencyStop,
      resumeTasks,
      resolveApproval,
      saveSetting,
      saveKey,
      clearKey,
      testKey,
      addMemory,
      deleteMemory,
      searchMemories,
      chat,
      chatMessages,
      chatBusy,
      lastLang,
      clearChat,
      capabilities,
      capabilitiesLoading,
      loadCapabilities,
      conversationOpeners,
      refreshTimers,
      createTimer,
      cancelTimer,
      speak,
      stopSpeaking,
      startListening,
      stopListening,
      setSpeechEnabled,
      setHandsFree,
      roomMessages,
      roomPresence,
      roomBusy,
      roomName,
      guestName,
      setGuestName,
      loadRoom,
      sendRoomMessage,
    }),
    [
      mode,
      assistantMode,
      baseUrl,
      backendUp,
      system,
      agents,
      memories,
      approvals,
      settings,
      providers,
      brain,
      keys,
      voice,
      logs,
      plan,
      activeStep,
      taskId,
      state,
      finalAnswer,
      busy,
      threat,
      speechEnabled,
      timeline,
      timers,
      taskRegistry,
      handsFree,
      listening,
      lastHeard,
      log,
      refresh,
      connectTo,
      runCommand,
      stopTask,
      emergencyStop,
      resumeTasks,
      resolveApproval,
      saveSetting,
      saveKey,
      clearKey,
      testKey,
      addMemory,
      deleteMemory,
      searchMemories,
      chat,
      chatMessages,
      chatBusy,
      lastLang,
      clearChat,
      capabilities,
      capabilitiesLoading,
      loadCapabilities,
      conversationOpeners,
      refreshTimers,
      createTimer,
      cancelTimer,
      speak,
      stopSpeaking,
      startListening,
      stopListening,
      setSpeechEnabled,
      setHandsFree,
      roomMessages,
      roomPresence,
      roomBusy,
      roomName,
      guestName,
      setGuestName,
      loadRoom,
      sendRoomMessage,
    ],
  );

  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

export function useCore() {
  const ctx = useContext(CoreContext);
  if (!ctx) throw new Error("useCore must be used inside <CoreProvider>");
  return ctx;
}
