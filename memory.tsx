import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Search, Trash2 } from "lucide-react-native";

import { colors } from "@/constants/theme";
import { Btn, Empty, Field, Panel, Segmented, Tag } from "@/components/ui";
import { useCore } from "@/lib/store";

const CATEGORIES = ["general", "preference", "project", "conversation", "task", "decision"];

export default function MemoryScreen() {
  const core = useCore();
  const [text, setText] = useState("");
  const [category, setCategory] = useState("general");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<typeof core.memories | null>(null);

  const visible = useMemo(() => {
    if (!results) return core.memories;
    return results;
  }, [results, core.memories]);

  const save = async () => {
    if (!text.trim()) return;
    await core.addMemory(text.trim(), category);
    setText("");
  };

  const search = async () => {
    if (!query.trim()) {
      setResults(null);
      return;
    }
    const found = await core.searchMemories(query.trim());
    setResults(found);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>MEMORY CENTER</Text>
      <Text style={styles.sub}>
        Long-term memory with semantic search. Entries live in the core database - the app only ever sees the
        text you store.
      </Text>

      <Panel title="Store a memory">
        <Segmented
          options={CATEGORIES.map((c) => ({ id: c, label: c.slice(0, 6).toUpperCase() }))}
          value={category}
          onChange={setCategory}
        />
        <View style={{ height: 10 }} />
        <Field
          value={text}
          onChangeText={setText}
          placeholder="Remember something about the user..."
        />
        <Btn label="Save memory" kind="primary" onPress={save} disabled={!text.trim()} />
      </Panel>

      <Panel
        title={`Stored memories (${visible.length})`}
        right={
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <Search size={13} color={colors.muted} />
          </View>
        }
      >
        <Field value={query} onChangeText={setQuery} placeholder="Search memories..." />
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
          <Btn label="Search" small onPress={search} />
          <Btn label="Clear" small onPress={() => { setQuery(""); setResults(null); }} />
        </View>

        {visible.length === 0 ? (
          <Empty text="No memories stored yet." />
        ) : (
          visible.map((m) => (
            <View key={m.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Tag label={m.category} tone="cyan" />
                <Text style={styles.rowText}>{m.content}</Text>
              </View>
              <Btn
                label="Delete"
                kind="danger"
                small
                icon={<Trash2 size={13} color={colors.err} />}
                onPress={() => core.deleteMemory(m.id)}
              />
            </View>
          ))
        )}
      </Panel>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, marginBottom: 12, lineHeight: 16 },
  row: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },
  rowText: { color: colors.text, fontSize: 12, marginTop: 5 },
});
