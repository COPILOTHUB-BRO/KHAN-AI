import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";

import { colors, mono, toneColor } from "@/constants/theme";

export function Panel({
  title,
  right,
  children,
  style,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.panel, style]}>
      <View style={styles.panelHead}>
        <Text style={styles.panelTitle}>{title.toUpperCase()}</Text>
        {right}
      </View>
      <View style={styles.panelBody}>{children}</View>
    </View>
  );
}

export function Chip({
  label,
  tone = "muted",
  icon,
  onPress,
  small,
}: {
  label: string;
  tone?: "muted" | "ok" | "warn" | "err" | "cyan";
  icon?: React.ReactNode;
  onPress?: () => void;
  small?: boolean;
}) {
  const palette: Record<string, string> = {
    muted: colors.muted,
    ok: colors.ok,
    warn: colors.warn,
    err: colors.err,
    cyan: colors.cyan,
  };
  const color = palette[tone] ?? colors.muted;
  const content = (
    <View
      style={[
        styles.chip,
        small && styles.chipSmall,
        { borderColor: `${color}55`, backgroundColor: `${color}14` },
      ]}
    >
      {icon}
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress}>{content}</Pressable> : content;
}

export function Btn({
  label,
  onPress,
  kind = "ghost",
  disabled,
  icon,
  small,
  style,
}: {
  label: string;
  onPress?: () => void;
  kind?: "ghost" | "primary" | "danger";
  disabled?: boolean;
  icon?: React.ReactNode;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg =
    kind === "primary" ? colors.cyan : kind === "danger" ? `${colors.err}22` : "rgba(255,255,255,0.04)";
  const fg = kind === "primary" ? "#041018" : kind === "danger" ? colors.err : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg, borderColor: kind === "primary" ? colors.cyan : `${fg}44` },
        disabled && { opacity: 0.4 },
        pressed && !disabled && { opacity: 0.75 },
        style,
      ]}
    >
      {icon}
      <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Tag({ label, tone = "muted" }: { label: string; tone?: "muted" | "ok" | "warn" | "err" | "cyan" }) {
  const palette: Record<string, string> = {
    muted: colors.muted,
    ok: colors.ok,
    warn: colors.warn,
    err: colors.err,
    cyan: colors.cyan,
  };
  const color = palette[tone] ?? colors.muted;
  return (
    <View style={[styles.tag, { borderColor: `${color}44`, backgroundColor: `${color}12` }]}>
      <Text style={[styles.tagText, { color }]}>{label}</Text>
    </View>
  );
}

export function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  const color = ok ? colors.ok : colors.err;
  return (
    <View style={[styles.pill, { borderColor: `${color}55`, backgroundColor: `${color}14` }]}>
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

export function Gauge({ label, value, suffix = "%" }: { label: string; value: number; suffix?: string }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const color = pct > 85 ? colors.err : pct > 60 ? colors.warn : colors.ok;
  return (
    <View style={styles.gauge}>
      <View style={styles.gaugeTop}>
        <Text style={styles.gaugeLabel}>{label}</Text>
        <Text style={[styles.gaugeValue, { color }]}>
          {pct.toFixed(0)}
          {suffix}
        </Text>
      </View>
      <View style={styles.gaugeTrack}>
        <View style={[styles.gaugeFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secure,
  multiline,
  keyboardType,
  autoCapitalize,
  style,
}: {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  keyboardType?: "default" | "numeric" | "url";
  autoCapitalize?: "none" | "sentences";
  style?: StyleProp<TextStyle>;
}) {
  return (
    <View style={styles.fieldWrap}>
      {label ? <Text style={styles.fieldLabel}>{label.toUpperCase()}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        secureTextEntry={secure}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        style={[styles.input, multiline && styles.inputMultiline, style]}
      />
    </View>
  );
}

export function Segmented({
  options,
  value,
  onChange,
}: {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <Pressable
            key={option.id}
            onPress={() => onChange(option.id)}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && { color: colors.cyan }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <Pressable style={styles.toggleRow} onPress={() => onChange(!value)}>
      <View style={[styles.toggleBox, value && { borderColor: colors.cyan, backgroundColor: `${colors.cyan}22` }]}>
        {value ? <Text style={styles.toggleMark}>✓</Text> : null}
      </View>
      <Text style={styles.toggleLabel}>{label}</Text>
    </Pressable>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={styles.empty}>
      <ActivityIndicator color={colors.muted} size="small" />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

export function Mono({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.mono, style]}>{children}</Text>;
}

export function LogRow({
  kind,
  text,
  time,
  tone,
}: {
  kind: string;
  text: string;
  time: string;
  tone?: string;
}) {
  return (
    <View style={styles.logRow}>
      <Text style={styles.logTime}>{time}</Text>
      <Text style={[styles.logKind, { color: toneColor(tone) }]}>{kind.toUpperCase()}</Text>
      <Text style={styles.logText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.panel,
    borderColor: colors.brd,
    borderWidth: 1,
    borderRadius: 14,
    marginBottom: 12,
    overflow: "hidden",
  },
  panelHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(34,211,238,0.10)",
    backgroundColor: "rgba(34,211,238,0.04)",
  },
  panelTitle: {
    color: colors.cyan,
    fontSize: 11,
    letterSpacing: 1.6,
    fontWeight: "700",
  },
  panelBody: { padding: 12 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipSmall: { paddingHorizontal: 7, paddingVertical: 3 },
  chipText: { fontSize: 10, letterSpacing: 1.1, fontWeight: "600" },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnSmall: { paddingHorizontal: 10, paddingVertical: 6 },
  btnText: { fontSize: 12, fontWeight: "700", letterSpacing: 0.6 },
  tag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  tagText: { fontSize: 10, letterSpacing: 0.8 },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: { fontSize: 10, letterSpacing: 1, fontWeight: "700" },
  gauge: { marginBottom: 10 },
  gaugeTop: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  gaugeLabel: { color: colors.muted, fontSize: 11, letterSpacing: 1.2 },
  gaugeValue: { fontSize: 12, fontWeight: "700" },
  gaugeTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.06)",
    overflow: "hidden",
  },
  gaugeFill: { height: "100%", borderRadius: 3 },
  fieldWrap: { marginBottom: 10 },
  fieldLabel: { color: colors.muted, fontSize: 10, letterSpacing: 1.3, marginBottom: 5 },
  input: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: colors.text,
    fontSize: 13,
  },
  inputMultiline: { minHeight: 84, textAlignVertical: "top" },
  segmented: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.03)",
    borderRadius: 10,
    padding: 3,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  segment: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center" },
  segmentActive: { backgroundColor: "rgba(34,211,238,0.14)" },
  segmentText: { color: colors.muted, fontSize: 11, letterSpacing: 0.8, fontWeight: "600" },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 },
  toggleBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  toggleMark: { color: colors.cyan, fontSize: 12, fontWeight: "900" },
  toggleLabel: { color: colors.text, fontSize: 12, flex: 1 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 18 },
  emptyText: { color: colors.muted, fontSize: 12 },
  mono: { fontFamily: mono, color: colors.text, fontSize: 11 },
  logRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.04)",
  },
  logTime: { color: colors.muted, fontSize: 10, fontFamily: mono, width: 62 },
  logKind: { fontSize: 9, letterSpacing: 0.8, width: 52, fontWeight: "700" },
  logText: { color: colors.text, fontSize: 11, flex: 1 },
});
