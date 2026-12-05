// macOS: ⌘Q quits only after a 1.5 s hold. GG condenses from coral dust as a
// bar fills; letting go drains it back twice as fast. The page claims ⌘Q
// before the menu sees it, so a frozen or unfocused window still gets the
// menu's own quit path (close_guard.rs request_quit).
import { useEffect, useRef, useState } from "react";
import { quitApp, runningAgentCount } from "./agent";
import { asciiStyle } from "./ascii-metrics";
import { createHeat, paintHeat } from "./ascii-heat";
import { isHomeBackgroundEnabled } from "./home-background";
import { studioMotionAllowed } from "./studio-ticker";
import { dissolveIntro, type DissolveIntro } from "./vendor/ascii-rest/dissolve";

const WORD = "GG";
const COLS = 30;
const ROWS = 9;
/** Character width in px. */
const CW = 6;
/** Hold this long to quit. */
export const HOLD_MS = 1500;
/** An early release drains back in this long. */
export const DRAIN_MS = 750;
/** Q counts as released after this long without a key repeat (or twice the repeat interval). */
export const REPEAT_GAP_MS = 250;
export const BAR_WIDTH = 22;
const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Pure: progress after `dtMs`, filling while held and draining twice as fast once let go. */
export function nextProgress(p: number, holding: boolean, dtMs: number): number {
  const dt = Math.max(0, dtMs);
  return clamp01(p + (holding ? dt / HOLD_MS : -dt / DRAIN_MS));
}

/** Pure: the bar at `p` in eighth blocks, as [filled, empty], `width` cells together. */
export function holdBar(p: number, width: number): [string, string] {
  const eighths = Math.round(clamp01(p) * width * 8);
  const full = Math.floor(eighths / 8);
  const part = EIGHTHS[eighths % 8] ?? "";
  const filled = "█".repeat(full) + part;
  return [filled, "░".repeat(width - full - (part ? 1 : 0))];
}

/** Pure: the first moment of `intro` showing the settled frame, so GG is whole exactly at 100%. */
export function formedAt(intro: DissolveIntro, steps = 400): number {
  const settled = intro.frame(intro.end);
  const span = intro.end - intro.start;
  for (let i = 0; i <= steps; i++) {
    const t = intro.start + (span * i) / steps;
    if (intro.frame(t) === settled) return t;
  }
  return intro.end;
}

let clip: { intro: DissolveIntro; formed: number; settled: string } | null = null;
function ggClip(): NonNullable<typeof clip> {
  if (!clip) {
    const intro = dissolveIntro({ words: [WORD], cols: COLS, rows: ROWS });
    clip = { intro, formed: formedAt(intro), settled: intro.frame(intro.end) };
  }
  return clip;
}

const isQuitChord = (e: KeyboardEvent): boolean =>
  e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey && e.key.toLowerCase() === "q";

function caption(holding: boolean, count: number): string {
  if (!holding) return "Staying open";
  if (count <= 0) return "Keep holding to quit";
  return `Keep holding to quit · ${count === 1 ? "1 agent" : `${count} agents`} still working`;
}

export function HoldToQuit(): React.ReactElement {
  const [shown, setShown] = useState(false);
  const [holding, setHolding] = useState(false);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("");
  const artRef = useRef<HTMLPreElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const emptyRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let progress = 0;
    let held = false;
    let quitting = false;
    let motion = false;
    let raf = 0;
    let last = 0;
    // Key repeats while Q stays down: WebKit sends no Q keyup while ⌘ is held.
    let lastRepeat = 0;
    let repeatGap = 0;
    let warmth = createHeat();
    let alive = true;

    const paint = (dtMs: number): void => {
      const [filled, empty] = holdBar(progress, BAR_WIDTH);
      if (fillRef.current) fillRef.current.textContent = filled;
      if (emptyRef.current) emptyRef.current.textContent = empty;
      const art = artRef.current;
      if (!art) return;
      const { intro, formed, settled } = ggClip();
      if (motion) {
        paintHeat(
          art,
          intro.frame(intro.start + progress * (formed - intro.start)),
          warmth,
          dtMs / 1000,
        );
      } else {
        art.textContent = settled;
        art.style.opacity = String(progress);
      }
    };

    const release = (): void => {
      if (!held || quitting) return;
      held = false;
      setHolding(false);
      setStatus("Quit cancelled");
    };

    function step(now: number): void {
      raf = 0;
      const dt = last ? Math.min(50, Math.max(0, now - last)) : 0;
      last = now;
      if (held && lastRepeat && now - lastRepeat > Math.max(REPEAT_GAP_MS, repeatGap * 2)) {
        release();
      }
      progress = nextProgress(progress, held, dt);
      paint(dt);
      if (progress >= 1) {
        quitting = true;
        void quitApp();
        return;
      }
      if (progress <= 0 && !held) {
        setShown(false);
        return;
      }
      raf = requestAnimationFrame(step);
    }

    const begin = (): void => {
      held = true;
      lastRepeat = 0;
      repeatGap = 0;
      setHolding(true);
      setStatus("Keep holding ⌘Q to quit GG Coder");
      if (progress <= 0 && !raf) {
        motion = studioMotionAllowed() && isHomeBackgroundEnabled();
        warmth = createHeat();
        setCount(0);
        setShown(true);
        void runningAgentCount().then((n) => alive && setCount(n));
      }
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(step);
      }
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (!isQuitChord(e)) return;
      // Claimed here, the menu's ⌘Q (and its instant quit) never runs.
      e.preventDefault();
      if (quitting) return;
      if (!e.repeat || !held) {
        if (!held) begin();
        return;
      }
      const now = performance.now();
      if (lastRepeat) repeatGap = now - lastRepeat;
      lastRepeat = now;
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === "Meta" || e.key.toLowerCase() === "q") release();
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") release();
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <>
      <div className="sr-only" role="status">
        {status}
      </div>
      {shown && (
        <div className="hold-quit" aria-hidden="true">
          <pre ref={artRef} className="ascii hold-quit-gg" style={asciiStyle(CW)} />
          <div className="hold-quit-bar" style={asciiStyle(CW)}>
            <span ref={fillRef} className="hold-quit-done" />
            <span ref={emptyRef} className="hold-quit-empty" />
          </div>
          <p className="hold-quit-caption">{caption(holding, count)}</p>
        </div>
      )}
    </>
  );
}
