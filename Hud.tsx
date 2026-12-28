import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Activity, Brain, Cpu, Fingerprint, HardDrive, MemoryStick, Mic, Timer, Waves } from "lucide-react-native";

import { colors } from "@/constants/theme";

function Item({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: "ok" | "bad";
}) {
  const color = tone === "ok" ? colors.ok : tone === "bad" ? colors.err : colors.text;
  return (
    <View style={styles.item}>
      {icon}
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color }]}>{value}</Text>
    </View>
  );
}

export function Hud({
  clock,
  brainMode,
  brainLabel,
  audioLabel,
  audioOk,
  sttLabel,
  sttOk,
  cpu,
  ram,
  disk,
  pending,
}: {
  clock: string;
  brainMode: string;
  brainLabel: string;
  audioLabel: string;
  audioOk: boolean;
  sttLabel: string;
  sttOk: boolean;
  cpu: number;
  ram: number;
  disk: number;
  pending: number;
}) {
  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        <Item icon={<Timer size={11} color={colors.muted} />} label="LOCAL" value={clock} />
        <Item
          icon={<Fingerprint size={11} color={colors.muted} />}
          label="NODE"
          value="KHA-CORE-01"
        />
        <Item
          icon={<Brain size={11} color={colors.muted} />}
          label="NEURAL LINK"
          value={brainMode === "llm" ? brainLabel.toUpperCase() : "OFFLINE"}
          tone={brainMode === "llm" ? "ok" : "bad"}
        />
        <Item
          icon={<Waves size={11} color={colors.muted} />}
          label="AUDIO"
          value={audioLabel}
          tone={audioOk ? "ok" : "bad"}
        />
        <Item
          icon={<Mic size={11} color={colors.muted} />}
          label="STT"
          value={sttLabel}
          tone={sttOk ? "ok" : "bad"}
        />
        <Item icon={<Cpu size={11} color={colors.muted} />} label="CPU" value={`${cpu.toFixed(0)}%`} />
        <Item
          icon={<MemoryStick size={11} color={colors.muted} />}
          label="RAM"
          value={`${ram.toFixed(0)}%`}
        />
        <Item
          icon={<HardDrive size={11} color={colors.muted} />}
          label="DISK"
          value={`${disk.toFixed(0)}%`}
        />
        <Item
          icon={<Activity size={11} color={colors.muted} />}
          label="PENDING"
          value={String(pending)}
          tone={pending > 0 ? "bad" : undefined}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "rgba(34,211,238,0.14)",
    backgroundColor: "rgba(8,11,18,0.85)",
  },
  row: { paddingHorizontal: 12, paddingVertical: 8, gap: 16, alignItems: "center" },
  item: { flexDirection: "row", alignItems: "center", gap: 5 },
  label: { color: colors.muted, fontSize: 9, letterSpacing: 1.4 },
  value: { fontSize: 10, fontWeight: "700", letterSpacing: 0.8 },
});
