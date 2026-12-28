import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Bot } from "lucide-react-native";

import { colors } from "@/constants/theme";
import { Panel, Tag } from "@/components/ui";
import { useCore } from "@/lib/store";

export default function AgentsScreen() {
  const core = useCore();

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>AGENT CENTER</Text>
      <Text style={styles.sub}>
        {core.agents.length} specialist agents available in the current core. Each one owns a tool set and a
        verification rule.
      </Text>

      {core.agents.length === 0 ? (
        <Panel title="Agent center">
          <Text style={styles.muted}>No agent catalogue loaded yet - pull the core online to fetch it.</Text>
        </Panel>
      ) : null}

      {core.agents.map((agent) => (
        <Panel key={agent.id} title={agent.title}>
          <View style={styles.cardHead}>
            <Bot size={15} color={colors.cyan} />
            <Text style={styles.cardId}>{agent.id.toUpperCase()}</Text>
          </View>
          <Text style={styles.desc}>{agent.description}</Text>
          <View style={styles.tools}>
            {agent.tools.map((tool) => (
              <Tag key={tool} label={tool} tone="cyan" />
            ))}
          </View>
        </Panel>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  heading: { color: colors.cyan, fontSize: 13, letterSpacing: 2.4, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 11, marginTop: 4, marginBottom: 12 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardId: { color: colors.cyan, fontSize: 10, letterSpacing: 1.6, fontWeight: "700" },
  desc: { color: colors.text, fontSize: 12, marginTop: 6, lineHeight: 17 },
  tools: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  muted: { color: colors.muted, fontSize: 12 },
});
