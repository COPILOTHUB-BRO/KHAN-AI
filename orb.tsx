"use client";

import * as React from "react";

import type { OrbState } from "@/lib/khan/types";

const HOLO = ["#22d3ee", "#3b82f6", "#a78bfa", "#e879f9", "#fbbf24"];

const STATE_ACCENT: Record<OrbState, string> = {
  idle: "#22d3ee",
  listening: "#fbbf24",
  thinking: "#a78bfa",
  executing: "#3b82f6",
  speaking: "#34d399",
  error: "#f87171",
};

const STATE_SPEED: Record<OrbState, number> = {
  idle: 1,
  listening: 1.6,
  thinking: 2.1,
  executing: 1.8,
  speaking: 1.3,
  error: 0.6,
};

export const STATE_LABEL: Record<OrbState, string> = {
  idle: "READY",
  listening: "LISTENING",
  thinking: "THINKING",
  executing: "EXECUTING",
  speaking: "SPEAKING",
  error: "ERROR",
};

/**
 * The holographic reactive orb.
 *
 * Pure SVG + CSS animation: a breathing core, two counter-rotating dashed
 * rings, a gyroscope ellipse, orbiting particles and a sweep needle. The
 * colour and the speed follow the assistant state, so the whole HUD reads
 * the state at a glance.
 */
export function Orb({
  state,
  size = 190,
  active = false,
}: {
  state: OrbState;
  size?: number;
  active?: boolean;
}) {
  const accent = STATE_ACCENT[state] ?? "#22d3ee";
  const speed = STATE_SPEED[state] ?? 1;
  const dim = state === "idle" && !active;
  const c = size / 2;

  const particles = React.useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const angle = (i / 7) * Math.PI * 2;
        const radius = c - 30;
        return {
          x: c + Math.cos(angle) * radius,
          y: c + Math.sin(angle) * radius,
          r: 1.6 + (i % 3) * 0.7,
          color: HOLO[i % HOLO.length],
        };
      }),
    [c],
  );

  return (
    <div
      className="relative select-none"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {/* halo */}
      <div
        className="k-orb-breathe absolute inset-0 rounded-full"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${accent}22 0%, transparent 62%)`,
          filter: "blur(2px)",
        }}
      />

      {/* listening wave rings */}
      {state === "listening" ? (
        <>
          <div
            className="k-orb-wave absolute inset-[12%] rounded-full border"
            style={{ borderColor: accent }}
          />
          <div
            className="k-orb-wave k-orb-wave-delay absolute inset-[20%] rounded-full border"
            style={{ borderColor: accent }}
          />
        </>
      ) : null}

      {/* clockwise dashed ring */}
      <svg
        className="k-orb-spin absolute inset-0"
        style={{ animationDuration: `${4200 / speed}ms` }}
        viewBox={`0 0 ${size} ${size}`}
      >
        <circle
          cx={c}
          cy={c}
          r={c - 6}
          fill="none"
          stroke={accent}
          strokeOpacity={dim ? 0.2 : 0.6}
          strokeWidth={1}
          strokeDasharray="2 12"
          strokeLinecap="round"
        />
      </svg>

      {/* counter-clockwise dashed ring */}
      <svg
        className="k-orb-spin-reverse absolute inset-0"
        style={{ animationDuration: `${6500 / speed}ms` }}
        viewBox={`0 0 ${size} ${size}`}
      >
        <circle
          cx={c}
          cy={c}
          r={c - 16}
          fill="none"
          stroke="#a78bfa"
          strokeOpacity={dim ? 0.16 : 0.5}
          strokeWidth={1}
          strokeDasharray="18 26"
        />
      </svg>

      {/* gyroscope ellipse */}
      <svg
        className="k-orb-tilt absolute inset-0"
        style={{ animationDuration: `${2600 / speed}ms` }}
        viewBox={`0 0 ${size} ${size}`}
      >
        <ellipse
          cx={c}
          cy={c}
          rx={c - 22}
          ry={c - 22}
          fill="none"
          stroke="#22d3ee"
          strokeOpacity={dim ? 0.2 : 0.55}
          strokeWidth={1.1}
        />
      </svg>

      {/* orbiting particles + sweep needle */}
      <svg
        className="k-orb-spin absolute inset-0"
        style={{ animationDuration: `${4200 / speed}ms` }}
        viewBox={`0 0 ${size} ${size}`}
      >
        {particles.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={p.r}
            fill={p.color}
            opacity={dim ? 0.35 : 0.95}
          />
        ))}
        <line
          x1={c}
          y1={c}
          x2={c}
          y2={c - (c - 12)}
          stroke={accent}
          strokeWidth={1.4}
          strokeOpacity={dim ? 0.35 : 0.85}
        />
      </svg>

      {/* core */}
      <svg className="k-orb-breathe absolute inset-0" viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <radialGradient id="khanCore" cx="36%" cy="30%" r="76%">
            <stop offset="0" stopColor="#ffffff" stopOpacity={0.98} />
            <stop offset="0.3" stopColor={accent} stopOpacity={0.9} />
            <stop offset="0.72" stopColor="#a78bfa" stopOpacity={0.45} />
            <stop offset="1" stopColor="#05070c" stopOpacity={0.95} />
          </radialGradient>
        </defs>
        <circle cx={c} cy={c} r={c - 46} fill="url(#khanCore)" />
        <circle
          cx={c}
          cy={c}
          r={c - 46}
          fill="none"
          stroke={accent}
          strokeOpacity={dim ? 0.25 : 0.6}
          strokeWidth={1}
        />
        <circle cx={c - 8} cy={c - 10} r={3.2} fill="#ffffff" opacity={0.9} />
      </svg>
    </div>
  );
}
