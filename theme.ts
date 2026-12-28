export const colors = {
  bg: "#05070c",
  bg2: "#080b12",
  panel: "rgba(14,19,30,0.82)",
  panelSolid: "#0e131e",
  brd: "rgba(34,211,238,0.18)",
  cyan: "#22d3ee",
  blue: "#3b82f6",
  purple: "#a78bfa",
  magenta: "#e879f9",
  text: "#dbe7f3",
  muted: "#6b7c93",
  ok: "#34d399",
  warn: "#fbbf24",
  err: "#f87171",
  dim: "rgba(255,255,255,0.06)",
};

export const mono = "monospace";

export const toneColor = (tone?: string) => {
  switch (tone) {
    case "success":
      return colors.ok;
    case "error":
      return colors.err;
    case "warn":
      return colors.warn;
    default:
      return colors.muted;
  }
};

/**
 * Holographic accent ramp used by the orb and the pilot console.
 * The gradient order is intentional: cool -> warm as the assistant gets
 * busier, so the whole HUD reads the state at a glance.
 */
export const holo = [
  colors.cyan,
  colors.blue,
  colors.purple,
  colors.magenta,
  colors.warn,
];

export const stateAccent = (state: string): string => {
  switch (state) {
    case "listening":
      return colors.warn;
    case "thinking":
      return colors.purple;
    case "executing":
      return colors.blue;
    case "speaking":
      return colors.ok;
    case "error":
      return colors.err;
    default:
      return colors.cyan;
  }
};

export const stateLabel = (state: string): string => {
  switch (state) {
    case "listening":
      return "LISTENING";
    case "thinking":
      return "THINKING";
    case "executing":
      return "EXECUTING";
    case "speaking":
      return "SPEAKING";
    case "error":
      return "ERROR";
    default:
      return "READY";
  }
};
