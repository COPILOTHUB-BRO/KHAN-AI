import React, { useEffect, useRef, useState } from "react";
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
import { Eraser, Hand, Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from "lucide-react-native";
import { useRouter } from "expo-router";

import { colors, stateLabel } from "@/constants/theme";
import { Orb } from "@/components/Orb";
import { Btn, Chip } from "@/components/ui";
import { useCore } from "@/lib/store";

export default function ChatScreen() {
  const core = useCore();
  const router = useRouter();
  const [text, setText] = useState("");
  const [openers, setOpeners] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await core.conversationOpeners();
      setOpeners(res.openers);
      setSuggestions(res.suggestions);
    })();
  }, []);

  const send = async (message: string) => {
    const value = message.trim();
    if (!value || core.chatBusy) return;
    setText("");
    await core.chat(value);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
  };

  /**
   * Voice input. Tapping the mic interrupts KHAN AI while it is speaking
   * (barge-in) and, in hands-free mode, keeps the microphone open.
   */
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
      void send(spoken);
    });
    if (!started) setListening(false);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heading}>CONVERSATION</Text>
            <Text style={styles.sub}>
              KHAN AI aapse baat karta hai - aapki language mein, aur pichhli baat yaad rakhta hai.
            </Text>
          </View>
          <Pressable style={styles.iconBtn} onPress={() => router.push("/room")}>
            <Text style={styles.iconGlyph}>ROOM</Text>
          </Pressable>
          <Pressable style={styles.iconBtn} onPress={core.clearChat}>
            <Eraser size={16} color={colors.muted} />
          </Pressable>
        </View>

        <View style={styles.statusRow}>
          <Chip
            label={core.mode === "remote" ? "VIA CORE" : "ON DEVICE"}
            tone={core.mode === "remote" ? "ok" : "warn"}
          />
          <Chip label={`BRAIN: ${core.brain.provider.toUpperCase()}`} tone="cyan" />
          {core.memories.length > 0 ? (
            <Chip label={`${core.memories.length} MEMORIES`} tone="muted" />
          ) : null}
          <Chip
            label={listening || core.listening ? "LISTENING" : stateLabel(core.state)}
            tone={listening || core.listening ? "ok" : "muted"}
          />
        </View>

        <View style={styles.orbWrap}>
          <Orb state={listening ? "listening" : core.state} size={130} />
          {core.lastHeard ? (
            <Text style={styles.heard} numberOfLines={2}>
              "{core.lastHeard}"
            </Text>
          ) : null}
        </View>

        {core.chatMessages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyTitle}>Kya chal raha hai?</Text>
            <Text style={styles.emptyText}>
              Seedha baat kijiye - kuch poochni hai, kuch karwana hai, ya bas plan discuss karna hai.
            </Text>
            {openers.map((opener) => (
              <Pressable key={opener} style={styles.opener} onPress={() => send(opener)}>
                <Sparkles size={13} color={colors.cyan} />
                <Text style={styles.openerText}>{opener}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={styles.thread}>
            {core.chatMessages.map((m) => (
              <View key={m.id} style={styles.bubbleRow}>
                {m.role === "assistant" ? (
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>K</Text>
                  </View>
                ) : null}
                <View
                  style={[
                    styles.bubble,
                    m.role === "user" ? styles.bubbleUser : styles.bubbleAgent,
                  ]}
                >
                  <Text style={styles.bubbleText}>{m.text}</Text>
                  <View style={styles.bubbleMeta}>
                    <Text style={styles.metaText}>{m.time}</Text>
                    {m.model ? <Text style={styles.metaText}> · {m.model}</Text> : null}
                  </View>
                </View>
              </View>
            ))}
            {core.chatBusy ? (
              <View style={styles.bubbleRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>K</Text>
                </View>
                <View style={[styles.bubble, styles.bubbleAgent]}>
                  <Text style={styles.typing}>soch raha hoon...</Text>
                </View>
              </View>
            ) : null}
          </View>
        )}

        {core.chatMessages.length > 0 && suggestions.length > 0 ? (
          <View style={styles.suggestions}>
            {suggestions.map((s) => (
              <Pressable key={s} style={styles.suggestion} onPress={() => send(s)}>
                <Text style={styles.suggestionText}>{s}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.toolbar}>
        <Pressable
          style={[styles.toolBtn, core.handsFree && styles.toolBtnOn]}
          onPress={() => core.setHandsFree(!core.handsFree)}
        >
          <Hand size={14} color={core.handsFree ? colors.cyan : colors.muted} />
          <Text style={[styles.toolText, core.handsFree && { color: colors.cyan }]}>
            {core.handsFree ? "Hands-free" : "Push to talk"}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.toolBtn, core.speechEnabled && styles.toolBtnOn]}
          onPress={() => core.setSpeechEnabled(!core.speechEnabled)}
        >
          {core.speechEnabled ? (
            <Volume2 size={14} color={colors.cyan} />
          ) : (
            <VolumeX size={14} color={colors.muted} />
          )}
          <Text style={[styles.toolText, core.speechEnabled && { color: colors.cyan }]}>Voice out</Text>
        </Pressable>
        <Pressable style={styles.toolBtn} onPress={() => core.stopSpeaking()}>
          <VolumeX size={14} color={colors.muted} />
          <Text style={styles.toolText}>Quiet</Text>
        </Pressable>
        <Chip label={`WAKE: ${core.wakeWord.toUpperCase()}`} tone="muted" small />
      </View>

      <View style={styles.composer}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="KHAN AI se baat kijiye..."
          placeholderTextColor={colors.muted}
          style={styles.input}
          multiline
        />
        <Btn
          label=""
          kind={listening ? "danger" : "primary"}
          onPress={listen}
          icon={
            listening ? (
              <MicOff size={16} color={colors.err} />
            ) : (
              <Mic size={16} color="#041018" />
            )
          }
          style={styles.iconAction}
        />
        <Btn
          label=""
          kind="primary"
          onPress={() => send(text)}
          disabled={core.chatBusy || !text.trim()}
          icon={<Send size={16} color="#041018" />}
          style={styles.iconAction}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  content: { padding: 12, paddingBottom: 20 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, lineHeight: 16 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  iconGlyph: { color: colors.muted, fontSize: 9, fontWeight: "700" },
  statusRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  orbWrap: { alignItems: "center", marginVertical: 4 },
  heard: {
    color: colors.muted,
    fontSize: 10,
    fontStyle: "italic",
    marginTop: 2,
    textAlign: "center",
    maxWidth: 260,
  },
  emptyWrap: { alignItems: "center", paddingTop: 18, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: "700" },
  emptyText: {
    color: colors.muted,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  opener: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.22)",
    backgroundColor: "rgba(34,211,238,0.06)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: "100%",
    marginBottom: 6,
  },
  openerText: { color: colors.text, fontSize: 12, flex: 1 },
  thread: { gap: 10, marginTop: 12 },
  bubbleRow: { flexDirection: "row", gap: 8, alignItems: "flex-end" },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#041018", fontSize: 12, fontWeight: "900" },
  bubble: { flex: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  bubbleAgent: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.brd,
  },
  bubbleUser: { backgroundColor: "rgba(34,211,238,0.14)", borderWidth: 1, borderColor: "rgba(34,211,238,0.3)" },
  bubbleText: { color: colors.text, fontSize: 13.5, lineHeight: 20 },
  bubbleMeta: { flexDirection: "row", marginTop: 5 },
  metaText: { color: colors.muted, fontSize: 9 },
  typing: { color: colors.muted, fontSize: 12, fontStyle: "italic" },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  suggestion: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  suggestionText: { color: colors.muted, fontSize: 11 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(34,211,238,0.14)",
    backgroundColor: "#080b12",
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(34,211,238,0.10)",
    backgroundColor: "#080b12",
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
});
