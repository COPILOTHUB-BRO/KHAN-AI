export type Json = any;

export type LogTone = "info" | "success" | "error" | "warn";

export interface LogEntry {
  id: string;
  kind: string;
  text: string;
  time: string;
  tone?: LogTone;
}

export type OrbState = "idle" | "listening" | "thinking" | "executing" | "speaking" | "error";

export interface PlanStep {
  agent: string;
  instruction: string;
  goal?: string;
}

export interface KeyStatus {
  name: string;
  label: string;
  configured: boolean;
  hint: string;
  masked: string;
  source: string;
}

export interface AgentCard {
  id: string;
  title: string;
  description: string;
  tools: string[];
}

export interface MemoryRow {
  id: number;
  content: string;
  category: string;
  keywords?: string;
  created_at?: string;
}

export interface ApprovalRow {
  id: number;
  action: string;
  arguments: Record<string, unknown>;
  risk?: string;
}

export type CoreMode = "remote" | "sim";

export interface VoiceStatus {
  active_engine?: string;
  configured?: boolean;
  voice_id?: string;
  model?: string;
  stt_model?: string;
  tts_available?: boolean;
  stt_available?: boolean;
  native_stt?: boolean;
  wake_word_supported?: boolean;
  edge?: { configured?: boolean; voice?: string; voices?: number };
  gemini?: {
    configured?: boolean;
    voice_id?: string;
    model?: string;
    stt_model?: string;
  };
}

export interface ProviderCard {
  id: string;
  available: boolean;
  label?: string;
}

export interface ActiveBrain {
  provider: string;
  model: string;
  mode: "llm" | "offline";
  note?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  time: string;
  provider?: string;
  model?: string;
  pending?: boolean;
}

export interface ChatReply {
  reply: string;
  provider: string;
  model: string;
  memoriesUsed: number;
}

export interface CapabilityTool {
  name: string;
  description: string;
  parameters: Record<string, string>;
}

export interface CapabilityGroup {
  id: string;
  title: string;
  description: string;
  tools: CapabilityTool[];
}

export type AssistantMode = "talk" | "pilot";

export type TimelineKind =
  | "plan"
  | "step"
  | "tool"
  | "approval"
  | "result"
  | "error"
  | "status"
  | "cancelled";

export interface TimelineEntry {
  id: string;
  kind: TimelineKind;
  title: string;
  detail?: string;
  time: string;
  tone?: LogTone;
}

export interface TimerRow {
  id: string;
  label: string;
  seconds: number;
  due_at: string;
  status: "pending" | "fired" | "cancelled";
  remaining_seconds?: number;
}

export interface RoomMessage {
  id: number;
  room_id: string;
  author: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  provider?: string;
  model?: string;
}

export interface RoomPresence {
  room: string;
  online: number;
  event_subscribers: number;
  members: { id: string; last_seen: number }[];
}

export interface RoomInfo {
  id: string;
  title: string;
  description: string;
  online: number;
}
