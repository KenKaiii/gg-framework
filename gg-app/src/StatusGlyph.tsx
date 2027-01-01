import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hotInk, ink, useThemeName } from "./studio-ink";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";
import type { SessionStatus } from "./agent";
import { Icon } from "./Icon";
import type { IconName } from "./icons";

export type { SessionStatus };

/** The short name: in rows, alerts and the tray. */
export const STATUS_WORD: Readonly<Record<SessionStatus, string>> = {
  run: "Working",
  ask: "Needs you",
  plan: "Plan ready",
  limited: "Hit a limit",
  bad: "Failed",
  ok: "Done",
  stop: "Stopped",
  idle: "Idle",
};

/** The long name: the mark's tooltip. */
export const STATUS_LONG: Readonly<Record<SessionStatus, string>> = {
  run: "Working",
  ask: "Waiting on your answer",
  plan: "Plan ready to review",
  limited: "Hit a usage or rate limit",
  bad: "Failed",
  ok: "Finished",
  stop: "Stopped",
  idle: "Idle",
};

const STATUS_ICON = {
  ask: "chat-dots",
  plan: "list",
  limited: "warn",
  ok: "checked",
  bad: "cross",
  stop: "stop",
} as const satisfies Record<Exclude<SessionStatus, "run" | "idle">, IconName>;

/** How long one mark crossfades into the next (`.g-in` / `.g-out` in Studio.css). */
const FADE_MS = 260;

type Activity = "ring" | "dots" | "wave";
const TURN = 2 * Math.PI;

// Filled contours survive a WebKit graphics restart that loses stroke widths.
function paintRing(g: CanvasRenderingContext2D, size: number, phase: number, tip: string): void {
  const c = size / 2;
  const r = size * 0.4;
  const half = Math.max(0.72, size * 0.0625);
  const start = phase - Math.PI / 2;
  const end = start + TURN * (size <= 10 ? 0.34 : 0.46 + 0.13 * Math.sin(phase));
  g.globalAlpha = 0.24;
  g.beginPath();
  g.arc(c, c, r + half, 0, TURN);
  g.arc(c, c, r - half, TURN, 0, true);
  g.fill();
  g.globalAlpha = 1;
  g.beginPath();
  g.arc(c, c, r + half, start, end);
  g.arc(c + Math.cos(end) * r, c + Math.sin(end) * r, half, end, end + Math.PI);
  g.arc(c, c, r - half, end, start, true);
  g.arc(c + Math.cos(start) * r, c + Math.sin(start) * r, half, start + Math.PI, start + TURN);
  g.fill();
  g.fillStyle = tip;
  g.beginPath();
  g.arc(c + Math.cos(end) * r, c + Math.sin(end) * r, half, 0, TURN);
  g.fill();
}

function paintWave(g: CanvasRenderingContext2D, size: number, phase: number, dots: boolean): void {
  const count = dots ? 3 : 4;
  const step = size / count;
  const radius = step * 0.32;
  for (let i = 0; i < count; i++) {
    const lift = (1 + Math.cos(phase - i * 1.18)) / 2;
    const x = (i + 0.5) * step;
    const h = dots ? 0 : size * (0.055 + 0.27 * lift);
    g.globalAlpha = 0.48 + 0.52 * lift;
    g.beginPath();
    g.arc(x, size / 2 - h, radius, Math.PI, TURN);
    g.arc(x, size / 2 + h, radius, 0, Math.PI);
    g.fill();
  }
  g.globalAlpha = 1;
}

function ActivityMark({ size, kind }: { size: number; kind: Activity }): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();
  // Before the first paint, or a busy window shows the row with an empty canvas.
  useLayoutEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    cv.width = size * dpr;
    cv.height = size * dpr;
    const bright = ink();
    const moving = studioMotionAllowed();
    const tip = moving && kind === "ring" ? hotInk(0.85) : bright;
    const paint = (seconds: number): void => {
      const phase = (seconds / 1.2) * TURN;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      g.fillStyle = bright;
      if (kind === "ring") paintRing(g, size, phase, tip);
      else paintWave(g, size, phase, kind === "dots");
    };
    // Reopened rows join the same sweep; reduced motion gets one settled frame.
    if (!moving) return paint(0.3);
    paint(performance.now() / 1000);
    return subscribeTick(paint);
  }, [kind, size, theme]);
  return (
    <canvas
      ref={ref}
      className={kind}
      data-ring={kind === "ring" ? "" : undefined}
      aria-hidden="true"
      style={{ width: size, height: size }}
    />
  );
}

export function StatusGlyph({
  status,
  size = 14,
  label = false,
  activity = "ring",
}: {
  readonly status: SessionStatus;
  readonly size?: number;
  readonly label?: boolean;
  readonly activity?: Activity;
}): React.ReactElement {
  // A change crossfades: the old mark fades out in the same cell as the new
  // one fades in, so a ✓ never just blinks away.
  const [shown, setShown] = useState<{
    status: SessionStatus;
    n: number;
    leaving: SessionStatus | null;
  }>({ status, n: 0, leaving: null });
  if (shown.status !== status) setShown({ status, n: shown.n + 1, leaving: shown.status });
  const { n, leaving } = shown;
  useEffect(() => {
    if (leaving === null) return;
    const t = window.setTimeout(
      () => setShown((c) => (c.n === n ? { ...c, leaving: null } : c)),
      FADE_MS,
    );
    return () => window.clearTimeout(t);
  }, [n, leaving]);
  const mark = (s: SessionStatus): React.ReactNode => {
    if (s === "idle") return null;
    if (s === "run") return <ActivityMark size={size} kind={activity} />;
    return <Icon name={STATUS_ICON[s]} size={size} />;
  };
  return (
    <span className="g" data-status={status}>
      {leaving !== null && (
        <span key={`out-${n}`} className="g-mark g-out" aria-hidden="true">
          {mark(leaving)}
        </span>
      )}
      <span key={`in-${n}`} className={n > 0 ? "g-mark g-in" : "g-mark"} aria-hidden="true">
        {mark(status)}
      </span>
      {label && <span className="sr-only">{STATUS_WORD[status]}</span>}
    </span>
  );
}
