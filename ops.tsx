import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Activity, Check, Mic, Radio, RotateCcw, Volume2, Wrench } from "lucide-react-native";

import { colors } from "@/constants/theme";
import { Btn, Chip, Empty, Field, Mono, Panel, Segmented, StatusPill, Tag, ToggleRow } from "@/components/ui";
import { core } from "@/lib/api";
import { useCore } from "@/lib/store";

const SECTIONS = [
  { id: "voice", label: "VOICE" },
  { id: "pilot", label: "PILOT" },
  { id: "settings", label: "SETTINGS" },
  { id: "learning", label: "LEARNING" },
  { id: "fix", label: "DIAGNOSTICS" },
];

/**
 * What each capability actually needs. These are honest platform limits, not
 * marketing: the phone app can drive the machine where the core runs, and
 * nothing else.
 */
const PILOT_CAPABILITIES: { name: string; where: string; note: string }[] = [
  {
    name: "Plan & multi-step execution",
    where: "Core",
    note: "Runs on the KHAN AI core. Works everywhere the core runs.",
  },
  {
    name: "File read / write / organise",
    where: "Core",
    note: "Operates the file system of the machine running the core.",
  },
  {
    name: "Web search & page reading",
    where: "Core",
    note: "Needs network access on the core machine.",
  },
  {
    name: "Desktop control (mouse, keyboard, apps)",
    where: "Core host",
    note: "Needs the core on the desktop itself. pyautogui on Windows, xdotool on Linux, cliclick on macOS.",
  },
  {
    name: "Screen reading (OCR / UI automation)",
    where: "Core host",
    note: "Windows: uiautomation + OCR. Other platforms: OCR only, if an engine is installed.",
  },
  {
    name: "Clipboard read / write",
    where: "Core host",
    note: "Uses pyperclip, pbcopy, xclip, wl-copy or PowerShell. Reports honestly if none is available.",
  },
  {
    name: "Timers & reminders",
    where: "Core",
    note: "Stored in the core database and fired over the live event feed.",
  },
  {
    name: "Voice in / out",
    where: "Device",
    note: "Speech recognition and TTS run on the phone or browser. Cloud STT needs a bound key.",
  },
];

const TROUBLESHOOTING: { symptom: string; fix: string }[] = [
  {
    symptom: '"CORE OFFLINE" in the header',
    fix: "Backend not running - run start.bat or .venv\\Scripts\\python -m uvicorn khanai.server:app --port 8000",
  },
  {
    symptom: '"No AI provider is configured"',
    fix: "Add a key in the Credential Uplink panel, or start Ollama",
  },
  {
    symptom: "Research agent returns an error",
    fix: "Run python -m playwright install chromium",
  },
  {
    symptom: "Microphone does nothing",
    fix: "Use Chrome/Edge and allow microphone access; some browsers lack speech recognition",
  },
  {
    symptom: '"NEURAL LINK OFFLINE" in the HUD',
    fix: "No NVIDIA key bound - open Credential Uplink and paste it, then press Test",
  },
  {
    symptom: '"AUDIO DEGRADED" in the HUD',
    fix: "No ElevenLabs key - voice falls back to the browser engine until one is bound",
  },
];

export default function OpsScreen() {
  const store = useCore();
  const [section, setSection] = useState("voice");
  const [url, setUrl] = useState(store.baseUrl);
  const [engine, setEngine] = useState(String(store.settings.tts_engine ?? "edge"));
  const [voices, setVoices] = useState<any[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [analysis, setAnalysis] = useState<any>(null);
  const [improvements, setImprovements] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUrl(store.baseUrl);
  }, [store.baseUrl]);

  useEffect(() => {
    void (async () => {
      try {
        const list = await core.voices(engine);
        setVoices(list);
        setVoiceId(String(list?.[0]?.id ?? ""));
      } catch {
        setVoices([]);
      }
    })();
  }, [engine]);

  useEffect(() => {
    if (section !== "learning") return;
    void (async () => {
      try {
        const res: any = await core.selfImprovement();
        setAnalysis(res.analysis ?? null);
        setImprovements(res.improvements ?? []);
      } catch {
        setAnalysis(null);
        setImprovements([]);
      }
    })();
  }, [section]);

  const switchEngine = async (next: string) => {
    setEngine(next);
    await store.saveSetting("tts_engine", next);
    try {
      const list = await core.voices(next);
      setVoices(list);
      const id = String(list?.[0]?.id ?? "");
      setVoiceId(id);
      if (next === "gemini") await store.saveSetting("gemini_voice_id", id);
      else if (next === "elevenlabs") await store.saveSetting("elevenlabs_voice_id", id);
      else await store.saveSetting("edge_voice", id);
    } catch {
      setVoices([]);
    }
  };

  const testEngine = async () => {
    setBusy(true);
    const res: any = await core.voiceTest(engine);
    store.log("voice", res?.ok ? res.message ?? `${engine} engine is online` : res?.error ?? `${engine} failed`, res?.ok ? "success" : "error");
    setBusy(false);
  };

  const listen = async () => {
    const started = await store.startListening((text) => store.log("voice", `Heard: ${text}`, "success"));
    if (!started) store.log("voice", "No speech engine available on this device", "warn");
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>OPERATIONS</Text>
      <Text style={styles.sub}>Voice channels, core settings, self-improvement and the diagnostic playbook.</Text>

      <Segmented options={SECTIONS} value={section} onChange={setSection} />

      {section === "voice" ? (
        <Panel title="Voice comms">
          <View style={styles.engineRow}>
            {["edge", "gemini", "elevenlabs"].map((id) => (
              <Btn
                key={id}
                label={id === "edge" ? "EDGE · FREE" : id.toUpperCase()}
                kind={engine === id ? "primary" : "ghost"}
                onPress={() => switchEngine(id)}
              />
            ))}
          </View>

          <Text style={styles.label}>VOICES</Text>
          {voices.map((v) => {
            const active = v.id === voiceId;
            return (
              <View key={v.id} style={[styles.voiceRow, active && styles.voiceRowActive]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{v.name ?? v.id}</Text>
                  <Text style={styles.muted}>{v.accent ?? v.tone ?? v.id}</Text>
                </View>
                <Btn
                  label={active ? "Bound" : "Use"}
                  small
                  kind={active ? "primary" : "ghost"}
                  onPress={async () => {
                    setVoiceId(v.id);
                    if (engine === "gemini") await store.saveSetting("gemini_voice_id", v.id);
                    else if (engine === "elevenlabs") await store.saveSetting("elevenlabs_voice_id", v.id);
                    else await store.saveSetting("edge_voice", v.id);
                  }}
                />
              </View>
            );
          })}
          {voices.length === 0 ? <Text style={styles.muted}>No voices listed for this engine.</Text> : null}

          <View style={styles.actionRow}>
            <Btn
              label="Test voice"
              icon={<Volume2 size={14} color={colors.text} />}
              onPress={() => store.speak("KHAN AI voice systems online. All channels nominal.")}
            />
            <Btn
              label="Test engine"
              icon={<Activity size={14} color={colors.text} />}
              onPress={testEngine}
              disabled={busy}
            />
            <Btn label="Listen" icon={<Mic size={14} color={colors.text} />} onPress={listen} />
          </View>
        </Panel>
      ) : null}

      {section === "voice" ? (
        <Panel title="Channel readout" right={<Radio size={13} color={colors.cyan} />}>
          <View style={styles.readout}>
            {[
              ["ENGINE", engine === "edge" ? "edge-tts" : engine],
              ["STT", store.voice?.native_stt ? "speech_recognition" : store.voice?.stt_available ? "cloud" : "browser"],
              ["VOICE", voiceId || "-"],
              ["EDGE", store.voice?.edge?.configured ? "READY" : "NOT INSTALLED"],
              ["GEMINI", store.voice?.gemini?.configured ? "BOUND" : "NO KEY"],
              ["ELEVENLABS", store.voice?.configured ? "BOUND" : "NO KEY"],
              ["WAKE WORD", store.voice?.wake_word_supported ? "SUPPORTED" : "UNSUPPORTED"],
            ].map(([label, value]) => (
              <View key={label} style={styles.readoutRow}>
                <Text style={styles.readoutLabel}>{label}</Text>
                <Text style={styles.readoutValue}>{value}</Text>
              </View>
            ))}
          </View>
        </Panel>
      ) : null}

      {section === "pilot" ? (
        <>
          <Panel title="Pilot control">
            <ToggleRow
              label="Hands-free voice (wake word required)"
              value={store.handsFree}
              onChange={(v) => store.setHandsFree(v)}
            />
            <ToggleRow
              label="Speak KHAN AI replies out loud"
              value={store.speechEnabled}
              onChange={(v) => store.setSpeechEnabled(v)}
            />
            <Text style={styles.muted}>
              Wake word: <Mono>{store.wakeWord}</Mono>. While KHAN AI is speaking, tapping the mic in
              the Talk tab interrupts it immediately (barge-in).
            </Text>
            <View style={styles.actionRow}>
              <Btn
                label="Stop current task"
                onPress={() => void store.stopTask()}
              />
              <Btn
                label="Emergency stop"
                kind="danger"
                onPress={() => void store.emergencyStop()}
              />
              <Btn
                label="Resume"
                icon={<RotateCcw size={13} color={colors.text} />}
                onPress={() => void store.resumeTasks()}
              />
            </View>
            <Text style={styles.muted}>
              Stop halts the running task only. Emergency stop halts every task on the core at
              once. Resume clears the stop flags so new work can be scheduled again - the
              emergency stop never disables the assistant permanently.
            </Text>
          </Panel>

          <Panel title="Where each capability runs">
            {PILOT_CAPABILITIES.map((row) => (
              <View key={row.name} style={styles.capRow}>
                <View style={styles.capHead}>
                  <Text style={styles.rowTitle}>{row.name}</Text>
                  <Tag label={row.where} tone={row.where === "Device" ? "cyan" : "muted"} />
                </View>
                <Text style={styles.muted}>{row.note}</Text>
              </View>
            ))}
          </Panel>

          <Panel title="Privacy">
            <Mono style={styles.muted}>
              Before anything is sent to a cloud model, the core scrubs API keys, tokens, card
              numbers, OTPs and passwords and replaces them with placeholders. Secrets never
              reach the model, and the phone only ever sees whether a key is configured - never
              its value. Nothing is recorded unless you press the mic.
            </Mono>
          </Panel>
        </>
      ) : null}

      {section === "settings" ? (
        <>
          <Panel title="AI provider">
            <View style={styles.engineRow}>
              {["nvidia", "gemini", "openai", "ollama", "custom"].map((id) => (
                <Btn
                  key={id}
                  label={id.toUpperCase()}
                  kind={String(store.settings.llm_provider ?? "nvidia") === id ? "primary" : "ghost"}
                  small
                  onPress={() => store.saveSetting("llm_provider", id)}
                />
              ))}
            </View>
            <View style={styles.providerRow}>
              {store.providers.map((p) => (
                <Chip key={p.id} label={`${p.id} - ${p.available ? "ready" : "no key"}`} tone={p.available ? "ok" : "warn"} />
              ))}
            </View>
            <Field
              label="Model"
              value={String(store.settings.nvidia_model ?? "")}
              onChangeText={(v) => store.saveSetting("nvidia_model", v)}
            />
            <Field
              label="Temperature"
              value={String(store.settings.temperature ?? 0.3)}
              keyboardType="numeric"
              onChangeText={(v) => store.saveSetting("temperature", Number(v) || 0)}
            />
          </Panel>

          <Panel title="Voice settings">
            <Field
              label="Wake word"
              value={String(store.settings.wake_word ?? "khan")}
              onChangeText={(v) => store.saveSetting("wake_word", v)}
            />
            <Field
              label="Speech language"
              value={String(store.settings.stt_language ?? "en-US")}
              onChangeText={(v) => store.saveSetting("stt_language", v)}
            />
            <Field
              label="Speaking rate"
              value={String(store.settings.tts_rate ?? 175)}
              keyboardType="numeric"
              onChangeText={(v) => store.saveSetting("tts_rate", Number(v) || 175)}
            />
            <Field
              label="Gemini voice"
              value={String(store.settings.gemini_voice_id ?? "Kore")}
              onChangeText={(v) => store.saveSetting("gemini_voice_id", v)}
            />
          </Panel>

          <Panel title="Permissions">
            <ToggleRow
              label="Auto-approve low risk actions"
              value={Boolean(store.settings.auto_approve_low_risk)}
              onChange={(v) => store.saveSetting("auto_approve_low_risk", v)}
            />
            <ToggleRow
              label="Auto-approve medium risk actions"
              value={Boolean(store.settings.auto_approve_medium_risk)}
              onChange={(v) => store.saveSetting("auto_approve_medium_risk", v)}
            />
            <ToggleRow
              label="Allow high risk actions (dangerous)"
              value={Boolean(store.settings.allow_high_risk)}
              onChange={(v) => store.saveSetting("allow_high_risk", v)}
            />
          </Panel>
        </>
      ) : null}

      {section === "learning" ? (
        <Panel
          title="Self improvement"
          right={
            <Btn
              label={busy ? "Analysing" : "Analyse"}
              small
              onPress={async () => {
                setBusy(true);
                await store.analyzeFailures();
                const res: any = await core.selfImprovement();
                setAnalysis(res.analysis ?? null);
                setImprovements(res.improvements ?? []);
                setBusy(false);
              }}
            />
          }
        >
          <Text style={styles.muted}>
            {analysis?.failed_tasks ?? 0} failed tasks / {analysis?.error_events ?? 0} error events. KHAN AI
            reviews its own failures and proposes workflow fixes. Security controls and permissions are never
            modified automatically.
          </Text>

          {(analysis?.patterns ?? []).map((p: any) => (
            <View key={p.issue} style={styles.pattern}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Text style={styles.rowTitle}>{p.issue}</Text>
                <Tag label={`${p.occurrences}x`} tone="warn" />
              </View>
              <Text style={styles.muted}>{p.suggestion}</Text>
            </View>
          ))}

          {improvements.length === 0 ? (
            <Empty text="No improvements recorded yet. Run an analysis after some tasks." />
          ) : (
            improvements.map((m) => (
              <View key={m.id} style={styles.voiceRow}>
                <View style={{ flex: 1 }}>
                  <Tag label={m.source} tone="cyan" />
                  <Text style={[styles.rowTitle, { marginTop: 4 }]}>{m.content}</Text>
                </View>
                {m.source === "self_improvement" ? (
                  <Btn
                    label="Adopt"
                    small
                    kind="primary"
                    icon={<Check size={13} color="#041018" />}
                    onPress={() => store.adoptImprovement(m.id)}
                  />
                ) : null}
              </View>
            ))
          )}
        </Panel>
      ) : null}

      {section === "fix" ? (
        <>
          <Panel title="Core endpoint" right={<Wrench size={13} color={colors.cyan} />}>
            <Text style={styles.muted}>
              {store.mode === "remote"
                ? `Connected to the KHAN AI core at ${store.baseUrl}.`
                : "No KHAN AI core reachable - the app is running on SIM CORE, which answers with the deterministic offline engine."}
            </Text>
            <View style={{ height: 10 }} />
            <Field label="Core base URL" value={url} onChangeText={setUrl} autoCapitalize="none" />
            <Btn
              label="Connect"
              kind="primary"
              onPress={() => store.connectTo(url)}
            />
            <View style={{ height: 8 }} />
            <StatusPill ok={store.mode === "remote"} label={store.mode === "remote" ? "CORE ONLINE" : "CORE SIM"} />
          </Panel>

          <Panel title="Troubleshooting">
            {TROUBLESHOOTING.map((row) => (
              <View key={row.symptom} style={styles.trouble}>
                <Text style={styles.troubleSymptom}>{row.symptom}</Text>
                <Text style={styles.troubleFix}>{row.fix}</Text>
              </View>
            ))}
          </Panel>

          <Panel title="Security notes">
            <Mono style={styles.muted}>
              API keys are stored in the core's local database and are never sent to this app - the UI only sees
              a configured flag. Nothing is recorded without pressing the mic button. The agent never bypasses
              host security or access controls.
            </Mono>
          </Panel>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40, gap: 0 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, marginBottom: 12, lineHeight: 16 },
  label: { color: colors.muted, fontSize: 10, letterSpacing: 1.3, marginBottom: 6, marginTop: 6 },
  engineRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  providerRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 },
  voiceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    marginBottom: 6,
  },
  voiceRowActive: { borderColor: `${colors.cyan}55`, backgroundColor: "rgba(34,211,238,0.08)" },
  rowTitle: { color: colors.text, fontSize: 12, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 11, marginTop: 4, lineHeight: 16 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  capRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  capHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  readout: { gap: 6 },
  readoutRow: { flexDirection: "row", justifyContent: "space-between" },
  readoutLabel: { color: colors.muted, fontSize: 10, letterSpacing: 1.2 },
  readoutValue: { color: colors.text, fontSize: 11, fontFamily: "monospace" },
  pattern: {
    borderWidth: 1,
    borderColor: "rgba(251,191,36,0.28)",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  trouble: {
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
    paddingVertical: 8,
  },
  troubleSymptom: { color: colors.warn, fontSize: 12, fontWeight: "700" },
  troubleFix: { color: colors.text, fontSize: 11, marginTop: 4, lineHeight: 16 },
});
