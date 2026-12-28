import React, { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AlarmClock,
  Check,
  ChevronRight,
  Hand,
  Mic,
  MicOff,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react-native";

import { colors, stateLabel } from "@/constants/theme";
import { Orb } from "@/components/Orb";
import { Btn, Chip, LogRow, Mono, Panel, Segmented } from "@/components/ui";
import { useCore } from "@/lib/store";

const EXAMPLES = [
  "Check my CPU and RAM usage and tell me if anything looks abnormal",
  "Research the top 5 Python web frameworks and write a comparison report",
  "Create a folder demo and put a hello.txt file inside it",
];

export default function PilotScreen() {
  const core = useCore();
  const [command, setCommand] = useState("");
  const [timerLabel, setTimerLabel] = useState("");
  const [timerSeconds, setTimerSeconds] = useState("60");
  const [, setTick] = useState(0);

  useEffect(() => {
    void core.refreshTimers();
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const running = core.state === "thinking" || core.state === "executing";
  const progress = useMemo(() => {
    if (!core.plan.length) return 0;
    return Math.min(1, core.activeStep / core.plan.length);
  }, [core.activeStep, core.plan.length]);

  const execute = () => {
    if (!command.trim() || core.busy) return;
    void core.runCommand(command);
  };

  const addTimer = () => {
    const seconds = Math.max(1, Math.floor(Number(timerSeconds) || 0));
    if (!seconds) return;
    void core.createTimer(timerLabel.trim() || "Reminder", seconds);
    setTimerLabel("");
  };

  const pendingTimers = core.timers.filter((t) => t.status === "pending");

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topbar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>PILOT MODE</Text>
            <Text style={styles.subtitle}>
              Hands-on-the-controls view: every plan, action and result, with a stop button always
              in reach.
            </Text>
          </View>
          <Chip
            label={core.mode === "remote" ? "CORE" : "SIM"}
            tone={core.mode === "remote" ? "ok" : "warn"}
          />
        </View>

        <Segmented
          options={[
            { id: "talk", label: "Talk to KHAN" },
            { id: "pilot", label: "Pilot the machine" },
          ]}
          value={core.assistantMode}
          onChange={(id) => core.setAssistantMode(id as "talk" | "pilot")}
        />

        <View style={styles.orbWrap}>
          <Orb state={core.state} size={200} active={running} />
          <Text
            style={[
              styles.stateLabel,
              { color: core.state === "error" ? colors.err : colors.cyan },
            ]}
          >
            {stateLabel(core.state)}
          </Text>
          <Text style={styles.heard}>
            {core.taskId ? `SESSION ${core.taskId.slice(0, 8).toUpperCase()}` : "STANDBY"}
            {core.plan.length ? ` · STEP ${core.activeStep}/${core.plan.length}` : ""}
          </Text>
        </View>

        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${Math.round(progress * 100)}%` },
              running ? { backgroundColor: colors.blue } : null,
            ]}
          />
        </View>

        <View style={styles.command}>
          <TextInput
            value={command}
            onChangeText={setCommand}
            placeholder="Give KHAN AI a task to execute..."
            placeholderTextColor={colors.muted}
            style={styles.commandInput}
            multiline
          />
          <View style={styles.examples}>
            {EXAMPLES.map((example) => (
              <Pressable key={example} style={styles.example} onPress={() => setCommand(example)}>
                <Text style={styles.exampleText}>{example}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.commandActions}>
            <Btn
              label="Execute"
              kind="primary"
              icon={<Play size={14} color="#041018" />}
              disabled={core.busy || !command.trim()}
              onPress={execute}
              style={styles.executeBtn}
            />
            <Btn
              label="Stop"
              icon={<Square size={13} color={colors.text} />}
              disabled={!running && !core.taskId}
              onPress={() => void core.stopTask()}
            />
            <Btn
              label="E-Stop"
              kind="danger"
              icon={<ShieldAlert size={14} color={colors.err} />}
              onPress={() => void core.emergencyStop()}
            />
            <Btn
              label="Resume"
              icon={<RotateCcw size={13} color={colors.text} />}
              onPress={() => void core.resumeTasks()}
            />
          </View>
          <Text style={styles.stopNote}>
            Stop halts the current task. E-Stop halts everything on the core at once. Resume clears
            the stop flags so new tasks can be scheduled again.
          </Text>
        </View>

        {core.approvals.length > 0 ? (
          <Panel title={`Approval queue (${core.approvals.length})`}>
            {core.approvals.map((a) => (
              <View key={a.id} style={styles.approval}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.approvalAction}>{a.action}</Text>
                  <Mono style={styles.approvalArgs}>{JSON.stringify(a.arguments ?? {}, null, 2)}</Mono>
                </View>
                <View style={styles.approvalActions}>
                  <Btn
                    label="Reject"
                    kind="danger"
                    small
                    icon={<X size={13} color={colors.err} />}
                    onPress={() => core.resolveApproval(a.id, false)}
                  />
                  <Btn
                    label="Approve"
                    kind="primary"
                    small
                    icon={<Check size={13} color="#041018" />}
                    onPress={() => core.resolveApproval(a.id, true)}
                  />
                </View>
              </View>
            ))}
          </Panel>
        ) : null}

        <Panel title="Live task registry">
          <View style={styles.registryRow}>
            <Chip
              label={`RUNNING ${core.taskRegistry.running.length}`}
              tone={core.taskRegistry.running.length ? "ok" : "muted"}
            />
            <Chip
              label={`ACTIVE ${core.taskRegistry.active.length}`}
              tone={core.taskRegistry.active.length ? "cyan" : "muted"}
            />
            <Chip
              label={`STOPPED ${core.taskRegistry.cancelled.length}`}
              tone={core.taskRegistry.cancelled.length ? "warn" : "muted"}
            />
          </View>
          <Text style={styles.muted}>
            {core.mode === "remote"
              ? "Live view of the KHAN AI core task registry - what is running right now and what was stopped."
              : "SIM CORE does not run a real task registry. Connect to a KHAN AI core to see live task state."}
          </Text>
        </Panel>

        <Panel
          title="Action timeline"
          right={<Text style={styles.panelCount}>{core.timeline.length} events</Text>}
        >
          {core.timeline.length === 0 ? (
            <Text style={styles.muted}>
              Nothing has run yet. Give a task above - every plan, tool call and result lands here
              in order.
            </Text>
          ) : (
            core.timeline.slice(0, 60).map((entry) => (
              <View key={entry.id} style={styles.timelineRow}>
                <View
                  style={[
                    styles.timelineDot,
                    {
                      backgroundColor:
                        entry.tone === "error"
                          ? colors.err
                          : entry.tone === "warn"
                            ? colors.warn
                            : entry.tone === "success"
                              ? colors.ok
                              : colors.cyan,
                    },
                  ]}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.timelineTitle}>{entry.title}</Text>
                  {entry.detail ? (
                    <Text style={styles.timelineDetail} numberOfLines={3}>
                      {entry.detail}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.timelineTime}>{entry.time}</Text>
              </View>
            ))
          )}
        </Panel>

        <Panel
          title="Reminders & timers"
          right={
            <Pressable onPress={() => void core.refreshTimers()} style={styles.iconBtn}>
              <ChevronRight size={14} color={colors.cyan} />
            </Pressable>
          }
        >
          <View style={styles.timerForm}>
            <TextInput
              value={timerLabel}
              onChangeText={setTimerLabel}
              placeholder="Reminder"
              placeholderTextColor={colors.muted}
              style={[styles.timerInput, { flex: 1 }]}
            />
            <TextInput
              value={timerSeconds}
              onChangeText={setTimerSeconds}
              placeholder="sec"
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              style={[styles.timerInput, { width: 72 }]}
            />
            <Btn
              label="Set"
              kind="primary"
              small
              icon={<AlarmClock size={13} color="#041018" />}
              onPress={addTimer}
            />
          </View>
          {pendingTimers.length === 0 ? (
            <Text style={styles.muted}>No reminders pending.</Text>
          ) : (
            pendingTimers.map((t) => {
              const remaining = Math.max(0, Number(t.remaining_seconds ?? 0));
              const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
              const ss = String(remaining % 60).padStart(2, "0");
              return (
                <View key={t.id} style={styles.timerRow}>
                  <Radio size={13} color={colors.warn} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.timerLabel}>{t.label}</Text>
                    <Text style={styles.timerMeta}>{mm}:{ss} remaining</Text>
                  </View>
                  <Pressable onPress={() => void core.cancelTimer(t.id)} style={styles.iconBtn}>
                    <Trash2 size={14} color={colors.err} />
                  </Pressable>
                </View>
              );
            })
          )}
        </Panel>

        <Panel title="Voice control">
          <View style={styles.voiceRow}>
            <Chip
              label={core.listening ? "MIC OPEN" : "MIC CLOSED"}
              tone={core.listening ? "ok" : "muted"}
              icon={
                core.listening ? (
                  <Mic size={11} color={colors.ok} />
                ) : (
                  <MicOff size={11} color={colors.muted} />
                )
              }
            />
            <Chip label={`WAKE: ${core.wakeWord.toUpperCase()}`} tone="cyan" />
            <Chip
              label={core.handsFree ? "HANDS-FREE" : "PUSH TO TALK"}
              tone={core.handsFree ? "ok" : "muted"}
              icon={<Hand size={11} color={core.handsFree ? colors.ok : colors.muted} />}
            />
          </View>
          <Text style={styles.muted}>
            {core.lastHeard ? `Last heard: "${core.lastHeard}"` : "No speech captured yet."} In
            hands-free mode KHAN AI keeps the microphone open and only answers after the wake word.
          </Text>
          <View style={styles.voiceActions}>
            <Btn
              label={core.handsFree ? "Hands-free ON" : "Hands-free OFF"}
              kind={core.handsFree ? "primary" : "ghost"}
              onPress={() => core.setHandsFree(!core.handsFree)}
            />
            <Btn
              label="Speak result"
              icon={<Volume2 size={13} color={colors.text} />}
              disabled={!core.finalAnswer}
              onPress={() => void core.speak(core.finalAnswer)}
            />
          </View>
        </Panel>

        <Panel title="Live activity">
          {core.logs.length === 0 ? (
            <Text style={styles.muted}>No activity yet.</Text>
          ) : (
            core.logs.slice(0, 30).map((l) => (
              <LogRow key={l.id} kind={l.kind} text={l.text} time={l.time} tone={l.tone} />
            ))
          )}
        </Panel>

        <View style={styles.footer}>
          <Text style={styles.footerText}>
            KHAN AI // PILOT - EXECUTION IS ALWAYS VISIBLE AND ALWAYS STOPPABLE
          </Text>
          <Text style={styles.footerText}>
            Desktop control, screen reading and window control run on the machine where the KHAN AI
            core is running.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  topbar: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 10 },
  title: { color: colors.text, fontSize: 16, fontWeight: "800", letterSpacing: 3 },
  subtitle: { color: colors.muted, fontSize: 10, marginTop: 3, lineHeight: 15 },
  orbWrap: { alignItems: "center", marginVertical: 8 },
  stateLabel: { fontSize: 12, letterSpacing: 4, fontWeight: "800", marginTop: 2 },
  heard: { color: colors.muted, fontSize: 9, letterSpacing: 1, marginTop: 4, fontFamily: "monospace" },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.06)",
    marginBottom: 12,
    overflow: "hidden",
  },
  progressFill: { height: "100%", backgroundColor: colors.ok, borderRadius: 2 },
  command: {
    backgroundColor: colors.panel,
    borderColor: colors.brd,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    marginBottom: 12,
  },
  commandInput: { color: colors.text, fontSize: 14, minHeight: 48, textAlignVertical: "top" },
  examples: { gap: 6, marginTop: 6 },
  example: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: "rgba(255,255,255,0.03)",
  },
  exampleText: { color: colors.muted, fontSize: 10 },
  commandActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  stopNote: { color: colors.muted, fontSize: 9, marginTop: 8, lineHeight: 13 },
  executeBtn: { flex: 1 },
  approval: {
    flexDirection: "row",
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  approvalAction: { color: colors.warn, fontSize: 12, fontWeight: "700" },
  approvalArgs: { marginTop: 4 },
  approvalActions: { gap: 6, justifyContent: "center" },
  panelCount: { color: colors.muted, fontSize: 10 },
  registryRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 },
  timelineRow: {
    flexDirection: "row",
    gap: 9,
    alignItems: "flex-start",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  timelineDot: { width: 7, height: 7, borderRadius: 4, marginTop: 4 },
  timelineTitle: { color: colors.text, fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  timelineDetail: { color: colors.muted, fontSize: 10, marginTop: 2, lineHeight: 14 },
  timelineTime: { color: colors.muted, fontSize: 9, fontFamily: "monospace" },
  timerForm: { flexDirection: "row", gap: 8, marginBottom: 10 },
  timerInput: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 12,
  },
  timerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  timerLabel: { color: colors.text, fontSize: 12, fontWeight: "600" },
  timerMeta: { color: colors.muted, fontSize: 9, marginTop: 2, fontFamily: "monospace" },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  voiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 },
  voiceActions: { flexDirection: "row", gap: 8, marginTop: 10 },
  muted: { color: colors.muted, fontSize: 11, marginTop: 6, lineHeight: 16 },
  footer: { marginTop: 10, gap: 4 },
  footerText: { color: colors.muted, fontSize: 9, letterSpacing: 0.8, lineHeight: 14 },
});
