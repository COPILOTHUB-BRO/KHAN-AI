import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";

import { core, loadBaseUrl, probe, setBaseUrl, subscribeEvents } from "./api";
import { clearLocalKey, getLocalKey, setLocalKey } from "./credentials";
import { PROVIDERS, directChat, directTest } from "./llm";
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
  analyzeFailures: () => Promise<void>;
  adoptImprovement: (id: number) => Promise<void>;
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  startListening: (onText: (text: string) => void) => Promise<boolean>;
  setSpeechEnabled: (value: boolean) => void;
  setHandsFree: (value: boolean) => void;
  chat: (message: string) => Promise<ChatReply>;
  chatMessages: ChatMessage[];
  chatBusy: boolean;
  clearChat: () => void;
  capabilities: CapabilityGroup[];
  capabilitiesLoading: boolean;
  loadCapabilities: () => Promise<void>;
  conversationOpeners: () => Promise<{ openers: string[]; suggestions: string[] }>;
  refreshTimers: () => Promise<void>;
  createTimer: (label: string, seconds: number) => Promise<void>;
  cancelTimer: (id: string) => Promise<void>;
}

const CoreContext = createContext<CoreContextValue | null>(null);

const nowTime = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** One-line summary of tool arguments for the pilot timeline. */
const summarizeArgs = (args: any): string | undefined => {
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
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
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
  const logId = useRef(0);
  const chatId = useRef(0);
  const timelineId = useRef(0);
  const speechRef = useRef<{ pause?: () => void; stop?: () => void } | null>(null);
  const speechEnabledRef = useRef(speechEnabled);
  const handsFreeRef = useRef(handsFree);
  const speakRef = useRef<((text: string) => Promise<void>) | null>(null);
  const refreshTimersRef = useRef<(() => Promise<void>) | null>(null);

  const log = useCallback((kind: string, text: string, tone: LogTone = "info") => {
    setLogs((prev) =>
      [
        { id: `l${logId.current++}`, kind, text, time: nowTime(), tone },
        ...prev,
      ].slice(0, 200),
    );
  }, []);

  const pushTimeline = useCallback((entry: Omit<TimelineEntry, "id" | "time">) => {
    setTimeline((prev) =>
      [
        { ...entry, id: `t${timelineId.current++}`, time: nowTime() },
        ...prev,
      ].slice(0, 120),
    );
  }, []);

  const setAssistantMode = useCallback((next: AssistantMode) => {
    setAssistantModeState(next);
  }, []);

  const setHandsFree = useCallback((value: boolean) => {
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
    setProviders(prov);
    setBrain(act);
    setKeys(kys);
    setVoice(voiceStatus);
    setMode(core.mode());
    setBackendUp(core.mode() === "remote");
  }, []);

  useEffect(() => {
    (async () => {
      const url = await loadBaseUrl();
      setBase(url);
      await probe();
      setMode(core.mode());
      setBackendUp(core.mode() === "remote");
      if (core.mode() === "sim") {
        log("core", "KHAN AI core not reachable - SIM CORE is answering locally", "warn");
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
                  ? payload.output ?? payload.instruction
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
            `${payload.tool}: ${r.ok === false ? r.error ?? "failed" : "ok"}`,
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
        case "task_complete":
          setFinalAnswer(payload.summary ?? "");
          setState("idle");
          log("done", "Task completed", "success");
          pushTimeline({
            kind: "result",
            title: "Task complete",
            detail: payload.summary?.slice(0, 240),
            tone: "success",
          });
          void refresh();
          break;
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
      const audio = speechRef.current as any;
      if (audio && typeof audio.pause === "function") {
        audio.pause();
        speechRef.current = null;
      }
    } catch {
      /* ignore */
    }
    try {
      Speech.stop();
    } catch {
      /* ignore */
    }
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
      try {
        await core.setKey(name, value);
        await setLocalKey(name, value);
        log("uplink", `${name} key stored on this device`, "success");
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
        await core.clearKey(name);
        await clearLocalKey(name);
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

        // NVIDIA and the [OI]-compatible providers are tested against the
        // provider itself so the check is real even without a local core.
        const spec = PROVIDERS.find((p) => p.keyName === name);
        if (spec) {
          const localKey = await getLocalKey(name);
          if (localKey) {
            const model = String(settings[spec.modelKey] ?? spec.defaultModel);
            const res = await directTest(spec, localKey, model);
            if (res.ok) return res;
          }
          if (name === "nvidia_api_key") {
            const res: any = await core.nvidiaTest();
            return {
              ok: Boolean(res.ok),
              message: res.ok ? `ONLINE - ${res.model}` : String(res.error ?? "failed"),
            };
          }
        }
        return { ok: false, message: "Live test is available for NVIDIA, Gemini and ElevenLabs." };
      } catch (err) {
        return { ok: false, message: String(err) };
      }
    },
    [settings],
  );

  const addMemory = useCallback(
    async (content: string, category: string) => {
      try {
        await core.memoryCreate(content, category);
        log("memory", "Memory stored", "success");
        await refresh();
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refresh],
  );

  const deleteMemory = useCallback(
    async (id: number) => {
      try {
        await core.memoryDelete(id);
        log("memory", "Memory deleted", "warn");
        await refresh();
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refresh],
  );

  const searchMemories = useCallback(async (query: string) => {
    try {
      return await core.memorySearch(query);
    } catch {
      return [];
    }
  }, []);

  const analyzeFailures = useCallback(async () => {
    try {
      await core.analyzeFailures();
      log("learning", "Failure analysis complete", "success");
      await refresh();
    } catch (err) {
      log("error", String(err), "error");
    }
  }, [log, refresh]);

  const adoptImprovement = useCallback(
    async (id: number) => {
      try {
        const res: any = await core.adoptImprovement(id);
        if (res?.ok === false) log("error", String(res.error ?? "refused"), "error");
        else log("learning", "Improvement adopted", "success");
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log],
  );

  const speak = useCallback(
    async (text: string) => {
      if (!speechEnabled || !text) return;
      const engine = String(settings.tts_engine ?? "edge");
      const voiceId =
        engine === "elevenlabs"
          ? String(settings.elevenlabs_voice_id ?? "")
          : engine === "gemini"
            ? String(settings.gemini_voice_id ?? "")
            : String(settings.edge_voice ?? "");
      try {
        const url = await core.tts(text, voiceId, engine);
        if (url && Platform.OS === "web") {
          setState("speaking");
          const audio = new Audio(url);
          speechRef.current = audio;
          audio.onended = () => {
            speechRef.current = null;
            setState((s) => (s === "speaking" ? "idle" : s));
          };
          await audio.play();
          return;
        }
      } catch {
        /* fall through to the device engine */
      }
      try {
        setState("speaking");
        await Speech.speak(text, {
          rate: Number(settings.tts_rate ?? 175) / 175,
          pitch: 1,
          onDone: () => setState((s) => (s === "speaking" ? "idle" : s)),
          onStopped: () => setState((s) => (s === "speaking" ? "idle" : s)),
        });
      } catch {
        setState((s) => (s === "speaking" ? "idle" : s));
      }
    },
    [settings, speechEnabled],
  );

  const refreshTimers = useCallback(async () => {
    try {
      const rows = await core.timers();
      setTimers(rows);
    } catch {
      setTimers([]);
    }
  }, []);

  const createTimer = useCallback(
    async (label: string, seconds: number) => {
      try {
        await core.createTimer(label, seconds);
        log("timer", `Reminder set: ${label} (${seconds}s)`, "success");
        await refreshTimers();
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
        log("timer", "Reminder cancelled", "warn");
        await refreshTimers();
      } catch (err) {
        log("error", String(err), "error");
      }
    },
    [log, refreshTimers],
  );

  // Keep the event handler pointed at the latest speak / timer functions.
  useEffect(() => {
    speechEnabledRef.current = speechEnabled;
    handsFreeRef.current = handsFree;
    speakRef.current = speak;
    refreshTimersRef.current = refreshTimers;
  }, [speechEnabled, handsFree, speak, refreshTimers]);

  const startListening = useCallback(
    async (onText: (text: string) => void) => {
      const Ctor: any =
        Platform.OS === "web"
          ? (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition
          : null;
      if (!Ctor) {
        log("voice", "This device has no speech recognition - bind a cloud key for transcription", "warn");
        setListening(false);
        return false;
      }
      const recognition = new Ctor();
      recognition.lang = String(settings.stt_language ?? "en-US");
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.maxAlternatives = 1;

      const wake = String(settings.wake_word ?? "").trim().toLowerCase();
      let finalText = "";
      let handled = false;

      recognition.onresult = (event: any) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const chunk = event.results[i][0]?.transcript ?? "";
          if (event.results[i].isFinal) finalText += chunk;
          else interim += chunk;
        }
        const live = (finalText || interim).trim();
        if (!live) return;
        setLastHeard(live);
        if (handled) return;

        // In hands-free mode the wake word is required; in push-to-talk mode
        // every spoken phrase is a command.
        const needsWake = handsFreeRef.current && wake.length > 0;
        if (needsWake && !live.toLowerCase().includes(wake)) return;

        handled = true;
        finalText = "";
        onText(live);
        log("voice", `Heard: ${live}`, "success");
      };
      recognition.onerror = (event: any) => {
        const code = event?.error ?? "unknown";
        if (code !== "no-speech" && code !== "aborted") {
          log("error", `Voice error: ${code}`, "error");
        }
        if (code === "not-allowed" || code === "service-not-allowed") {
          setListening(false);
          log("voice", "Microphone permission was denied", "error");
        }
      };
      recognition.onend = () => {
        setListening(false);
        if (handsFreeRef.current) {
          // Hands-free: keep the microphone open and pick the conversation back up.
          try {
            recognition.start();
            setListening(true);
          } catch {
            setListening(false);
          }
        }
      };
      try {
        recognition.start();
        setListening(true);
        setState("listening");
        log("voice", "Listening through the device speech engine", "info");
        return true;
      } catch (err) {
        log("error", `Could not start recognition: ${String(err)}`, "error");
        setListening(false);
        return false;
      }
    },
    [log, settings.stt_language, settings.wake_word],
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

  const clearChat = useCallback(() => {
    setChatMessages([]);
    void AsyncStorage.setItem(CHAT_KEY, "[]").catch(() => undefined);
  }, []);

  // Restore the last conversation so the assistant keeps its thread.
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(CHAT_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          setChatMessages(parsed.slice(-60));
        }
      } catch {
        /* no stored conversation */
      }
    })();
  }, []);

  // Persist the conversation whenever it changes.
  useEffect(() => {
    if (!chatMessages.length) return;
    AsyncStorage.setItem(CHAT_KEY, JSON.stringify(chatMessages.slice(-60))).catch(() => undefined);
  }, [chatMessages]);

  const conversationOpeners = useCallback(async () => {
    try {
      return await core.conversationOpeners();
    } catch {
      return { openers: [], suggestions: [] };
    }
  }, []);

  /**
   * Talk to KHAN AI like a person.
   *
   * Order of preference:
   *  1. the KHAN AI core (/api/chat) - it has the full persona and memory;
   *  2. the provider directly with the key bound on this device;
   *  3. SIM CORE, which answers honestly from the deterministic rules.
   */
  const chat = useCallback(
    async (message: string): Promise<ChatReply> => {
      const text = message.trim();
      if (!text || chatBusy) {
        return { reply: "", provider: "", model: "", memoriesUsed: 0 };
      }
      setChatBusy(true);
      const stamp = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setChatMessages((prev) => [
        ...prev,
        { id: `u${chatId.current++}`, role: "user", text, time: stamp() },
      ]);

      const history = chatMessages
        .filter((m) => !m.pending)
        .map((m) => ({ role: m.role, text: m.text }));

      let reply: ChatReply | null = null;
      let failure = "";

      if (core.mode() === "remote") {
        try {
          reply = await core.chat(text);
        } catch (err) {
          failure = String(err);
        }
      }

      // The core is offline (or its chat failed) - talk to the provider
      // directly with the key that is bound on this device.
      const needsDirect = !reply || reply.provider === "offline-fallback";
      if (needsDirect) {
        const providerId = String(settings.llm_provider ?? "nvidia");
        const spec = PROVIDERS.find((p) => p.id === providerId) ?? PROVIDERS[0];
        const apiKey = await getLocalKey(spec.keyName);
        if (apiKey) {
          try {
            const groups = await core.capabilities();
            const mems = memories.slice(0, 5).map((m) => ({ content: m.content }));
            reply = await directChat({
              message: text,
              history,
              apiKey,
              provider: spec,
              model: String(settings[spec.modelKey] ?? spec.defaultModel),
              temperature: Number(settings.temperature ?? 0.3),
              maxTokens: Number(settings.max_tokens ?? 2048),
              capabilities: groups.map((g) => ({
                title: g.title,
                description: g.description,
                tools: g.tools.map((t) => ({ name: t.name })),
              })),
              memories: mems,
            });
          } catch (err) {
            failure = String(err);
          }
        }
      }

      if (!reply) {
        reply = await core.chat(text).catch(() => null);
      }

      const finalReply: ChatReply = reply ?? {
        reply: "",
        provider: "offline-fallback",
        model: "rules-v1",
        memoriesUsed: 0,
      };

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a${chatId.current++}`,
          role: "assistant",
          text: finalReply.reply || "Koi reply nahi mila. Dobara try karein.",
          time: stamp(),
          provider: finalReply.provider,
          model: finalReply.model,
        },
      ]);
      setChatBusy(false);
      if (speechEnabled && finalReply.reply) {
        void speak(finalReply.reply);
      }
      return finalReply;
    },
    [chatBusy, chatMessages, memories, settings, speak, speechEnabled],
  );

  const threat = useMemo(() => {
    if (state === "error" || logs.some((l) => l.tone === "error")) return "ELEVATED" as const;
    if (approvals.length > 0 || state === "executing") return "ACTIVE" as const;
    return "NOMINAL" as const;
  }, [state, logs, approvals.length]);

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
      wakeWord: String(settings.wake_word ?? "khan"),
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
      analyzeFailures,
      adoptImprovement,
      speak,
      stopSpeaking,
      startListening,
      setSpeechEnabled,
      setHandsFree,
      chat,
      chatMessages,
      chatBusy,
      clearChat,
      capabilities,
      capabilitiesLoading,
      loadCapabilities,
      conversationOpeners,
      refreshTimers,
      createTimer,
      cancelTimer,
    }),
    [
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
      analyzeFailures,
      adoptImprovement,
      speak,
      stopSpeaking,
      startListening,
      setSpeechEnabled,
      setHandsFree,
      chat,
      chatMessages,
      chatBusy,
      clearChat,
      capabilities,
      capabilitiesLoading,
      loadCapabilities,
      conversationOpeners,
      refreshTimers,
      createTimer,
      cancelTimer,
    ],
  );

  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

export function useCore() {
  const ctx = useContext(CoreContext);
  if (!ctx) throw new Error("useCore must be used inside CoreProvider");
  return ctx;
}
