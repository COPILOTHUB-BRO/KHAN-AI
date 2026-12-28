import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { ArrowLeft, Mic, MicOff, Radio, Send, Users, Volume2, VolumeX } from "lucide-react-native";
import { useRouter } from "expo-router";

import { Orb } from "@/components/Orb";
import { Btn, Chip } from "@/components/ui";
import { colors, stateLabel } from "@/constants/theme";
import { useCore } from "@/lib/store";

const timeOf = (value?: string) => {
  if (!value) return "";
  const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

export default function RoomScreen() {
  const core = useCore();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 1000;

  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    void core.loadRoom();
  }, [core]);

  useEffect(() => {
    if (core.roomMessages.length) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  }, [core.roomMessages.length]);

  const online = core.roomPresence?.online ?? 0;
  const offline = core.mode !== "remote";

  const send = async () => {
    const value = text.trim();
    if (!value || core.roomBusy) return;
    setText("");
    await core.sendRoomMessage(value);
  };

  const listen = async () => {
    if (listening || core.listening) {
      core.stopListening();
      setListening(false);
      return;
    }
    core.stopSpeaking();
    setListening(true);
    const started = await core.startListening((spoken) => {
      setText(spoken);
      void core.sendRoomMessage(spoken);
    });
    if (!started) setListening(false);
  };

  const timeline = useMemo(() => core.timeline.slice(0, 24), [core.timeline]);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      {/* ------------------------------------------------------------ head */}
      <View style={styles.head}>
        <Pressable style={styles.iconBtn} onPress={() => router.back()} accessibilityRole="button">
          <ArrowLeft size={16} color={colors.text} />
        </Pressable>
        <View style={styles.headCopy}>
          <Text style={styles.headTitle}>{core.roomName.toUpperCase()} ROOM</Text>
          <Text style={styles.headSub}>
            {offline
              ? "Core offline - the room needs the KHAN AI core to be shared"
              : "Shared live - everyone here talks to the same agent"}
          </Text>
        </View>
        <View style={styles.headRight}>
          <Chip
            label={`${online} ONLINE`}
            tone={online ? "ok" : "muted"}
            icon={<Users size={11} color={online ? colors.ok : colors.muted} />}
          />
          <Chip
            label={core.mode === "remote" ? "CORE" : "SIM"}
            tone={core.mode === "remote" ? "ok" : "warn"}
            icon={<Radio size={11} color={core.mode === "remote" ? colors.ok : colors.warn} />}
          />
        </View>
      </View>

      <View style={[styles.body, wide && styles.bodyWide]}>
        {/* ------------------------------------------------------- thread */}
        <View style={[styles.threadPane, wide && styles.threadPaneWide]}>
          <ScrollView
            ref={scrollRef}
            style={styles.thread}
            contentContainerStyle={styles.threadContent}
            keyboardShouldPersistTaps="handled"
          >
            {offline ? (
              <View style={styles.banner}>
                <Text style={styles.bannerText}>
                  The KHAN AI core is not reachable from this browser, so the shared room is
                  unavailable. Start the core (khan-core) and reload - the messages, presence and
                  the agent itself all live there.
                </Text>
              </View>
            ) : null}

            {core.roomMessages.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>The room is quiet</Text>
                <Text style={styles.emptyText}>
                  Say something - KHAN AI will answer here for everyone in the room.
                </Text>
              </View>
            ) : (
              core.roomMessages.map((m) => {
                const agent = m.role === "assistant";
                return (
                  <View key={m.id} style={[styles.row, agent && styles.rowAgent]}>
                    <View style={[styles.bubble, agent ? styles.bubbleAgent : styles.bubbleUser]}>
                      <View style={styles.bubbleHead}>
                        <Text style={[styles.author, agent && { color: colors.cyan }]}>
                          {m.author || "KHAN AI"}
                        </Text>
                        <Text style={styles.stamp}>{timeOf(m.created_at)}</Text>
                      </View>
                      <Text style={styles.bubbleText}>{m.content}</Text>
                    </View>
                  </View>
                );
              })
            )}
            {core.roomBusy ? (
              <View style={[styles.row, styles.rowAgent]}>
                <View style={[styles.bubble, styles.bubbleAgent]}>
                  <Text style={styles.typing}>soch raha hoon...</Text>
                </View>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.composer}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={offline ? "Connect the core to speak in the room..." : "Talk to KHAN AI..."}
              placeholderTextColor={colors.muted}
              style={styles.input}
              multiline
              onSubmitEditing={() => void send()}
            />
            <Btn
              label=""
              kind={listening ? "danger" : "ghost"}
              onPress={() => void listen()}
              disabled={offline}
              icon={
                listening ? (
                  <MicOff size={16} color={colors.err} />
                ) : (
                  <Mic size={16} color={colors.text} />
                )
              }
              style={styles.iconAction}
            />
            <Btn
              label=""
              kind="primary"
              onPress={() => void send()}
              disabled={core.roomBusy || !text.trim() || offline}
              icon={<Send size={16} color="#041018" />}
              style={styles.iconAction}
            />
          </View>

          <View style={styles.toolbar}>
            <Pressable
              style={[styles.toolBtn, core.handsFree && styles.toolBtnOn]}
              onPress={() => core.setHandsFree(!core.handsFree)}
            >
              <Text style={[styles.toolText, core.handsFree && { color: colors.cyan }]}>
                {core.handsFree ? "Hands-free" : "Push to talk"}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.toolBtn, core.speechEnabled && styles.toolBtnOn]}
              onPress={() => core.setSpeechEnabled(!core.speechEnabled)}
            >
              {core.speechEnabled ? (
                <Volume2 size={13} color={colors.cyan} />
              ) : (
                <VolumeX size={13} color={colors.muted} />
              )}
              <Text style={[styles.toolText, core.speechEnabled && { color: colors.cyan }]}>
                Voice out
              </Text>
            </Pressable>
            <Chip label={`WAKE: ${core.wakeWord.toUpperCase()}`} tone="muted" small />
            {core.lastHeard ? <Text style={styles.heard}>"{core.lastHeard}"</Text> : null}
          </View>
        </View>

        {/* ------------------------------------------------------- side pane */}
        <View style={[styles.side, wide && styles.sideWide]}>
          <View style={styles.orbWrap}>
            <Orb state={listening ? "listening" : core.state} size={wide ? 190 : 150} />
            <Text style={styles.orbState}>{stateLabel(listening ? "listening" : core.state)}</Text>
          </View>

          <View style={styles.sidePanel}>
            <Text style={styles.sideTitle}>ACTION TIMELINE</Text>
            {timeline.length === 0 ? (
              <Text style={styles.sideMuted}>
                Nothing running yet. Tasks executed from the console show up here live.
              </Text>
            ) : (
              timeline.map((entry) => (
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
                      <Text style={styles.timelineDetail} numberOfLines={2}>
                        {entry.detail}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.timelineTime}>{entry.time}</Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.sidePanel}>
            <Text style={styles.sideTitle}>ROOM PRESENCE</Text>
            <Text style={styles.sideMuted}>
              {offline
                ? "Presence is reported by the core. Connect the core to see who is here."
                : `${online} visitor${online === 1 ? "" : "s"} in the room right now. The count comes from the core's live event feed - it is not simulated.`}
            </Text>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(34,211,238,0.14)",
    backgroundColor: "#080b12",
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  headCopy: { flex: 1 },
  headTitle: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  headSub: { color: colors.muted, fontSize: 10, marginTop: 2 },
  headRight: { flexDirection: "row", gap: 6, alignItems: "center" },
  body: { flex: 1 },
  bodyWide: { flexDirection: "row" },
  threadPane: { flex: 1 },
  threadPaneWide: { flex: 1, borderRightWidth: 1, borderRightColor: "rgba(34,211,238,0.10)" },
  thread: { flex: 1 },
  threadContent: { padding: 14, gap: 10, paddingBottom: 20 },
  banner: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(251,191,36,0.3)",
    backgroundColor: "rgba(251,191,36,0.08)",
  },
  bannerText: { color: colors.warn, fontSize: 11.5, lineHeight: 17 },
  empty: { alignItems: "center", gap: 6, paddingVertical: 40 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  emptyText: { color: colors.muted, fontSize: 12, textAlign: "center", maxWidth: 320, lineHeight: 18 },
  row: { flexDirection: "row" },
  rowAgent: { justifyContent: "flex-start" },
  bubble: { maxWidth: "86%", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  bubbleAgent: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.brd,
  },
  bubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: "rgba(34,211,238,0.12)",
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.28)",
  },
  bubbleHead: { flexDirection: "row", gap: 8, alignItems: "center", marginBottom: 4 },
  author: { color: colors.text, fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },
  stamp: { color: colors.muted, fontSize: 9, fontFamily: "monospace" },
  bubbleText: { color: colors.text, fontSize: 13.5, lineHeight: 20 },
  typing: { color: colors.muted, fontSize: 12, fontStyle: "italic" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(34,211,238,0.14)",
    backgroundColor: "#080b12",
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    maxHeight: 110,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  iconAction: { paddingHorizontal: 14, paddingVertical: 11 },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.10)",
    backgroundColor: "#080b12",
    flexWrap: "wrap",
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  toolBtnOn: { borderColor: "rgba(34,211,238,0.4)", backgroundColor: "rgba(34,211,238,0.08)" },
  toolText: { color: colors.muted, fontSize: 10, letterSpacing: 0.6 },
  heard: { color: colors.muted, fontSize: 10, fontStyle: "italic", flex: 1 },
  side: { padding: 12, gap: 12 },
  sideWide: { width: 330 },
  orbWrap: { alignItems: "center", gap: 2 },
  orbState: { color: colors.cyan, fontSize: 11, letterSpacing: 3, fontWeight: "800" },
  sidePanel: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.brd,
    backgroundColor: colors.panel,
    padding: 12,
    gap: 6,
  },
  sideTitle: { color: colors.cyan, fontSize: 10, letterSpacing: 1.8, fontWeight: "800" },
  sideMuted: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  timelineRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  timelineDot: { width: 6, height: 6, borderRadius: 3, marginTop: 4 },
  timelineTitle: { color: colors.text, fontSize: 11, fontWeight: "700" },
  timelineDetail: { color: colors.muted, fontSize: 10, marginTop: 1, lineHeight: 14 },
  timelineTime: { color: colors.muted, fontSize: 9, fontFamily: "monospace" },
});
