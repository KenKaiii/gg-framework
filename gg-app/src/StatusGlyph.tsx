import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hotInk, useThemeName } from "./studio-ink";
import { subscribeTick } from "./studio-ticker";
import type { SessionStatus } from "./agent";
import { Icon } from "./Icon";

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

const CHAR: Readonly<
  Record<Exclude<SessionStatus, "run" | "plan" | "limited" | "ok" | "bad" | "stop">, string>
> = {
  ask: "?",
  // Nothing has run: an empty column keeps the titles lined up.
  idle: "",
};

/** How long one mark crossfades into the next (`.g-in` / `.g-out` in Studio.css). */
const FADE_MS = 260;

/** The working mark: a ring of dashes that turns, brightest at its head, and the head is warm. */
function paintRing(g: CanvasRenderingContext2D, size: number, t: number, seed: number): void {
  const n = 11;
  const c = size / 2;
  const r = size * 0.36;
  const half = Math.max(1, size * 0.085) / 2;
  const rot = t * 3.2 + seed;
  for (let i = 0; i < n; i++) {
    const a0 = rot + (i / n) * Math.PI * 2;
    const a1 = a0 + ((Math.PI * 2) / n) * 0.45;
    const k = i / (n - 1);
    g.fillStyle = hotInk(Math.max(0, (k - 0.45) / 0.55), 0.2 + 0.8 * k);
    // Filled, not stroked: WebKit's graphics process forgets the line width when it restarts, and is never sent it again.
    g.beginPath();
    g.arc(c, c, r + half, a0, a1);
    g.arc(c + Math.cos(a1) * r, c + Math.sin(a1) * r, half, a1, a1 + Math.PI);
    g.arc(c, c, r - half, a1, a0, true);
    g.arc(c + Math.cos(a0) * r, c + Math.sin(a0) * r, half, a0 + Math.PI, a0 + Math.PI * 2);
    g.fill();
  }
}

function Ring({ size }: { readonly size: number }): React.ReactElement {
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
    // Off the clock alone, so a ring drawn afresh (its row moved, say) carries on where it was.
    const seed = 0;
    const paint = (t: number): void => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      paintRing(g, size, t, seed);
    };
    paint(performance.now() / 1000);
    return subscribeTick(paint);
  }, [size, theme]);
  return (
    <canvas
      ref={ref}
      className="ring"
      data-ring=""
      aria-hidden="true"
      style={{ width: size, height: size }}
    />
  );
}

/**
 * One monospace column in front of every session: a turning ring while it
 * works, `?` for a question, a list for a plan to review, a warning for a
 * limit, a circled × when it failed or was stopped, a check when done. With `label`, the state is also spoken.
 */
export function StatusGlyph({
  status,
  size = 14,
  label = false,
}: {
  readonly status: SessionStatus;
  readonly size?: number;
  readonly label?: boolean;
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
  const mark = (s: SessionStatus): React.ReactNode =>
    s === "run" ? (
      <Ring size={size} />
    ) : s === "ok" ? (
      <Icon name="check" size={size} />
    ) : s === "bad" || s === "stop" ? (
      <Icon name="cross" size={size} />
    ) : s === "plan" ? (
      <Icon name="list" size={size} />
    ) : s === "limited" ? (
      <Icon name="warn" size={size} />
    ) : (
      CHAR[s]
    );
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
