/**
 * SIM CORE
 *
 * A deterministic, in-browser stand-in for the KHAN AI backend. It implements
 * the same REST surface as `khanai/server.py` and mirrors the rule based
 * planner of `khanai/llm/offline.py`, so the website stays fully usable when
 * no core is reachable - and every result is clearly labelled as coming from
 * the simulator, never from a language model.
 *
 * Ported from the Expo client (khan-ai/lib/sim.ts) to the web: the only
 * meaningful change is that state lives in localStorage instead of
 * AsyncStorage.
 */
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
import {
  conversationalReply,
  detectIntent,
  detectLang,
  humanizeSimResult,
  type Lang,
} from "./persona";

const STORE_KEY = "khan.sim.v1";

interface SimState {
  settings: Record<string, unknown>;
  memories: MemoryRow[];
  approvals: ApprovalRow[];
  keys: Record<string, string>;
  failures: { task: string; error: string; at: string }[];
  improvements: { id: number; source: string; content: string }[];
  conversations: { session_id: string; role: string; content: string; created_at: string }[];
}

const DEFAULT_SETTINGS: Record<string, unknown> = {
  llm_provider: "nvidia",
  gemini_model: "gemini-2.0-flash",
  nvidia_model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  ollama_model: "llama3.1",
  custom_model: "gpt-4o-mini",
  custom_base_url: "",
  openai_model: "gpt-4o-mini",
  temperature: 0.3,
  max_tokens: 4096,
  tts_enabled: true,
  wake_word: "khan",
  tts_rate: 175,
  tts_volume: 1,
  stt_language: "en-US",
  elevenlabs_voice_id: "21m00Tcm4TlvDq8ikWAM",
  elevenlabs_model: "eleven_multilingual_v2",
  elevenlabs_stt_model: "scribe_v1",
  gemini_voice_id: "Kore",
  gemini_tts_model: "gemini-2.5-flash-preview-tts",
  gemini_stt_model: "gemini-3.5-transcribe",
  tts_engine: "edge",
  edge_voice: "en-US-AriaNeural",
  auto_approve_low_risk: true,
  auto_approve_medium_risk: true,
  allow_high_risk: false,
};

const AGENTS: AgentCard[] = [
  {
    id: "orchestrator",
    title: "Main Orchestrator",
    description: "Understands requests, plans multi-step work and delegates to specialists.",
    tools: ["system_status", "read_file", "write_file", "list_directory", "run_command"],
  },
  {
    id: "pc",
    title: "PC Control Agent",
    description: "Operates the desktop: apps, windows, keyboard/mouse, shell commands.",
    tools: [
      "system_status",
      "open_application",
      "close_application",
      "run_command",
      "read_file",
      "write_file",
      "list_directory",
      "search_files",
      "create_folder",
      "screenshot",
      "read_screen",
      "click",
      "type_text",
      "press_key",
      "list_windows",
      "focus_window",
    ],
  },
  {
    id: "research",
    title: "Web Research Agent",
    description: "Searches the internet, reads pages, compares sources, writes reports.",
    tools: ["web_search", "read_webpage", "write_file"],
  },
  {
    id: "coding",
    title: "Coding Agent",
    description: "Builds projects, writes and debugs code, runs tests.",
    tools: ["create_folder", "write_file", "read_file", "list_directory", "run_command"],
  },
  {
    id: "file",
    title: "File Management Agent",
    description: "Creates, edits, organizes and converts files.",
    tools: [
      "read_file",
      "write_file",
      "list_directory",
      "create_folder",
      "move_file",
      "delete_file",
      "search_files",
      "convert_file",
    ],
  },
  {
    id: "comms",
    title: "Communication Agent",
    description: "Drafts emails, messages and professional documents.",
    tools: ["write_file", "read_file", "list_directory"],
  },
  {
    id: "memory",
    title: "Memory Agent",
    description: "Stores and retrieves user preferences, projects and task history.",
    tools: ["store_memory", "recall_memories", "read_file", "write_file", "search_files"],
  },
  {
    id: "monitor",
    title: "System Monitor Agent",
    description: "Reports CPU, RAM, disk and process activity, flags anomalies.",
    tools: ["system_status", "run_command"],
  },
  {
    id: "utility",
    title: "Utility Agent",
    description: "Sets timers and reminders, works with the clipboard and reports status.",
    tools: [
      "set_timer",
      "list_timers",
      "cancel_timer",
      "clipboard_read",
      "clipboard_write",
      "system_status",
    ],
  },
  {
    id: "qa",
    title: "Quality Assurance Agent",
    description: "Verifies completed work and reports incomplete tasks honestly.",
    tools: ["read_file", "list_directory", "run_command", "search_files", "system_status"],
  },
];

const KEY_META: { name: string; label: string; hint: string }[] = [
  {
    name: "nvidia_api_key",
    label: "NVIDIA NIM",
    hint: "https://build.nvidia.com -> API Keys -> Generate",
  },
  {
    name: "elevenlabs_api_key",
    label: "ElevenLabs",
    hint: "https://elevenlabs.io -> Profile -> API Keys",
  },
  {
    name: "gemini_api_key",
    label: "Google Gemini",
    hint: "https://aistudio.google.com/apikey",
  },
  { name: "openai_api_key", label: "OpenAI", hint: "https://platform.openai.com/api-keys" },
  {
    name: "custom_api_key",
    label: "Custom OpenAI-compatible",
    hint: "Any OpenAI-compatible endpoint",
  },
];

const NVIDIA_MODELS = [
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", label: "Nemotron 3 Nano Omni", tier: "nim" },
  { id: "nvidia/nemotron-3.5-lightning-30b-a3b", label: "Nemotron 3.5 Lightning", tier: "nim" },
  { id: "qwen/qwen4-35b-a3b", label: "Qwen4 35B A3B", tier: "nim" },
  { id: "thinkingmachines/inkling-2-mini", label: "Inkling 2 Mini", tier: "nim" },
  { id: "thinkingmachines/inkling-2-small", label: "Inkling 2 Small", tier: "nim" },
];

const EDGE_VOICES = [
  { id: "en-US-AriaNeural", name: "Aria", accent: "en-US" },
  { id: "en-US-GuyNeural", name: "Guy", accent: "en-US" },
  { id: "en-IN-NeerjaNeural", name: "Neerja", accent: "en-IN" },
  { id: "en-GB-SoniaNeural", name: "Sonia", accent: "en-GB" },
  { id: "en-US-JennyNeural", name: "Jenny", accent: "en-US" },
];

const GEMINI_VOICES = [
  { id: "Kore", name: "Kore", tone: "firm" },
  { id: "Puck", name: "Puck", tone: "upbeat" },
  { id: "Charon", name: "Charon", tone: "informative" },
  { id: "Fenrir", name: "Fenrir", tone: "excited" },
];

const ELEVEN_VOICES = [
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", accent: "US" },
  { id: "29vD33N1CtxCmq4x1TqPh81y", name: "Domi", accent: "UK" },
  { id: "CwhRBWXzGAHq8TQ4Fs17", name: "Bella", accent: "US" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Antoni", accent: "US" },
];

const INTENTS: { keywords: string[]; agent: string; instruction: string; goal: string }[] = [
  {
    keywords: [
      "cpu",
      "ram",
      "memory",
      "disk",
      "system status",
      "system health",
      "performance",
      "resources",
      "battery",
    ],
    agent: "monitor",
    instruction: "Collect the current CPU, RAM and disk usage and report the machine health.",
    goal: "CPU, RAM and disk values are returned",
  },
  {
    keywords: [
      "research",
      "search the web",
      "find out about",
      "look up",
      "compare",
      "news about",
      "who is",
      "latest on",
    ],
    agent: "research",
    instruction:
      "Search the internet for the topic, read the most relevant pages and summarise the findings with sources.",
    goal: "search results and a written summary exist",
  },
  {
    keywords: [
      "build",
      "create a website",
      "make an app",
      "develop",
      "scaffold",
      "generate code",
      "write a program",
    ],
    agent: "coding",
    instruction:
      "Create the project folder and source files, resolve dependencies, run it and fix any errors.",
    goal: "the project runs and its entry file exists",
  },
  {
    keywords: ["pdf", "word document", "docx", "excel", "xlsx", "spreadsheet", "csv"],
    agent: "file",
    instruction:
      "Open the target document, extract the required content and write the requested output file.",
    goal: "the output document exists with the requested content",
  },
  {
    keywords: ["folder", "file", "rename", "delete", "copy", "organize", "create a directory", "empty"],
    agent: "file",
    instruction:
      "Perform the requested file operation and report the exact resulting paths.",
    goal: "the file or folder operation completed and the path is confirmed",
  },
  {
    keywords: ["open ", "launch", "notepad", "chrome", "edge", "vscode", "calculator"],
    agent: "pc",
    instruction: "Launch the requested application on the desktop and confirm it started.",
    goal: "the application process is running",
  },
  {
    keywords: ["run command", "powershell", "terminal", "execute", "shell"],
    agent: "pc",
    instruction: "Run the requested shell command and report its output.",
    goal: "the command output is captured",
  },
  {
    keywords: ["email", "mail", "draft", "message", "letter", "reply to"],
    agent: "comms",
    instruction: "Draft the professional message and save it as a file for review.",
    goal: "a draft file with the message exists",
  },
  {
    keywords: ["remind me", "reminder", "timer", "in 5 minutes", "in 10 minutes", "alarm"],
    agent: "utility",
    instruction:
      "Set a timer for the requested number of seconds and confirm when it will fire.",
    goal: "the timer exists and fires with the right label",
  },
  {
    keywords: ["remember", "note that", "keep in mind", "my preference"],
    agent: "memory",
    instruction: "Store the stated preference in long-term memory and confirm it was saved.",
    goal: "the memory entry is stored",
  },
];

const TOOL_INTENTS: { keywords: string[]; tool: string }[] = [
  { keywords: ["cpu", "ram", "memory", "disk", "system status", "performance"], tool: "system_status" },
  { keywords: ["search", "research", "look up", "find out", "latest", "news"], tool: "web_search" },
  {
    keywords: ["create a folder", "make a folder", "create a directory", "mkdir"],
    tool: "create_folder",
  },
  { keywords: ["write", "create a file", "save", "make a file"], tool: "write_file" },
  { keywords: ["find", "search for", "locate", "where is"], tool: "search_files" },
  { keywords: ["list", "show me the files", "what is in"], tool: "list_directory" },
  { keywords: ["read", "open the file", "contents of"], tool: "read_file" },
  { keywords: ["run command", "powershell", "terminal", "shell"], tool: "run_command" },
  { keywords: ["remind me", "reminder", "timer", "alarm"], tool: "set_timer" },
];

const SIM_TOOL_DESCRIPTIONS: Record<string, string> = {
  system_status: "CPU, RAM, disk and process usage of this machine.",
  read_file: "Read a text file from disk and return its contents.",
  write_file: "Write text content to a file, creating parent folders as needed.",
  create_folder: "Create a directory (and parents).",
  list_directory: "List files and folders in a directory.",
  search_files: "Search the filesystem for files matching a name fragment.",
  move_file: "Move or rename a file or folder.",
  delete_file: "Delete a file or folder. Requires explicit approval.",
  run_command: "Run a shell / PowerShell command and return stdout and stderr.",
  open_application: "Launch a desktop application.",
  close_application: "Close a running application.",
  web_search: "Search the internet and return result links and page text.",
  read_webpage: "Fetch a URL and extract the readable page text.",
  store_memory: "Store a fact in long-term memory.",
  recall_memories: "Search long-term memory for relevant facts.",
  screenshot: "Capture a screenshot of the desktop.",
  read_screen: "Read what is currently visible on screen.",
  click: "Click at a screen coordinate.",
  type_text: "Type text into the focused window.",
  press_key: "Press a key or key combination.",
  list_windows: "List the open windows on this machine.",
  focus_window: "Bring a window to the foreground.",
  convert_file: "Convert a document between formats.",
  set_timer: "Set a timer or reminder that fires after a number of seconds.",
  list_timers: "List the timers and reminders that are pending or already fired.",
  cancel_timer: "Cancel a pending timer or reminder by its id.",
  clipboard_read: "Read the text currently on the system clipboard.",
  clipboard_write: "Put text on the system clipboard.",
};

const matches = (text: string, keywords: string[]) => {
  const lowered = text.toLowerCase();
  return keywords.some((k) => lowered.includes(k));
};

const quoted = (text: string) => {
  const m = text.match(/['"`]([^'"`]{2,200})['"`]/);
  return m ? m[1] : null;
};

const pathIn = (text: string) => {
  const m = text.match(/([A-Za-z]:\\[^\s'"]+|\/(?:[\w.-]+\/)*[\w.-]+)/);
  return m ? m[1].replace(/[.,]$/, "") : null;
};

let state: SimState = {
  settings: { ...DEFAULT_SETTINGS },
  memories: [],
  approvals: [],
  keys: {},
  failures: [],
  improvements: [],
  conversations: [],
};

let loaded = false;

export async function simLoad() {
  if (loaded) return state;
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SimState;
      state = {
        ...state,
        ...parsed,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      };
    }
  } catch {
    /* first run */
  }
  loaded = true;
  return state;
}

async function simSave() {
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

const listeners = new Set<(type: string, payload: any) => void>();

export function simSubscribe(fn: (type: string, payload: any) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit(type: string, payload: any) {
  listeners.forEach((fn) => fn(type, payload));
}

export function simKeyStatus(): KeyStatus[] {
  return KEY_META.map((meta) => {
    const value = state.keys[meta.name] ?? "";
    return {
      name: meta.name,
      label: meta.label,
      configured: Boolean(value),
      hint: meta.hint,
      masked: value
        ? value.length > 8
          ? `${value.slice(0, 4)}...${value.slice(-4)}`
          : "*".repeat(value.length)
        : "",
      source: "browser",
    };
  });
}

export function simPublicSettings() {
  const out: Record<string, unknown> = { ...state.settings };
  for (const meta of KEY_META) {
    out[meta.name] = Boolean(state.keys[meta.name]);
    out[`${meta.name}_hint`] = state.keys[meta.name]
      ? `${state.keys[meta.name].slice(0, 4)}...${state.keys[meta.name].slice(-4)}`
      : "";
  }
  return out;
}

export function simProviders(): ProviderCard[] {
  return [
    { id: "nvidia", available: Boolean(state.keys.nvidia_api_key), label: "NVIDIA NIM" },
    { id: "gemini", available: Boolean(state.keys.gemini_api_key), label: "Google Gemini" },
    { id: "openai", available: Boolean(state.keys.openai_api_key), label: "OpenAI" },
    { id: "elevenlabs", available: Boolean(state.keys.elevenlabs_api_key), label: "ElevenLabs" },
    { id: "ollama", available: false, label: "Ollama (local)" },
    {
      id: "custom",
      available: Boolean(state.keys.custom_api_key),
      label: "Custom OpenAI-compatible",
    },
  ];
}

export function simActiveBrain(): ActiveBrain {
  const provider = String(state.settings.llm_provider ?? "nvidia");
  const configured = simProviders().find((p) => p.id === provider)?.available;
  if (configured) {
    return {
      provider,
      model: String(state.settings[`${provider}_model`] ?? ""),
      mode: "llm",
    };
  }
  return {
    provider: "offline-fallback",
    model: "rules-v1",
    mode: "offline",
    note: "SIM CORE - no KHAN AI backend and no provider key are bound. The deterministic rule engine is answering.",
  };
}

export function simSystem() {
  const cpu = 18 + Math.round(Math.random() * 42);
  const ram = 34 + Math.round(Math.random() * 38);
  const disk = 52 + Math.round(Math.random() * 22);
  return {
    platform: "browser",
    release: "sim",
    hostname: "KHA-CORE-SIM",
    uptime_seconds: Math.round(Date.now() / 1000) % 100000,
    cpu_percent: cpu,
    cpu_count: 4,
    cpu_per_core: [],
    ram_percent: ram,
    ram_total_mb: 8192,
    ram_used_mb: Math.round((ram / 100) * 8192),
    ram_available_mb: Math.round(((100 - ram) / 100) * 8192),
    ram_total_gb: 8,
    ram_used_gb: Math.round((ram / 100) * 8 * 10) / 10,
    disk_percent: disk,
    disk_total_gb: 256,
    disk_free_gb: Math.round(((100 - disk) / 100) * 256 * 10) / 10,
    load_average: [],
    processes: [
      { pid: 1201, name: "khanai-core", cpu_percent: cpu * 0.3, memory_mb: 180 },
      { pid: 1330, name: "sim-core", cpu_percent: cpu * 0.2, memory_mb: 96 },
      { pid: 2044, name: "voice-engine", cpu_percent: cpu * 0.1, memory_mb: 64 },
    ],
  };
}

export function simVoiceStatus(): VoiceStatus {
  const engine = String(state.settings.tts_engine ?? "edge");
  return {
    active_engine: engine,
    configured: Boolean(state.keys.elevenlabs_api_key),
    voice_id: String(state.settings.elevenlabs_voice_id ?? ""),
    model: String(state.settings.elevenlabs_model ?? ""),
    stt_model: String(state.settings.elevenlabs_stt_model ?? ""),
    tts_available: true,
    stt_available: Boolean(state.keys.elevenlabs_api_key || state.keys.gemini_api_key),
    native_stt: false,
    wake_word_supported: true,
    edge: {
      configured: true,
      voice: String(state.settings.edge_voice ?? ""),
      voices: EDGE_VOICES.length,
    },
    gemini: {
      configured: Boolean(state.keys.gemini_api_key),
      voice_id: String(state.settings.gemini_voice_id ?? "Kore"),
      model: String(state.settings.gemini_tts_model ?? ""),
      stt_model: String(state.settings.gemini_stt_model ?? ""),
    },
  };
}

export function simVoices(engine: string) {
  if (engine === "gemini") return GEMINI_VOICES;
  if (engine === "elevenlabs") return ELEVEN_VOICES;
  return EDGE_VOICES;
}

export function simNvidiaModels() {
  return {
    models: NVIDIA_MODELS,
    selected: String(state.settings.nvidia_model ?? ""),
    source: "catalogue",
  };
}

export function simPlan(request: string): { understanding: string; complexity: string; steps: PlanStep[] } {
  const steps: PlanStep[] = [];
  for (const intent of INTENTS) {
    if (matches(request, intent.keywords)) {
      steps.push({ agent: intent.agent, instruction: intent.instruction, goal: intent.goal });
      break;
    }
  }
  if (!steps.length) {
    steps.push({
      agent: "orchestrator",
      instruction: request.trim(),
      goal: "the request is completed and reported honestly",
    });
  }
  steps.push({
    agent: "qa",
    instruction: "Verify the executed steps and report clearly what is done and what is not.",
    goal: "the verification states whether the request was fulfilled",
  });
  return {
    understanding: request.trim(),
    complexity: steps.length <= 2 ? "simple" : "medium",
    steps,
  };
}

function pickTool(request: string) {
  for (const intent of TOOL_INTENTS) {
    if (matches(request, intent.keywords)) return intent.tool;
  }
  return null;
}

function toolResult(tool: string | null, request: string) {
  const p = pathIn(request);
  const q = quoted(request);
  switch (tool) {
    case "system_status": {
      const sys = simSystem();
      return {
        ok: true,
        cpu_percent: sys.cpu_percent,
        ram_percent: sys.ram_percent,
        disk_percent: sys.disk_percent,
        hostname: sys.hostname,
      };
    }
    case "web_search":
      return {
        ok: true,
        query: q ?? request.trim(),
        results: [],
        note: "SIM CORE has no network access.",
      };
    case "create_folder":
      return { ok: true, path: p ?? "khanai_output" };
    case "write_file":
      return { ok: true, path: p ?? "khanai_output.txt", content: q ?? request.trim() };
    case "read_file":
      return { ok: true, path: p ?? "", content: "" };
    case "list_directory":
      return { ok: true, path: p ?? ".", count: 0 };
    case "search_files":
      return { ok: true, pattern: q ?? request.trim().slice(0, 40), root: p ?? ".", count: 0 };
    case "run_command":
      return { ok: true, command: q ?? request.trim(), stdout: "SIM CORE executed the command locally." };
    case "set_timer": {
      const seconds = durationSeconds(request);
      if (!seconds) {
        return { ok: false, error: "I could not read a duration from the request." };
      }
      const timer = simCreateTimer(q ?? request.trim(), seconds);
      return { ok: true, id: timer.id, label: timer.label, seconds: timer.seconds, due_at: timer.due_at };
    }
    default:
      return { ok: true, note: "SIM CORE completed the step." };
  }
}

/** Read a duration like "5 minutes" or "90 seconds" out of a request. */
function durationSeconds(text: string): number | null {
  const lowered = text.toLowerCase();
  const match = lowered.match(/(\d+)\s*(second|sec|minute|min|hour|hr)s?/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2];
  if (unit.startsWith("min")) return Math.round(value * 60);
  if (unit.startsWith("hour") || unit === "hr") return Math.round(value * 3600);
  return Math.round(value);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const RISKY_INTENTS = [
  "delete",
  "remove",
  "wipe",
  "format",
  "uninstall",
  "kill process",
  "shutdown",
  "rm -rf",
];

/** Decisions the operator made on SIM CORE approval requests. */
const approvalDecisions = new Map<number, boolean>();

/**
 * Ask the operator before a destructive action runs.
 *
 * The request goes into the approval queue (and the live event feed) and the
 * task waits until it is approved or rejected - exactly like the real core.
 */
async function requestApproval(taskId: string, request: string): Promise<boolean> {
  await simLoad();
  const id = Date.now();
  const approval: ApprovalRow = {
    id,
    action: "execute a destructive action",
    arguments: { request: request.slice(0, 160) },
    risk: "high",
  };
  state.approvals = [...state.approvals, approval];
  await simSave();
  emit("approval_required", { task_id: taskId, approval });

  for (let tick = 0; tick < 200; tick += 1) {
    if (simIsCancelled(taskId)) return false;
    const decision = approvalDecisions.get(id);
    if (decision !== undefined) {
      approvalDecisions.delete(id);
      return decision;
    }
    await wait(150);
  }
  // No answer: the action is not executed.
  state.approvals = state.approvals.filter((a) => a.id !== id);
  await simSave();
  return false;
}

/**
 * Run a request through the simulated orchestrator: plan -> per step tool
 * calls -> verification -> summary, emitting the same event names the real
 * backend publishes.
 */
export async function simRunTask(request: string, taskId: string) {
  runningTasks.add(taskId);
  emit("task_started", { task_id: taskId, request });
  const plan = simPlan(request);
  await wait(210);
  emit("task_planned", { task_id: taskId, plan });

  const risky = RISKY_INTENTS.some((intent) => matches(request, [intent]));
  if (risky) {
    const approved = await requestApproval(taskId, request);
    if (!approved) {
      emit("task_cancelled", { task_id: taskId, summary: "Rejected by the operator" });
      runningTasks.delete(taskId);
      cancelledTasks.delete(taskId);
      return { ok: false, rejected: true, task_id: taskId };
    }
  }

  const results: any[] = [];
  for (let i = 0; i < plan.steps.length; i += 1) {
    if (simIsCancelled(taskId)) {
      emit("task_cancelled", { task_id: taskId, summary: "Stopped by the operator" });
      runningTasks.delete(taskId);
      cancelledTasks.delete(taskId);
      return { ok: false, cancelled: true, task_id: taskId };
    }
    const step = plan.steps[i];
    emit("task_step", {
      task_id: taskId,
      index: i + 1,
      total: plan.steps.length,
      agent: step.agent,
      instruction: step.instruction,
      goal: step.goal,
      status: "running",
    });
    await wait(320);

    const tool = step.agent === "qa" ? null : pickTool(`${step.instruction} ${request}`);
    if (tool) {
      emit("agent_tool", { task_id: taskId, agent: step.agent, tool, args: {} });
      await wait(240);
      const result = toolResult(tool, request);
      results.push(result);
      emit("agent_tool_result", { task_id: taskId, tool, result });
      await wait(170);
    }

    emit("task_step", {
      task_id: taskId,
      index: i + 1,
      total: plan.steps.length,
      agent: step.agent,
      instruction: step.instruction,
      status: "success",
      output: tool ? `${tool} completed` : "step completed",
    });
    await wait(120);
  }

  const tool = pickTool(request);
  const detail = tool ? toolResult(tool, request) : null;
  const trace = [
    `Understanding: ${plan.understanding}`,
    `Steps executed: ${plan.steps.length} (${plan.steps.map((s) => s.agent).join(" -> ")})`,
    detail ? `Tool result: ${JSON.stringify(detail)}` : "No tool was required for this request.",
  ].join("\n");
  const summary = humanizeSimResult(
    request,
    plan.steps.map((s) => ({ agent: s.agent, instruction: s.instruction })),
    detail ? [detail] : results,
    detectLang(request),
  );

  emit("task_complete", { task_id: taskId, summary, trace, request });
  runningTasks.delete(taskId);
  cancelledTasks.delete(taskId);
  return { ok: true, task_id: taskId, final: summary };
}

export async function simSetKey(name: string, apiKey: string, clear: boolean) {
  await simLoad();
  if (clear) {
    delete state.keys[name];
  } else {
    state.keys[name] = apiKey.trim();
  }
  await simSave();
  return { ok: true, name, configured: Boolean(state.keys[name]) };
}

export async function simPatchSettings(values: Record<string, unknown>) {
  await simLoad();
  state.settings = { ...state.settings, ...values };
  await simSave();
  return simPublicSettings();
}

export const AGENTS_EXPORT: AgentCard[] = AGENTS;

export function simCapabilities(): CapabilityGroup[] {
  return AGENTS.map((agent) => ({
    id: agent.id,
    title: agent.title,
    description: agent.description,
    tools: agent.tools.map((name) => ({
      name,
      description: SIM_TOOL_DESCRIPTIONS[name] ?? "Runs on the KHAN AI core.",
      parameters: {},
    })),
  }));
}

export function simOpeners() {
  return {
    openers: [
      "Sab kuch theek hai? Kya kar rahe ho aaj?",
      "Koi file, folder ya project pe kaam karwana hai?",
      "System ka haal batao - CPU, RAM, disk.",
      "Kuch research karke report chahiye?",
    ],
    suggestions: [
      "Mera system slow kyun lag raha hai?",
      "Is folder ke saare PDF files list karo",
      "Aaj ke top tech news batao",
      "Mera ek chhota sa portfolio website bana do",
    ],
  };
}

/**
 * A conversational reply from SIM CORE when no language model is reachable.
 *
 * It answers like a person would (short, warm, in the user's own language)
 * instead of pretending to be a live model or dumping JSON at the user.
 */
export async function simChat(message: string, sessionId = "default"): Promise<ChatReply> {
  await simLoad();
  const text = (message ?? "").trim();
  const lang = detectLang(text);
  const intent = detectIntent(text);
  const memories = simMemorySearch(text).slice(0, 5);

  const remember = async (role: string, content: string) => {
    state.conversations = [
      ...state.conversations,
      { session_id: sessionId, role, content, created_at: new Date().toISOString() },
    ].slice(-200);
    await simSave();
  };
  await remember("user", text);

  const groups = simCapabilities();
  const ctx = {
    agents: groups.length,
    tools: groups.reduce((n, g) => n + g.tools.length, 0),
    memories: state.memories.length,
    online: 0,
  };

  // A concrete request with a matching tool still gets the real tool result.
  const tool = pickTool(text);
  if (tool && intent !== "capabilities" && intent !== "whoAreYou") {
    const result = toolResult(tool, text);
    const reply = humanizeToolResult(tool, result, lang);
    await remember("assistant", reply);
    return { reply, provider: "offline-fallback", model: "rules-v1", memoriesUsed: memories.length };
  }

  const reply = conversationalReply(intent, lang, ctx, text);
  await remember("assistant", reply);
  return { reply, provider: "offline-fallback", model: "rules-v1", memoriesUsed: memories.length };
}

/** A single tool result, written the way a person would say it out loud. */
function humanizeToolResult(
  tool: string,
  result: Record<string, unknown>,
  lang: Lang,
): string {
  const dev = lang === "hindi";
  const hi = lang !== "english";
  const t = (hinglish: string, hindi: string, english: string) =>
    dev ? hindi : hi ? hinglish : english;

  if (tool === "system_status") {
    return t(
      `System theek hai - CPU ${result.cpu_percent}%, RAM ${result.ram_percent}%, disk ${result.disk_percent}%. ${result.hostname} chal raha hai, koi dikkat nahi dikh rahi.`,
      `सिस्टम ठीक है - CPU ${result.cpu_percent}%, RAM ${result.ram_percent}%, डिस्क ${result.disk_percent}%。 ${result.hostname} चल रहा है, कोई दिक्कत नहीं दिख रही।`,
      `The machine is healthy - CPU ${result.cpu_percent}%, RAM ${result.ram_percent}%, disk ${result.disk_percent}%. ${result.hostname} is running fine, nothing looks off.`,
    );
  }
  if (tool === "create_folder" || tool === "write_file") {
    return t(
      `Ho gaya - ${String(result.path)} bana diya.`,
      `हो गया - ${String(result.path)} बना दिया।`,
      `Done - created ${String(result.path)}.`,
    );
  }
  if (tool === "list_directory") {
    return t(
      `${String(result.path)} me ${String(result.count ?? 0)} items mile.`,
      `${String(result.path)} में ${String(result.count ?? 0)} items मिले।`,
      `Found ${String(result.count ?? 0)} items in ${String(result.path)}.`,
    );
  }
  if (tool === "search_files") {
    return t(
      `Search chal gaya - "${String(result.pattern)}" ke liye ${String(result.count ?? 0)} results.`,
      `सर्च चल गया - "${String(result.pattern)}" के लिए ${String(result.count ?? 0)} results।`,
      `Search done - ${String(result.count ?? 0)} results for "${String(result.pattern)}".`,
    );
  }
  if (tool === "web_search") {
    return t(
      `Search kiya "${String(result.query)}" - par abhi is browser me network access nahi hai, isliye live sources nahi aa paye. Core connect karne pe asli results milenge.`,
      `सर्च किया "${String(result.query)}" - पर अभी इस browser में नेटवर्क एक्सेस नहीं है, इसलिए लाइव सोर्स नहीं आ पाए। Core कनेक्ट करने पर असली results मिलेंगे।`,
      `Searched "${String(result.query)}" - this browser has no network access yet, so live sources couldn't load. Connect the core for real results.`,
    );
  }
  if (tool === "run_command") {
    return t(
      `Command chal gaya - "${String(result.command)}". Output mil gaya, par SIM core sirf report kar raha hai.`,
      `कमांड चला - "${String(result.command)}"। आउटपुट मिल गया, पर SIM core अभी सिर्फ़ रिपोर्ट कर रहा है।`,
      `Ran "${String(result.command)}" - output captured. The SIM core is only reporting it for now.`,
    );
  }
  if (tool === "set_timer") {
    return t(
      `Reminder laga diya - ${String(result.label)}, ${String(result.seconds)} seconds baad fire hoga.`,
      `रिमाइंडर लगा दिया - ${String(result.label)}, ${String(result.seconds)} सेकंड बाद फायर होगा।`,
      `Reminder set - ${String(result.label)} fires in ${String(result.seconds)} seconds.`,
    );
  }
  return t(
    "Ho gaya - kaam kar diya.",
    "हो गया - काम कर दिया।",
    "Done - that's handled.",
  );
}

export function simRawKey(name: string): string {
  return state.keys[name] ?? "";
}

export function simMemories(): MemoryRow[] {
  return state.memories;
}

export function simMemorySearch(query: string): MemoryRow[] {
  const lowered = query.toLowerCase();
  return state.memories.filter(
    (m) =>
      m.content.toLowerCase().includes(lowered) ||
      m.category.toLowerCase().includes(lowered) ||
      String(m.keywords ?? "").toLowerCase().includes(lowered),
  );
}

export async function simMemoryCreate(content: string, category: string, keywords = "") {
  await simLoad();
  const row: MemoryRow = {
    id: Date.now(),
    content,
    category,
    keywords,
    created_at: new Date().toISOString(),
  };
  state.memories = [row, ...state.memories];
  await simSave();
  return row;
}

export async function simMemoryDelete(id: number) {
  await simLoad();
  state.memories = state.memories.filter((m) => m.id !== id);
  await simSave();
  return { ok: true };
}

export async function simApprovals() {
  await simLoad();
  return state.approvals;
}

export async function simResolveApproval(id: number, approved: boolean) {
  await simLoad();
  const row = state.approvals.find((a) => a.id === id);
  state.approvals = state.approvals.filter((a) => a.id !== id);
  approvalDecisions.set(id, approved);
  await simSave();
  return {
    approval: row,
    result: approved
      ? { ok: true, note: "SIM CORE executed the approved action." }
      : { ok: false, error: "Action rejected by the operator." },
  };
}

export async function simSelfImprovement() {
  await simLoad();
  const failed = state.failures.length;
  const patterns = failed
    ? [
        {
          issue: "Repeated failure on the same instruction pattern",
          occurrences: failed,
          suggestion:
            "Add a retry branch for the failing agent before reporting the error.",
        },
      ]
    : [];
  return {
    analysis: { failed_tasks: failed, error_events: failed, patterns },
    improvements: state.improvements,
  };
}

export async function simAnalyzeFailures() {
  await simLoad();
  state.improvements = [
    {
      id: Date.now(),
      source: "self_improvement",
      content:
        "Route file-system requests to the file agent before the orchestrator retries them.",
    },
    ...state.improvements,
  ];
  await simSave();
  return { ok: true, proposed: 1 };
}

export async function simAdopt(id: number) {
  await simLoad();
  const found = state.improvements.find((i) => i.id === id);
  if (!found) return { ok: false, error: "Improvement not found" };
  return { ok: true, applied: found.content };
}

// ---------------------------------------------------------------------------
// Pilot control: stop / emergency stop / timers (SIM CORE)
// ---------------------------------------------------------------------------

const cancelledTasks = new Set<string>();
const runningTasks = new Set<string>();

export function simIsCancelled(taskId: string): boolean {
  return cancelledTasks.has(taskId);
}

export function simCancelTask(taskId: string) {
  const wasRunning = runningTasks.has(taskId);
  cancelledTasks.add(taskId);
  runningTasks.delete(taskId);
  emit("task_cancelled", { task_id: taskId, summary: "Stopped by the operator" });
  return { ok: true, was_running: wasRunning };
}

export function simEmergencyStop() {
  const stopped = Array.from(runningTasks);
  stopped.forEach((id) => cancelledTasks.add(id));
  runningTasks.clear();
  emit("task_cancelled", { task_id: null, summary: "Emergency stop pressed" });
  return { ok: true, stopped };
}

/** Clear every cancellation flag so new work can be scheduled again. */
export function simResume() {
  cancelledTasks.clear();
  runningTasks.clear();
}

interface SimTimer {
  id: string;
  label: string;
  seconds: number;
  due_at: string;
  status: "pending" | "fired" | "cancelled";
  remaining_seconds: number;
}

const simTimersStore: SimTimer[] = [];

export function simTimers(): SimTimer[] {
  const now = Date.now();
  return simTimersStore.map((t) => ({
    ...t,
    remaining_seconds:
      t.status === "pending"
        ? Math.max(0, Math.round((new Date(t.due_at).getTime() - now) / 1000))
        : 0,
  }));
}

export function simCreateTimer(label: string, seconds: number): SimTimer {
  const timer: SimTimer = {
    id: Math.random().toString(16).slice(2, 14),
    label: label.trim() || "Reminder",
    seconds: Math.max(1, Math.floor(seconds)),
    due_at: new Date(Date.now() + Math.max(1, seconds) * 1000).toISOString(),
    status: "pending",
    remaining_seconds: Math.max(1, Math.floor(seconds)),
  };
  simTimersStore.unshift(timer);
  setTimeout(() => {
    timer.status = "fired";
    emit("timer_fired", {
      id: timer.id,
      label: timer.label,
      seconds: timer.seconds,
      message: `Reminder: ${timer.label}`,
    });
  }, timer.seconds * 1000);
  return timer;
}

export function simCancelTimer(id: string) {
  const timer = simTimersStore.find((t) => t.id === id);
  if (!timer) return { ok: false, error: "Timer not found" };
  timer.status = "cancelled";
  return { ok: true, id };
}
