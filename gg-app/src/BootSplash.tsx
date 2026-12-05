// The launch splash: GG condenses from coral dust while the app loads hidden
// behind it (html[data-booting], index.html), shimmers while it waits, then
// dissolves as the app fades in. Reduced motion, Effects off or a background
// window show GG settled and swap instantly.
import { useEffect, useRef, useState } from "react";
import { asciiStyle } from "./ascii-metrics";
import { createHeat, isWarm, paintHeat } from "./ascii-heat";
import { onAppReady, onWindowShown } from "./boot";
import { isHomeBackgroundEnabled } from "./home-background";
import { studioMotionAllowed } from "./studio-ticker";
import { bannerTimeline, dissolve, dissolveIntro } from "./vendor/ascii-rest/dissolve";
import type { Frame } from "./vendor/ascii-rest/types";
import { readMotionLevel, subscribeMotion } from "./window-motion";

const WORD = "GG";
const COLS = 30;
const ROWS = 9;
/** Character width in px. */
const CW = 6;
/** Seconds GG takes to condense. */
export const BOOT_IN_S = 0.8;
/** Seconds the rest of GG's forming takes once the app is ready: it never holds the app back. */
export const BOOT_IN_HURRY_S = 0.25;
/** Seconds GG takes to dissolve away. */
export const BOOT_OUT_S = 0.6;
/** The app fading in under the dust, in ms. */
export const BOOT_FADE_MS = 360;
/** Reveal the app anyway if it never says it's ready. */
export const BOOT_FALLBACK_MS = 10_000;

interface Clip {
  readonly frame: Frame;
  readonly start: number;
  readonly end: number;
}

/** Pure: GG condensing in, settled, and dissolving out. */
export function bootFrames(): { in: Clip; settled: string; out: Clip } {
  const intro = dissolveIntro({ words: [WORD], cols: COLS, rows: ROWS });
  const out = {
    frame: dissolve({ words: [WORD, " "], cols: COLS, rows: ROWS }),
    ...bannerTimeline(WORD, " "),
  };
  return { in: intro, settled: intro.frame(intro.end), out };
}

/** Show the app: drop the boot hide and, with motion, fade it in under the splash. */
function unboot(host: HTMLElement | null, fade: boolean): void {
  const html = document.documentElement;
  if (!html.hasAttribute("data-booting")) return;
  html.removeAttribute("data-booting");
  if (!fade) return;
  host?.classList.add("boot-out");
  const root = document.getElementById("root");
  if (typeof root?.animate === "function") {
    root.animate([{ opacity: 0.01 }, { opacity: 1 }], {
      duration: BOOT_FADE_MS,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
  }
}

export function BootSplash({ onDone }: { onDone: () => void }): React.ReactElement {
  const ref = useRef<HTMLPreElement>(null);
  // Re-measure the cell once the bundled mono font has loaded.
  const [, setFontsReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => alive && setFontsReady(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const host = el.parentElement;
    const frames = bootFrames();
    const allowed = studioMotionAllowed() && isHomeBackgroundEnabled();
    const visible = (): boolean => readMotionLevel() !== "off";
    // Windows are built hidden and shown on the app's first frame: GG waits
    // blank until then, so it doesn't form (or decide to stand still) unseen.
    let phase: "wait" | "in" | "idle" | "out" | "done" = allowed ? "wait" : "idle";
    let wantOut = false;
    let raf = 0;
    // Seconds of painted frames in this phase; a stalled frame counts as at most 50ms.
    let clock = 0;
    // How long forming takes: shortened, from where it is, once the app is ready.
    let inSeconds = BOOT_IN_S;
    let last = 0;
    const warmth = createHeat();

    const finish = (): void => {
      if (phase === "done") return;
      phase = "done";
      cancelAnimationFrame(raf);
      cleanup();
      onDone();
    };
    const instant = (): void => {
      unboot(host, false);
      finish();
    };
    const run = (next: "in" | "out"): void => {
      phase = next;
      clock = 0;
      last = 0;
      if (!raf) raf = requestAnimationFrame(step);
    };
    const settle = (): void => {
      phase = "idle";
      el.textContent = frames.settled;
      el.classList.add("boot-shimmer");
    };
    const startOut = (): void => {
      el.classList.remove("boot-shimmer");
      unboot(host, true);
      run("out");
    };
    const play = (clip: Clip, seconds: number, now: number): boolean => {
      const dt = last ? Math.min(0.05, Math.max(0, now - last) / 1000) : 0;
      last = now;
      clock += dt;
      const t = Math.min(clip.end, clip.start + (clock / seconds) * (clip.end - clip.start));
      const text = clip.frame(t);
      paintHeat(el, text, warmth, dt);
      return t >= clip.end || (clip === frames.out && !text.trim());
    };
    function step(now: number): void {
      raf = 0;
      if (phase === "in") {
        const formed = play(frames.in, inSeconds, now);
        if (formed && wantOut) startOut();
        else if (formed && !isWarm(warmth)) return settle();
      } else if (phase === "out") {
        if (play(frames.out, BOOT_OUT_S, now)) return finish();
      } else return;
      raf = requestAnimationFrame(step);
    }

    const reveal = (): void => {
      if (phase === "done" || wantOut) return;
      wantOut = true;
      // Never shown, or nothing to play: just swap.
      if (!allowed || phase === "wait" || !visible()) return instant();
      if (phase === "idle") startOut();
      // Still forming: finish it quickly, carrying on from the frame it's at.
      if (phase === "in" && inSeconds > BOOT_IN_HURRY_S) {
        clock *= BOOT_IN_HURRY_S / inSeconds;
        inSeconds = BOOT_IN_HURRY_S;
      }
    };
    const settleStill = (): void => {
      phase = "idle";
      el.textContent = frames.settled;
    };
    const begin = (): void => {
      if (phase !== "wait") return;
      if (visible()) run("in");
      else settleStill();
    };
    const unsubscribeShown = allowed ? onWindowShown(begin) : () => {};
    const unsubscribeReady = onAppReady(reveal);
    const fallback = window.setTimeout(reveal, BOOT_FALLBACK_MS);
    // Hidden mid-play, frames stop: swap at once, or stand GG still.
    const unsubscribeMotion = subscribeMotion((level) => {
      if (phase === "done") return;
      if (level !== "off") return begin();
      if (wantOut) return instant();
      if (phase === "in") {
        cancelAnimationFrame(raf);
        raf = 0;
        settleStill();
      }
    });
    function cleanup(): void {
      unsubscribeShown();
      unsubscribeReady();
      unsubscribeMotion();
      window.clearTimeout(fallback);
    }

    el.textContent = phase === "wait" ? "" : frames.settled;
    return () => {
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [onDone]);

  return (
    <>
      <div className="sr-only" role="status">
        Starting GG Coder…
      </div>
      <pre ref={ref} className="ascii boot-gg" aria-hidden="true" style={asciiStyle(CW)} />
    </>
  );
}
