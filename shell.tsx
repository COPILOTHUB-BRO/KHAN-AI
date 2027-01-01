"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import {
  Bot,
  Brain,
  KeyRound,
  MessageSquare,
  Radio,
  Radar,
  ShieldAlert,
  Users,
} from "lucide-react";

import { Chip } from "@/components/khan/ui";
import { useCore } from "@/lib/khan/store";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/console", label: "Console", icon: Radar, hint: "Execute tasks" },
  { href: "/chat", label: "Talk", icon: MessageSquare, hint: "Conversation" },
  { href: "/agents", label: "Can Do", icon: Brain, hint: "Agents & tools" },
  { href: "/memory", label: "Memory", icon: Brain, hint: "Long-term memory" },
  { href: "/uplink", label: "Uplink", icon: KeyRound, hint: "Provider keys" },
  { href: "/ops", label: "Ops", icon: ShieldAlert, hint: "Core & timers" },
  { href: "/room", label: "Room", icon: Radio, hint: "Live shared room" },
];

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <span className="flex size-9 items-center justify-center rounded-xl bg-[#22d3ee] text-[#041018] shadow-[0_0_24px_rgba(34,211,238,0.35)] transition-shadow group-hover:shadow-[0_0_32px_rgba(34,211,238,0.55)]">
        <Bot className="size-5" />
      </span>
      {!compact ? (
        <span className="leading-tight">
          <span className="block text-[14px] font-bold tracking-[0.22em] text-[#e6eef7]">
            KHAN AI
          </span>
          <span className="block text-[9px] tracking-[0.16em] text-[#4d5c70]">
            TACTICAL CORE // AGENT
          </span>
        </span>
      ) : null}
    </Link>
  );
}

export function StatusChips({ className }: { className?: string }) {
  const core = useCore();
  const brainLabel =
    core.brain.provider === "offline-fallback" ? "SIM CORE" : core.brain.provider;
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Chip
        label={brainLabel.toUpperCase()}
        tone={core.brain.mode === "llm" ? "ok" : "warn"}
      />
      <Chip
        label={core.mode === "remote" ? "CORE ONLINE" : "CORE SIM"}
        tone={core.mode === "remote" ? "ok" : "warn"}
      />
      <Chip
        label={core.threat}
        tone={core.threat === "ELEVATED" ? "err" : core.threat === "ACTIVE" ? "warn" : "ok"}
      />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const core = useCore();

  return (
    <div className="flex min-h-screen flex-col bg-[#05070c] text-[#dbe7f3]">
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#05070c]/85 backdrop-blur-xl">
        <div className="flex items-center justify-between gap-4 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-4">
            <Brand />
          </div>
          <StatusChips className="hidden sm:flex" />
          <div className="flex items-center gap-2">
            <Link
              href="/room"
              className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium text-[#8b9bb0] transition-colors hover:border-[#22d3ee]/40 hover:text-[#22d3ee]"
            >
              <Users className="size-3" />
              {core.roomPresence?.online ?? 0} online
            </Link>
            <Link
              href="/console"
              className="rounded-full bg-[#22d3ee] px-3.5 py-1.5 text-[11px] font-semibold text-[#041018] transition-colors hover:bg-[#67e8f9]"
            >
              Console
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="sticky top-[61px] hidden h-[calc(100vh-61px)] w-60 shrink-0 border-r border-white/[0.06] bg-[#080b12]/50 p-3 lg:block">
          <nav className="flex flex-col gap-0.5">
            {NAV.map((item) => {
              const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-150",
                    active
                      ? "bg-[#22d3ee]/10 text-[#22d3ee]"
                      : "text-[#6b7c93] hover:bg-white/[0.04] hover:text-[#dbe7f3]",
                  )}
                >
                  <item.icon className="size-4" />
                  <span className="flex-1">
                    <span className="block text-[12.5px] font-medium tracking-wide">{item.label}</span>
                    <span className="block text-[9.5px] uppercase tracking-[0.12em] opacity-60">
                      {item.hint}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-5 rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#22d3ee]">Core</p>
            <p className="mt-1 break-all font-mono text-[10px] text-[#6b7c93]">
              {core.baseUrl || "not configured"}
            </p>
            <p className="mt-2 text-[10.5px] leading-relaxed text-[#7d8ea3]">
              {core.mode === "remote"
                ? "Live core connected - agents, tools and memory are active."
                : "SIM CORE active - the offline rule engine answers honestly."}
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1 pb-20 lg:pb-0">{children}</main>
      </div>

      {/* mobile navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-1 overflow-x-auto border-t border-white/[0.07] bg-[#080b12]/95 px-2 py-1.5 backdrop-blur-xl lg:hidden">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-w-[62px] flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[9px] font-semibold uppercase tracking-[0.1em]",
                active ? "text-[#22d3ee]" : "text-[#6b7c93]",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
