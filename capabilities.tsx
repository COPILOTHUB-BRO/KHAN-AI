import React, { useEffect } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Brain, Sparkles, Wrench } from "lucide-react-native";

import { colors } from "@/constants/theme";
import { Btn, Chip, Empty, Panel, Tag } from "@/components/ui";
import { useCore } from "@/lib/store";

const SUMMARIES: { id: string; title: string; blurb: string; examples: string[] }[] = [
  {
    id: "orchestrator",
    title: "Soch aur plan",
    blurb:
      "Aapki baat samajh kar usse steps mein todta hai, sahi specialist ko kaam deta hai aur phir check karta hai ki kaam hua ya nahi.",
    examples: ["Is project ko aaj complete karo", "3 steps ka plan bana do"],
  },
  {
    id: "pc",
    title: "Computer control",
    blurb:
      "Applications kholta hai, commands chalata hai, files manage karta hai, screen padhta hai aur mouse/keyboard control karta hai.",
    examples: ["VS Code kholo", "Desktop ka folder bana do", "System screenshot lo"],
  },
  {
    id: "research",
    title: "Web research",
    blurb:
      "Internet par search karta hai, pages padhta hai, sources cross-check karta hai aur ek saaf report likhta hai.",
    examples: ["Top 5 Python frameworks compare karo", "Aaj ki tech news batao"],
  },
  {
    id: "coding",
    title: "Coding agent",
    blurb:
      "Project folders banata hai, production-quality code likhta hai, chalata hai, errors padhta hai aur fix karta hai.",
    examples: ["Chhota portfolio website bana do", "Is script ka error fix karo"],
  },
  {
    id: "file",
    title: "File management",
    blurb:
      "Files padhta hai, likhta hai, rename/move/delete karta hai, search karta hai aur documents convert karta hai.",
    examples: ["Documents mein saare PDF list karo", "Report ka file rename karo"],
  },
  {
    id: "comms",
    title: "Communication",
    blurb:
      "Email, message aur professional drafts likhta hai aur review ke liye file mein save karta hai.",
    examples: ["Client ko ek email draft karo", "Follow-up message banao"],
  },
  {
    id: "memory",
    title: "Long-term memory",
    blurb:
      "Aapki preferences, projects aur decisions yaad rakhta hai aur semantic search se dhoondta hai.",
    examples: ["Yaad rakhho main VS Code use karta hoon", "Mera koi project batao"],
  },
  {
    id: "monitor",
    title: "System monitor",
    blurb:
      "CPU, RAM, disk aur running processes live monitor karta hai aur abnormality flag karta hai.",
    examples: ["System slow kyun hai?", "RAM kitni use ho rahi hai?"],
  },
  {
    id: "qa",
    title: "Quality assurance",
    blurb:
      "Har task ke baad verify karta hai aur honestly batata hai ki kya hua aur kya nahi hua.",
    examples: ["Jo bana woh sach me chal raha hai?"],
  },
];

export default function CapabilitiesScreen() {
  const core = useCore();
  const router = useRouter();

  useEffect(() => {
    void core.loadCapabilities();
  }, []);

  const groups = core.capabilities.length ? core.capabilities : [];
  const totalTools = groups.reduce((n, g) => n + g.tools.length, 0);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>KHAN AI KYA KAR SAKTA HAI</Text>
      <Text style={styles.sub}>
        Ye list live hai - core ke apne tool registry aur agent catalogue se bani hai. Jo tool aapke machine par
        available hai, wahi yahan dikhega.
      </Text>

      <View style={styles.statRow}>
        <Chip label={`${groups.length || core.agents.length} AGENTS`} tone="cyan" />
        <Chip label={`${totalTools} TOOLS`} tone="cyan" />
        <Chip
          label={core.brain.mode === "llm" ? "LIVE LLM" : "OFFLINE RULES"}
          tone={core.brain.mode === "llm" ? "ok" : "warn"}
        />
      </View>

      {core.capabilitiesLoading ? (
        <Empty text="Capability catalogue load ho raha hai..." />
      ) : null}

      {SUMMARIES.map((summary) => {
        const live = groups.find((g) => g.id === summary.id);
        const tools = live?.tools ?? [];
        return (
          <Panel
            key={summary.id}
            title={live?.title ?? summary.title}
            right={
              tools.length ? (
                <Tag label={`${tools.length} tools`} tone="cyan" />
              ) : (
                <Tag label="core only" tone="muted" />
              )
            }
          >
            <Text style={styles.blurb}>{summary.blurb}</Text>
            <Text style={styles.examplesLabel}>JISE BOL SAKTE HAIN</Text>
            <View style={styles.examples}>
              {summary.examples.map((ex) => (
                <Text key={ex} style={styles.example}>
                  - {ex}
                </Text>
              ))}
            </View>
            {tools.length ? (
              <View style={styles.tools}>
                {tools.map((tool) => (
                  <View key={tool.name} style={styles.toolRow}>
                    <Text style={styles.toolName}>{tool.name}</Text>
                    <Text style={styles.toolDesc}>{tool.description}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Panel>
        );
      })}

      <Panel title="Har kaam ka flow" right={<Wrench size={13} color={colors.cyan} />}>
        <Text style={styles.blurb}>
          1. Aap normal baat mein request karte ho.{"\n"}
          2. Orchestrator usse steps mein todta hai aur sahi specialist agent chunta hai.{"\n"}
          3. Har step ka tool output live activity panel mein dikhta hai.{"\n"}
          4. Koi destructive ya risky action approval maangta hai - bina aapke approve ke kuch nahi hota.{"\n"}
          5. QA agent verify karta hai aur honest report milta hai.
        </Text>
      </Panel>

      <Panel title="Aur bhi" right={<Sparkles size={13} color={colors.cyan} />}>
        {[
          ["Voice", "Mic se baat kijiye, jawab awaaz mein suniye (Edge TTS free, ya Gemini/ElevenLabs)."],
          ["Memory", "Preferences aur past kaam yaad rehta hai - semantic search ke saath."],
          ["Approvals", "Delete, permissions, sending - sab operator ke approve ke baad hi hota hai."],
          ["Self improvement", "Apni galtiyon ka analysis karke khud workflow sudhaarta hai."],
          ["Monitoring", "Live CPU / RAM / disk / processes, aur threat level."],
          ["Offline mode", "Bina key ke bhi deterministic rule engine chalta hai (clearly labelled)."],
        ].map(([title, desc]) => (
          <View key={title} style={styles.extraRow}>
            <Text style={styles.extraTitle}>{title}</Text>
            <Text style={styles.extraDesc}>{desc}</Text>
          </View>
        ))}
      </Panel>

      <Panel title="Aaj ka brain" right={<Brain size={13} color={colors.cyan} />}>
        <Text style={styles.blurb}>
          Provider: {core.brain.provider} {"\n"}
          Model: {core.brain.model || "-"} {"\n"}
          {core.brain.note ?? ""}
        </Text>
        <View style={{ height: 10 }} />
        <Btn label="Open conversation" onPress={() => router.push("/(tabs)/chat")} />
      </Panel>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.2, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, marginBottom: 12, lineHeight: 16 },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  blurb: { color: colors.text, fontSize: 12.5, lineHeight: 19 },
  examplesLabel: { color: colors.muted, fontSize: 9, letterSpacing: 1.4, marginTop: 10, marginBottom: 5 },
  examples: { gap: 3 },
  example: { color: colors.cyan, fontSize: 11.5, lineHeight: 17 },
  tools: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
    paddingTop: 10,
    gap: 8,
  },
  toolRow: {},
  toolName: { color: colors.cyan, fontSize: 11, fontFamily: "monospace" },
  toolDesc: { color: colors.muted, fontSize: 10.5, marginTop: 2, lineHeight: 15 },
  extraRow: { paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.05)" },
  extraTitle: { color: colors.text, fontSize: 12.5, fontWeight: "700" },
  extraDesc: { color: colors.muted, fontSize: 11, marginTop: 3, lineHeight: 16 },
});
