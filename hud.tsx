"use client";

import {
  Activity,
  Brain,
  Cpu,
  Fingerprint,
  HardDrive,
  MemoryStick,
  Mic,
  Timer,
  Waves,
} from "lucide-react";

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
  const items = [
    { icon: Timer, label: "LOCAL", value: clock, tone: "plain" as const },
    { icon: Fingerprint, label: "NODE", value: "KHA-CORE-01", tone: "plain" as const },
    {
      icon: Brain,
      label: "NEURAL LINK",
      value: brainMode === "llm" ? brainLabel.toUpperCase() : "OFFLINE",
      tone: brainMode === "llm" ? ("ok" as const) : ("bad" as const),
    },
    {
      icon: Waves,
      label: "AUDIO",
      value: audioLabel,
      tone: audioOk ? ("ok" as const) : ("bad" as const),
    },
    {
      icon: Mic,
      label: "STT",
      value: sttLabel,
      tone: sttOk ? ("ok" as const) : ("bad" as const),
    },
    { icon: Cpu, label: "CPU", value: `${cpu.toFixed(0)}%`, tone: "plain" as const },
    { icon: MemoryStick, label: "RAM", value: `${ram.toFixed(0)}%`, tone: "plain" as const },
    { icon: HardDrive, label: "DISK", value: `${disk.toFixed(0)}%`, tone: "plain" as const },
    {
      icon: Activity,
      label: "PENDING",
      value: String(pending),
      tone: pending > 0 ? ("bad" as const) : ("plain" as const),
    },
  ];

  return (
    <div className="overflow-x-auto border-y border-white/[0.06] bg-[#080b12]/70">
      <div className="flex min-w-max items-center gap-5 px-4 py-2">
        {items.map((item) => {
          const color =
            item.tone === "ok"
              ? "#34d399"
              : item.tone === "bad"
                ? "#f87171"
                : "#dbe7f3";
          return (
            <div key={item.label} className="flex items-center gap-1.5">
              <item.icon className="size-3 text-[#6b7c93]" />
              <span className="text-[9px] uppercase tracking-[0.18em] text-[#6b7c93]">
                {item.label}
              </span>
              <span className="text-[10px] font-bold tracking-[0.08em]" style={{ color }}>
                {item.value}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
