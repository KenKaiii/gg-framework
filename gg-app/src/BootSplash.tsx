// The launch splash: the icon's bead face condenses from blue dust while the
// app loads hidden behind it (html[data-booting], index.html), shimmers while it
// waits, then dissolves over the app as soon as it's ready. Reduced
// motion, Effects off or a background window show the face settled and swap
// instantly.
import { useEffect, useRef, useState } from "react";
import { asciiStyle } from "./ascii-metrics";
import { createHeat, isWarm, paintHeat } from "./ascii-heat";
import { onAppReady, onWindowShown } from "./boot";
import { isHomeBackgroundEnabled } from "./home-background";
import { studioMotionAllowed } from "./studio-ticker";
import { faceIn, faceOut } from "./boot-face";
import type { Frame } from "./vendor/ascii-rest/types";
import { readMotionLevel, subscribeMotion } from "./window-motion";

/** Character width in px. */
const CW = 8;
/** Seconds the face takes to condense while waiting. */
export const BOOT_IN_S = 1.2;
/** The app fading in under the last of the dust, in ms. */
export const BOOT_FADE_MS = 360;
/** Reveal the app anyway if it never says it's ready. */
export const BOOT_FALLBACK_MS = 10_000;

interface Clip {
  readonly frame: Frame;
  readonly start: number;
  readonly end: number;
}

/** Pure: the face condensing in, settled, and dissolving out. */
export function bootFrames(): { in: Clip; settled: string; out: Clip } {
  return {
    in: { frame: faceIn, start: 0, end: 1 },
    settled: faceIn(1),
    out: { frame: faceOut, start: 0, end: 1 },
  };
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
    // Windows are built hidden and shown on the app's first frame: it waits
    // blank until then, so the face doesn't form (or decide to stand still) unseen.
    let phase: "wait" | "in" | "idle" | "out" | "done" = allowed ? "wait" : "idle";
    let exit = frames.out;
    let raf = 0;
    // Cap the intro on stalls, but let the exit keep up with the CSS fade.
    let clock = 0;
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
    const play = (clip: Clip, seconds: number, now: number): boolean => {
      const elapsed = last ? Math.max(0, now - last) / 1000 : 0;
      const dt = phase === "in" ? Math.min(0.05, elapsed) : elapsed;
      last = now;
      clock += dt;
      const progress = Math.min(1, clock / seconds);
      const t = clip.start + progress * (clip.end - clip.start);
      if (phase === "out" && progress === 1) el.textContent = "";
      else paintHeat(el, clip.frame(t), warmth, dt);
      return progress === 1;
    };
    function step(now: number): void {
      raf = 0;
      if (phase === "in") {
        const formed = play(frames.in, BOOT_IN_S, now);
        if (formed && !isWarm(warmth)) return settle();
      } else if (phase === "out") {
        if (play(exit, BOOT_FADE_MS / 1000, now)) return finish();
      } else return;
      raf = requestAnimationFrame(step);
    }

    const reveal = (): void => {
      if (phase === "done" || phase === "out") return;
      if (!allowed || phase === "wait" || !visible() || !el.textContent?.trim()) return instant();
      // Reverse an unfinished face from its current frame, never flash the full logo.
      if (phase === "in" && clock < BOOT_IN_S) {
        exit = { frame: faceIn, start: clock / BOOT_IN_S, end: 0 };
      }
      el.classList.remove("boot-shimmer");
      unboot(host, true);
      run("out");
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
    // Hidden mid-play, frames stop: swap at once, or stand the face still.
    const unsubscribeMotion = subscribeMotion((level) => {
      if (phase === "done") return;
      if (level !== "off") return begin();
      if (phase === "out") return instant();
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
