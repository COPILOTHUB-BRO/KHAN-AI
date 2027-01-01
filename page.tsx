"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bot, ChevronDown, Wrench } from "lucide-react";

import { AppShell } from "@/components/khan/shell";
import { Chip, Panel, Tag } from "@/components/khan/ui";
import { useCore } from "@/lib/khan/store";

export default function AgentsPage() {
  const core = useCore();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    void core.loadCapabilities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = core.capabilities.length
    ? core.capabilities
    : core.agents.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        tools: a.tools.map((name) => ({ name, description: "", parameters: {} })),
      }));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        tools: g.tools.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            (t.description ?? "").toLowerCase().includes(q) ||
            g.title.toLowerCase().includes(q) ||
            g.description.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.tools.length > 0 || g.title.toLowerCase().includes(q));
  }, [groups, query]);

  const totalTools = groups.reduce((n, g) => n + g.tools.length, 0);

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-4 p-4 lg:p-6">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[12px] font-bold uppercase tracking-[0.28em] text-[#22d3ee]">
                Can do
              </h1>
              <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-[#6b7c93]">
                KHAN AI is not one model - it is an orchestrator plus a team of specialists, each
                with its own tool set. This is the roster the running core reports.
              </p>
            </div>
            <div className="flex gap-2">
              <Chip label={`${groups.length} AGENTS`} tone="cyan" />
              <Chip label={`${totalTools} TOOLS`} tone="muted" />
            </div>
          </div>

          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agents and tools..."
            className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[13px] text-[#dbe7f3] outline-none placeholder:text-[#4d5c70] focus:border-[#22d3ee]/50"
          />
        </header>

        <div className="space-y-3">
          {filtered.length === 0 ? (
            <Panel title="No matches">
              <p className="text-[12px] text-[#6b7c93]">
                Nothing in the roster matches &quot;{query}&quot;.
              </p>
            </Panel>
          ) : null}

          {filtered.map((group) => {
            const expanded = open === group.id || Boolean(query);
            return (
              <Panel
                key={group.id}
                title={group.title}
                right={
                  <button
                    type="button"
                    onClick={() => setOpen(expanded && !query ? null : group.id)}
                    className="flex items-center gap-1 text-[10px] text-[#22d3ee]"
                  >
                    {group.tools.length} tools
                    <ChevronDown
                      className={`size-3 transition-transform ${expanded ? "rotate-180" : ""}`}
                    />
                  </button>
                }
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#22d3ee]/25 bg-[#22d3ee]/10">
                    <Bot className="size-4 text-[#22d3ee]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-bold text-[#dbe7f3]">{group.title}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-[#6b7c93]">
                      {group.description}
                    </p>
                  </div>
                </div>

                {expanded ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {group.tools.map((tool) => (
                      <div
                        key={tool.name}
                        className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
                      >
                        <p className="flex items-center gap-1.5 font-mono text-[11.5px] text-[#22d3ee]">
                          <Wrench className="size-3" />
                          {tool.name}
                        </p>
                        {tool.description ? (
                          <p className="mt-1 text-[11px] leading-relaxed text-[#6b7c93]">
                            {tool.description}
                          </p>
                        ) : null}
                        {tool.parameters && Object.keys(tool.parameters).length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {Object.keys(tool.parameters).map((p) => (
                              <Tag key={p} label={p} tone="cyan" />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </Panel>
            );
          })}
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-[#22d3ee]/25 bg-[#22d3ee]/[0.06] px-4 py-3">
          <p className="text-[12px] text-[#6b7c93]">
            Want to see it work? Run a task in the console and watch these tools fire.
          </p>
          <Link
            href="/console"
            className="rounded-full bg-[#22d3ee] px-4 py-2 text-[12px] font-semibold text-[#041018] transition-colors hover:bg-[#67e8f9]"
          >
            Open console
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
