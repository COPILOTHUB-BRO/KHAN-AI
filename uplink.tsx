import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Activity, Eye, EyeOff, KeyRound, ShieldCheck, Trash2, Volume2 } from "lucide-react-native";

import { colors } from "@/constants/theme";
import { Btn, Empty, Field, Mono, Panel, StatusPill, Tag } from "@/components/ui";
import { core } from "@/lib/api";
import { useCore } from "@/lib/store";

function KeyCard({ entry }: { entry: { name: string; label: string; configured: boolean; hint: string; masked: string; source: string } }) {
  const store = useCore();
  const [value, setValue] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const bind = async () => {
    if (!value.trim()) return;
    setBusy(true);
    await store.saveKey(entry.name, value.trim());
    setValue("");
    setBusy(false);
  };

  const clear = async () => {
    setBusy(true);
    await store.clearKey(entry.name);
    setBusy(false);
  };

  const test = async () => {
    setBusy(true);
    setResult(null);
    const res = await store.testKey(entry.name);
    setResult(res);
    setBusy(false);
  };

  return (
    <View style={styles.keyCard}>
      <View style={styles.keyHead}>
        <View style={styles.keyTitle}>
          <KeyRound size={14} color={colors.cyan} />
          <Text style={styles.keyLabel}>{entry.label}</Text>
        </View>
        <StatusPill ok={entry.configured} label={entry.configured ? "CONFIGURED" : "MISSING"} />
      </View>

      {entry.configured ? (
        <View style={styles.keyMasked}>
          <Mono>{entry.masked || "********"}</Mono>
          <Text style={styles.muted}>source: {entry.source}</Text>
        </View>
      ) : null}

      <View style={styles.keyInputRow}>
        <Field
          value={value}
          onChangeText={setValue}
          placeholder={entry.configured ? "Replace key..." : "Paste API key here"}
          secure={!visible}
          autoCapitalize="none"
          style={styles.keyInput}
        />
        <Pressable style={styles.eyeBtn} onPress={() => setVisible((v) => !v)}>
          {visible ? <EyeOff size={15} color={colors.muted} /> : <Eye size={15} color={colors.muted} />}
        </Pressable>
      </View>

      <View style={styles.keyActions}>
        <Btn
          label="Bind"
          kind="primary"
          small
          disabled={busy || !value.trim()}
          icon={<ShieldCheck size={13} color="#041018" />}
          onPress={bind}
        />
        <Btn label="Test" small icon={<Activity size={13} color={colors.text} />} onPress={test} disabled={busy} />
        {entry.configured ? (
          <Btn
            label="Clear"
            kind="danger"
            small
            icon={<Trash2 size={13} color={colors.err} />}
            onPress={clear}
            disabled={busy}
          />
        ) : null}
      </View>

      <Text style={styles.muted}>{entry.hint}</Text>
      {result ? (
        <View style={[styles.result, { borderColor: result.ok ? `${colors.ok}66` : `${colors.err}66` }]}>
          <Mono style={{ color: result.ok ? colors.ok : colors.err }}>{result.message}</Mono>
        </View>
      ) : null}
    </View>
  );
}

export default function UplinkScreen() {
  const store = useCore();
  const [models, setModels] = useState<{ id: string; label?: string; tier?: string }[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [voices, setVoices] = useState<{ id: string; name?: string; accent?: string; tone?: string }[]>([]);
  const [engine, setEngine] = useState<string>(String(store.settings.tts_engine ?? "edge"));
  const [selectedVoice, setSelectedVoice] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const res: any = await core.nvidiaModels();
        setModels(res.models ?? []);
        if (res.selected) setSelectedModel(res.selected);
      } catch {
        setModels([]);
      }
      try {
        const list: any[] = await core.voices(engine);
        setVoices(list);
        if (list?.[0]?.id) setSelectedVoice(list[0].id);
      } catch {
        setVoices([]);
      }
    })();
  }, [engine]);

  const changeEngine = async (next: string) => {
    setEngine(next);
    await store.saveSetting("tts_engine", next);
    try {
      const list: any[] = await core.voices(next);
      setVoices(list);
      const id = String(list?.[0]?.id ?? "");
      setSelectedVoice(id);
      if (next === "gemini") await store.saveSetting("gemini_voice_id", id);
      else if (next === "elevenlabs") await store.saveSetting("elevenlabs_voice_id", id);
      else await store.saveSetting("edge_voice", id);
    } catch {
      setVoices([]);
    }
  };

  const pickVoice = async (id: string) => {
    setSelectedVoice(id);
    if (engine === "gemini") await store.saveSetting("gemini_voice_id", id);
    else if (engine === "elevenlabs") await store.saveSetting("elevenlabs_voice_id", id);
    else await store.saveSetting("edge_voice", id);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>CREDENTIAL UPLINK</Text>
      <Text style={styles.sub}>
        Paste provider keys here. Secrets are stored by the core and never sent back to the app - only a
        configured flag and a masked preview cross the wire.
      </Text>

      <Panel title="Provider keys">
        {store.keys.length === 0 ? (
          <Empty text="No credential status available - connect the core to read it." />
        ) : (
          store.keys.map((entry) => <KeyCard key={entry.name} entry={entry} />)
        )}
      </Panel>

      <Panel title="NVIDIA NIM model" right={<Btn label="Sync" small onPress={() => void (async () => {
        const res: any = await core.nvidiaModels();
        setModels(res.models ?? []);
        if (res.selected) setSelectedModel(res.selected);
      })()} />}>
        {models.length === 0 ? (
          <Text style={styles.muted}>No model catalogue available.</Text>
        ) : (
          models.map((m) => {
            const active = m.id === selectedModel;
            return (
              <Pressable
                key={m.id}
                style={[styles.modelRow, active && styles.modelRowActive]}
                onPress={async () => {
                  setSelectedModel(m.id);
                  await store.saveSetting("nvidia_model", m.id);
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.modelLabel}>{m.label ?? m.id}</Text>
                  <Text style={styles.muted}>{m.id}</Text>
                </View>
                {m.tier ? <Tag label={m.tier} tone="cyan" /> : null}
              </Pressable>
            );
          })
        )}
      </Panel>

      <Panel title="Voice">
        <View style={styles.engineRow}>
          {["edge", "gemini", "elevenlabs"].map((id) => (
            <Pressable
              key={id}
              onPress={() => changeEngine(id)}
              style={[styles.engine, engine === id && styles.engineActive]}
            >
              <Text style={[styles.engineText, engine === id && { color: colors.cyan }]}>
                {id === "edge" ? "EDGE · FREE" : id.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
        {voices.map((v) => {
          const active = v.id === selectedVoice;
          return (
            <Pressable
              key={v.id}
              style={[styles.modelRow, active && styles.modelRowActive]}
              onPress={() => pickVoice(v.id)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.modelLabel}>{v.name ?? v.id}</Text>
                <Text style={styles.muted}>
                  {v.accent ?? v.tone ?? ""} {v.id}
                </Text>
              </View>
              {active ? <Volume2 size={14} color={colors.cyan} /> : null}
            </Pressable>
          );
        })}
        {voices.length === 0 ? <Text style={styles.muted}>No voices listed for this engine.</Text> : null}
      </Panel>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, marginBottom: 12, lineHeight: 16 },
  keyCard: {
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  keyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  keyTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  keyLabel: { color: colors.text, fontSize: 13, fontWeight: "700" },
  keyMasked: { flexDirection: "row", gap: 10, alignItems: "center", marginTop: 8 },
  keyInputRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  keyInput: { marginBottom: 0 },
  eyeBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  keyActions: { flexDirection: "row", gap: 8, marginTop: 8, marginBottom: 8 },
  muted: { color: colors.muted, fontSize: 10, marginTop: 4 },
  result: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    backgroundColor: "rgba(255,255,255,0.03)",
  },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "transparent",
  },
  modelRowActive: { borderColor: `${colors.cyan}55`, backgroundColor: "rgba(34,211,238,0.08)" },
  modelLabel: { color: colors.text, fontSize: 12, fontWeight: "600" },
  engineRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  engine: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
  },
  engineActive: { borderColor: `${colors.cyan}66`, backgroundColor: "rgba(34,211,238,0.10)" },
  engineText: { color: colors.muted, fontSize: 10, letterSpacing: 1, fontWeight: "700" },
});
