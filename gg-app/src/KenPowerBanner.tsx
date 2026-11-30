// "Ken is on" / "Ken is off", said in the chat when Autopilot (Ken's review
// loop) is switched: the words gather out of ASCII grains in the hero's
// lettering, rest a beat, and crumble away, over the chat body (inside
// `.transcript-frame`, the non-scrolling sibling of `.transcript`, so it stays
// on what's in view). Decorative and non-interactive; `onDone` fires once it
// has gone so the caller can stop rendering it.
import { useEffect, useRef, useState } from "react";
import { asciiStyle } from "./ascii-metrics";
import { studioMotionAllowed } from "./studio-ticker";
import { dissolve, dissolveTiming, meta as dissolveMeta } from "./vendor/ascii-rest/dissolve";

/** Ken's critter: the wizard, a mentor. */
export const KEN_CRITTER = "wizard";

/** Faster than Home's hero: a passing notice, not a resting title. */
const SPEED = 1.8;
const COLS = 124;
const ROWS = 9;
/** Character width: the hero's 4px, smaller when the chat is narrow. */
const MAX_CW = 4;
const MIN_CW = 2;

interface Props {
  mode: "on" | "off";
  /** Fired once the words have gone; unmount it here. */
  onDone: () => void;
}

/**
 * The play-through of one notice on the dissolve's clock. The piece's words
 * are blank, the notice, blank: it starts just as the blank gives way, holds
 * the notice, and stops once its last grain has fallen.
 */
export function noticeTimeline(label: string): { start: number; end: number; rest: number } {
  const words = [" ", label, " "];
  const { hold, trans } = dissolveTiming(words);
  // u = t + 1 on the piece's clock; the first change starts at u = hold.
  const start = hold - 1 + 0.8;
  const rest = hold - 1 + trans + 0.1;
  const end = hold - 1 + trans + hold + trans - 0.3;
  return { start, end, rest };
}

export function KenPowerBanner({ mode, onDone }: Props): React.ReactElement {
  return <AsciiNotice label={mode === "on" ? "KEN IS ON" : "KEN IS OFF"} onDone={onDone} />;
}

/** Any short notice said over the chat in the hero's lettering ("LEVEL 12"). */
export function AsciiNotice({
  label,
  onDone,
}: {
  /** A few capital words; they fit at the hero's width up to about ten letters. */
  label: string;
  onDone: () => void;
}): React.ReactElement {
  const ref = useRef<HTMLPreElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(MAX_CW);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const fit = Math.floor(((box.clientWidth - 32) / COLS) * 2) / 2;
    if (fit > 0) setCw(Math.max(MIN_CW, Math.min(MAX_CW, fit)));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const frame = dissolve({ words: [" ", label, " "], cols: COLS, rows: ROWS });
    const { start, end, rest } = noticeTimeline(label);
    let raf = 0;
    let timer = 0;
    const finish = (): void => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      done.current();
    };
    if (!studioMotionAllowed()) {
      // Still: the words, shown for a moment.
      el.textContent = frame(rest);
      timer = window.setTimeout(finish, 1600);
      return () => window.clearTimeout(timer);
    }
    const wallMs = ((end - start) / SPEED) * 1000;
    const origin = performance.now();
    let last = -1;
    const step = (now: number): void => {
      const t = start + ((now - origin) / 1000) * SPEED;
      if (t >= end) {
        finish();
        return;
      }
      const f = Math.floor(t * dissolveMeta.fps);
      if (f !== last) {
        last = f;
        el.textContent = frame(t);
      }
      raf = requestAnimationFrame(step);
    };
    el.textContent = frame(start);
    raf = requestAnimationFrame(step);
    // Never left on screen if frames stop (a hidden window, a test runner).
    timer = window.setTimeout(finish, wallMs + 600);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [label]);

  return (
    <div ref={boxRef} className="ken-power-overlay" aria-hidden="true">
      {/* Keyed on the words so a quick on/off/on starts each one clean. */}
      <pre key={label} ref={ref} className="ascii ken-power-words" style={asciiStyle(cw)} />
    </div>
  );
}
