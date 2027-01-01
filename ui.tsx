"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

export type Tone = "muted" | "ok" | "warn" | "err" | "cyan";

export const TONE_CLASS: Record<Tone, string> = {
  muted: "text-[#8b9bb0] border-white/[0.09] bg-white/[0.04]",
  ok: "text-[#34d399] border-[#34d399]/30 bg-[#34d399]/[0.08]",
  warn: "text-[#fbbf24] border-[#fbbf24]/30 bg-[#fbbf24]/[0.08]",
  err: "text-[#f87171] border-[#f87171]/30 bg-[#f87171]/[0.08]",
  cyan: "text-[#22d3ee] border-[#22d3ee]/30 bg-[#22d3ee]/[0.08]",
};

export function Panel({
  title,
  right,
  children,
  className,
}: {
  title?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025] backdrop-blur-xl",
        className,
      )}
    >
      {title ? (
        <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#22d3ee]">
            {title}
          </h2>
          {right ? <div className="text-[10px] text-[#6b7c93]">{right}</div> : null}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Chip({
  label,
  tone = "muted",
  icon,
  onPress,
  small,
  className,
}: {
  label: string;
  tone?: Tone;
  icon?: React.ReactNode;
  onPress?: () => void;
  small?: boolean;
  className?: string;
}) {
  const content = (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-semibold uppercase tracking-[0.12em] whitespace-nowrap",
        small ? "px-2 py-0.5 text-[9px]" : "px-2.5 py-1 text-[10px]",
        TONE_CLASS[tone],
        className,
      )}
    >
      {icon}
      {label}
    </span>
  );
  if (onPress) {
    return (
      <button type="button" onClick={onPress} className="cursor-pointer">
        {content}
      </button>
    );
  }
  return content;
}

export function Btn({
  label,
  onPress,
  kind = "ghost",
  disabled,
  icon,
  small,
  className,
  type = "button",
}: {
  label?: string;
  onPress?: () => void;
  kind?: "ghost" | "primary" | "danger";
  disabled?: boolean;
  icon?: React.ReactNode;
  small?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-xl border font-semibold tracking-wide transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-40";
  const sizes = small ? "px-3 py-1.5 text-[11px]" : "px-4 py-2.5 text-[12px]";
  const kinds = {
    primary:
      "border-[#22d3ee] bg-[#22d3ee] text-[#041018] hover:bg-[#67e8f9] hover:shadow-[0_0_24px_rgba(34,211,238,0.35)]",
    danger:
      "border-[#f87171]/30 bg-[#f87171]/[0.08] text-[#f87171] hover:bg-[#f87171]/[0.16]",
    ghost:
      "border-white/[0.09] bg-white/[0.04] text-[#dbe7f3] hover:border-[#22d3ee]/35 hover:bg-[#22d3ee]/[0.08] hover:text-[#22d3ee]",
  }[kind];

  return (
    <button
      type={type}
      onClick={onPress}
      disabled={disabled}
      className={cn(base, sizes, kinds, className)}
    >
      {icon}
      {label}
    </button>
  );
}

export function Tag({ label, tone = "muted" }: { label: string; tone?: Tone }) {
  return (
    <span
      className={cn(
        "rounded-md border px-1.5 py-0.5 text-[10px] tracking-[0.08em]",
        TONE_CLASS[tone],
      )}
    >
      {label}
    </span>
  );
}

export function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.12em]",
        ok ? "border-[#34d399]/50 bg-[#34d399]/10 text-[#34d399]" : "border-[#f87171]/50 bg-[#f87171]/10 text-[#f87171]",
      )}
    >
      {label}
    </span>
  );
}

export function Gauge({ label, value, suffix = "%" }: { label: string; value: number; suffix?: string }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const color = pct > 85 ? "#f87171" : pct > 60 ? "#fbbf24" : "#34d399";
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[10px] tracking-[0.16em] text-[#6b7c93]">{label}</span>
        <span className="text-[11px] font-bold" style={{ color }}>
          {pct.toFixed(0)}
          {suffix}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  secure,
  multiline,
  type = "text",
  className,
  autoFocus,
}: {
  label?: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  type?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const shared = cn(
    "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-[13px] text-[#dbe7f3] outline-none placeholder:text-[#4d5c70] focus:border-[#22d3ee]/50",
    className,
  );
  return (
    <label className="mb-3 block">
      {label ? (
        <span className="mb-1.5 block text-[10px] uppercase tracking-[0.16em] text-[#6b7c93]">
          {label}
        </span>
      ) : null}
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          rows={3}
          className={cn(shared, "resize-none")}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          type={secure ? "password" : type}
          autoFocus={autoFocus}
          className={shared}
        />
      )}
    </label>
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
    <div className="flex rounded-xl border border-white/[0.08] bg-white/[0.03] p-1">
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={cn(
              "flex-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold tracking-wide transition-colors",
              active ? "bg-[#22d3ee]/15 text-[#22d3ee]" : "text-[#6b7c93] hover:text-[#dbe7f3]",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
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
    <button
      type="button"
      onClick={() => onChange(!value)}
      className="flex w-full items-center gap-2.5 py-1.5 text-left"
    >
      <span
        className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-black",
          value
            ? "border-[#22d3ee] bg-[#22d3ee]/20 text-[#22d3ee]"
            : "border-white/20 text-transparent",
        )}
      >
        ✓
      </span>
      <span className="text-[12px] text-[#dbe7f3]">{label}</span>
    </button>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center">
      <Loader2 className="size-4 animate-spin text-[#6b7c93]" />
      <p className="text-[12px] text-[#6b7c93]">{text}</p>
    </div>
  );
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <code className={cn("font-mono text-[11px] leading-relaxed text-[#dbe7f3]", className)}>
      {children}
    </code>
  );
}

export function LogRow({
  kind,
  text,
  time,
  tone = "info",
}: {
  kind: string;
  text: string;
  time: string;
  tone?: "info" | "success" | "error" | "warn";
}) {
  const color =
    tone === "success"
      ? "#34d399"
      : tone === "error"
        ? "#f87171"
        : tone === "warn"
          ? "#fbbf24"
          : "#22d3ee";
  return (
    <div className="flex items-start gap-2 border-b border-white/[0.04] py-1.5 last:border-0">
      <span className="w-[58px] shrink-0 font-mono text-[9.5px] text-[#4d5c70]">{time}</span>
      <span
        className="w-[52px] shrink-0 text-[9px] font-bold uppercase tracking-[0.1em]"
        style={{ color }}
      >
        {kind}
      </span>
      <span className="flex-1 text-[11.5px] leading-relaxed text-[#dbe7f3]">{text}</span>
    </div>
  );
}

export function TimelineRow({
  title,
  detail,
  time,
  tone = "info",
}: {
  title: string;
  detail?: string;
  time: string;
  tone?: "info" | "success" | "error" | "warn";
}) {
  const color =
    tone === "success"
      ? "#34d399"
      : tone === "error"
        ? "#f87171"
        : tone === "warn"
          ? "#fbbf24"
          : "#22d3ee";
  return (
    <div className="flex items-start gap-2.5 border-b border-white/[0.04] py-2 last:border-0">
      <span className="mt-1.5 size-[7px] shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] font-semibold tracking-wide text-[#dbe7f3]">{title}</p>
        {detail ? (
          <p className="mt-0.5 line-clamp-3 text-[10.5px] leading-relaxed text-[#6b7c93]">{detail}</p>
        ) : null}
      </div>
      <span className="shrink-0 font-mono text-[9.5px] text-[#4d5c70]">{time}</span>
    </div>
  );
}
