import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Bot,
  Brain,
  Cpu,
  Globe,
  KeyRound,
  Mic,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Orb } from "@/components/Orb";
import { Btn, Chip } from "@/components/ui";
import { colors, stateLabel } from "@/constants/theme";
import { useCore } from "@/lib/store";
import { room as roomApi, guestKey } from "@/lib/room";

const FEATURES = [
  {
    icon: Mic,
    title: "Voice in, voice out",
    body: "Push to talk or hands-free with a wake word. KHAN AI listens, thinks and answers out loud in your own language.",
  },
  {
    icon: Cpu,
    title: "It actually executes",
    body: "Files, folders, commands, research, system health - a real plan, real tools and a real result on the machine running the core.",
  },
  {
    icon: Radio,
    title: "Always visible, always stoppable",
    body: "Every plan, tool call and result lands in a live action timeline. Stop halts one task, E-Stop halts everything.",
  },
  {
    icon: Brain,
    title: "Long-term memory",
    body: "Preferences, projects and decisions are stored and recalled, so the conversation keeps its thread.",
  },
  {
    icon: ShieldCheck,
    title: "Honest by design",
    body: "No provider key means the offline engine says so plainly. Secrets are scrubbed before anything is sent to a model.",
  },
  {
    icon: Globe,
    title: "Yours to host",
    body: "Export the web build and serve it from any static host, or let the KHAN AI core serve it directly at /app.",
  },
];

export default function SiteScreen() {
  const core = useCore();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 960;

  const [online, setOnline] = useState<number | null>(null);

  useEffect(() => {
    if (core.mode !== "remote") return;
    // Joining registers this visitor with the core so the count is real.
    const poll = () =>
      void roomApi
        .join("lobby", guestKey())
        .then((p) => setOnline(p?.online ?? null))
        .catch(() => setOnline(null));
    poll();
    const timer = setInterval(poll, 8000);
    return () => clearInterval(timer);
  }, [core.mode]);

  const stats = useMemo(
    () => [
      {
        label: "Specialist agents",
        value: String(core.agents.length || core.capabilities.length || "—"),
        icon: Bot,
      },
      { label: "Live tools", value: String(core.capabilities.length || "—"), icon: Zap },
      { label: "Memories stored", value: String(core.memories.length), icon: Brain },
      {
        label: "People in the room",
        value: online === null ? "—" : String(online),
        icon: Users,
      },
    ],
    [core.agents.length, core.capabilities.length, core.memories.length, online],
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        {/* ------------------------------------------------------------ nav */}
        <View style={styles.nav}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Bot size={18} color="#041018" />
            </View>
            <Text style={styles.brandName}>KHAN AI</Text>
          </View>
          <View style={styles.navRight}>
            <Chip
              label={core.mode === "remote" ? "CORE ONLINE" : "SIM CORE"}
              tone={core.mode === "remote" ? "ok" : "warn"}
            />
            <Pressable
              style={styles.navLink}
              onPress={() => router.push("/(tabs)" as never)}
              accessibilityRole="link"
            >
              <Text style={styles.navLinkText}>Open the console</Text>
            </Pressable>
          </View>
        </View>

        {/* ----------------------------------------------------------- hero */}
        <View style={[styles.hero, wide && styles.heroWide]}>
          <View style={[styles.heroCopy, wide && styles.heroCopyWide]}>
            <Chip label="PERSONAL AI COLLEAGUE" tone="cyan" />
            <Text style={styles.heroTitle}>
              Think.{"\n"}Execute.{"\n"}Create.{"\n"}
              <Text style={styles.heroAccent}>Control.</Text>
            </Text>
            <Text style={styles.heroBody}>
              KHAN AI is not a chatbot window. It is an agent that works on your machine - it
              speaks, listens, plans, runs tools and shows you every step while it does.
            </Text>
            <View style={styles.heroActions}>
              <Btn
                label="Enter the live room"
                kind="primary"
                icon={<ArrowRight size={15} color="#041018" />}
                onPress={() => router.push("/room" as never)}
              />
              <Btn
                label="See what it can do"
                icon={<Sparkles size={14} color={colors.text} />}
                onPress={() => router.push("/(tabs)/capabilities" as never)}
              />
            </View>
            <View style={styles.heroNote}>
              <Activity size={12} color={colors.muted} />
              <Text style={styles.heroNoteText}>
                {core.mode === "remote"
                  ? "The KHAN AI core is reachable - live agents, tools and memory are active."
                  : "The core is not reachable from here, so the SIM CORE answers honestly. Connect a core for live execution."}
              </Text>
            </View>
          </View>

          <View style={[styles.heroVisual, wide && styles.heroVisualWide]}>
            <LinearGradient
              colors={["rgba(34,211,238,0.16)", "rgba(167,139,250,0.08)", "rgba(5,7,12,0)"]}
              style={styles.heroGlow}
            />
            <Orb state={core.state} size={wide ? 300 : 220} active={core.busy} />
            <Text style={[styles.heroState, { color: colors.cyan }]}>
              {stateLabel(core.state)}
            </Text>
            <View style={styles.stats}>
              {stats.map((s) => (
                <View key={s.label} style={styles.stat}>
                  <s.icon size={13} color={colors.cyan} />
                  <Text style={styles.statValue}>{s.value}</Text>
                  <Text style={styles.statLabel}>{s.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ------------------------------------------------------- features */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>WHAT KHAN AI ACTUALLY IS</Text>
          <View style={[styles.grid, wide && styles.gridWide]}>
            {FEATURES.map((f) => (
              <View key={f.title} style={[styles.card, wide && styles.cardWide]}>
                <View style={styles.cardIcon}>
                  <f.icon size={16} color={colors.cyan} />
                </View>
                <Text style={styles.cardTitle}>{f.title}</Text>
                <Text style={styles.cardBody}>{f.body}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ----------------------------------------------------- live strip */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>THE ROOM</Text>
          <View style={[styles.roomCard, wide && styles.roomCardWide]}>
            <View style={styles.roomCopy}>
              <Text style={styles.roomTitle}>One room. One agent. Everyone.</Text>
              <Text style={styles.roomBody}>
                The live room is a shared space. You talk, KHAN AI answers, and everyone else in
                the room sees the same conversation unfold in real time - with the action timeline
                open beside it.
              </Text>
              <View style={styles.roomActions}>
                <Btn
                  label="Open the room"
                  kind="primary"
                  icon={<ArrowRight size={14} color="#041018" />}
                  onPress={() => router.push("/room" as never)}
                />
                <Chip
                  label={
                    online === null
                      ? "PRESENCE UNAVAILABLE"
                      : `${online} ONLINE`
                  }
                  tone={online ? "ok" : "muted"}
                  icon={<Users size={11} color={online ? colors.ok : colors.muted} />}
                />
              </View>
            </View>
            <View style={styles.roomList}>
              {[
                ["Voice", "Talk to KHAN AI with the microphone open"],
                ["Live", "Plans and tool calls stream in as they happen"],
                ["Shared", "Every visitor sees the same room"],
                ["Safe", "Stop and E-Stop are always one tap away"],
              ].map(([k, v]) => (
                <View key={k} style={styles.roomRow}>
                  <Text style={styles.roomKey}>{k.toUpperCase()}</Text>
                  <Text style={styles.roomValue}>{v}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* --------------------------------------------------------- cta */}
        <View style={styles.cta}>
          <KeyRound size={16} color={colors.cyan} />
          <Text style={styles.ctaText}>
            Bring your own provider key in the Uplink tab, or run the core with one configured - the
            agent gets sharper, everything else stays the same.
          </Text>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>KHAN AI // EXPO + FASTAPI CORE // SELF-HOSTABLE</Text>
          <Text style={styles.footerText}>
            Desktop control and window automation run on the machine hosting the KHAN AI core.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  page: { padding: 18, paddingBottom: 60, gap: 34, maxWidth: 900, width: "100%", alignSelf: "center" },
  pageWide: { maxWidth: 1180, paddingHorizontal: 32 },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  brandName: { color: colors.text, fontSize: 15, fontWeight: "900", letterSpacing: 3 },
  navRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  navLink: { paddingVertical: 6, paddingHorizontal: 4 },
  navLinkText: { color: colors.muted, fontSize: 12 },
  hero: { gap: 26 },
  heroWide: { flexDirection: "row", alignItems: "center", gap: 40 },
  heroCopy: { gap: 12 },
  heroCopyWide: { flex: 1 },
  heroTitle: {
    color: colors.text,
    fontSize: 40,
    lineHeight: 48,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  heroAccent: { color: colors.cyan },
  heroBody: { color: colors.muted, fontSize: 14, lineHeight: 22, maxWidth: 520 },
  heroActions: { flexDirection: "row", gap: 10, flexWrap: "wrap", marginTop: 4 },
  heroNote: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 4 },
  heroNoteText: { color: colors.muted, fontSize: 11, flex: 1, lineHeight: 16 },
  heroVisual: { alignItems: "center", gap: 10 },
  heroVisualWide: { width: 380, justifyContent: "center" },
  heroGlow: { position: "absolute", width: 340, height: 340, borderRadius: 170 },
  heroState: { fontSize: 12, letterSpacing: 4, fontWeight: "800" },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" },
  stat: {
    alignItems: "center",
    gap: 2,
    minWidth: 92,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.brd,
    backgroundColor: colors.panel,
  },
  statValue: { color: colors.text, fontSize: 16, fontWeight: "800" },
  statLabel: { color: colors.muted, fontSize: 9, letterSpacing: 0.6, textAlign: "center" },
  section: { gap: 14 },
  sectionTitle: { color: colors.cyan, fontSize: 11, letterSpacing: 3, fontWeight: "800" },
  grid: { gap: 12 },
  gridWide: { flexDirection: "row", flexWrap: "wrap" },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.brd,
    backgroundColor: colors.panel,
    gap: 8,
  },
  cardWide: { width: "31.5%" },
  cardIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(34,211,238,0.12)",
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.28)",
  },
  cardTitle: { color: colors.text, fontSize: 14, fontWeight: "700" },
  cardBody: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  roomCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.brd,
    backgroundColor: colors.panel,
    padding: 18,
    gap: 16,
  },
  roomCardWide: { flexDirection: "row", gap: 30 },
  roomCopy: { flex: 1, gap: 10 },
  roomTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
  roomBody: { color: colors.muted, fontSize: 12.5, lineHeight: 19 },
  roomActions: { flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" },
  roomList: { gap: 8, minWidth: 220 },
  roomRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  roomKey: { color: colors.cyan, fontSize: 9.5, letterSpacing: 1.4, fontWeight: "800", width: 52 },
  roomValue: { color: colors.muted, fontSize: 11.5, flex: 1, lineHeight: 17 },
  cta: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.brd,
    backgroundColor: "rgba(34,211,238,0.05)",
  },
  ctaText: { color: colors.muted, fontSize: 12, flex: 1, lineHeight: 18 },
  footer: { gap: 4 },
  footerText: { color: colors.muted, fontSize: 9.5, letterSpacing: 0.8, lineHeight: 14 },
});
