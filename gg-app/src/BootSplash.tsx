// The launch splash: GG condenses from coral dust while the app loads hidden
// behind it (html[data-booting], index.html), shimmers while it waits, then
// dissolves as the app fades in. Reduced motion, Effects off or a background
// window show GG settled and swap instantly.
import { useEffect, useRef, useState } from "react";
import { asciiStyle } from "./ascii-metrics";
import { createHeat, isWarm, paintHeat } from "./ascii-heat";
import { onAppReady } from "./boot";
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
    const animated = (): boolean =>
      studioMotionAllowed() && isHomeBackgroundEnabled() && readMotionLevel() === "full";
    let phase: "in" | "idle" | "out" | "done" = animated() ? "in" : "idle";
    let wantOut = false;
    let raf = 0;
    let origin = performance.now();
    let last = origin;
    const warmth = createHeat();

    const finish = (): void => {
      if (phase === "done") return;
      phase = "done";
      cancelAnimationFrame(raf);
      cleanup();
      onDone();
    };
    const settle = (): void => {
      phase = "idle";
      el.textContent = frames.settled;
      el.classList.add("boot-shimmer");
    };
    const startOut = (now: number): void => {
      phase = "out";
      origin = now;
      last = now;
      el.classList.remove("boot-shimmer");
      unboot(host, true);
      if (!raf) raf = requestAnimationFrame(step);
    };
    const play = (clip: Clip, seconds: number, now: number): number => {
      const t = Math.min(
        clip.end,
        clip.start + ((now - origin) / 1000) * ((clip.end - clip.start) / seconds),
      );
      const text = clip.frame(t);
      paintHeat(el, text, warmth, Math.min(0.1, Math.max(0, now - last) / 1000));
      last = now;
      return t >= clip.end || (clip === frames.out && !text.trim()) ? 1 : 0;
    };
    function step(now: number): void {
      raf = 0;
      if (phase === "in") {
        const formed = play(frames.in, BOOT_IN_S, now) === 1;
        if (formed && wantOut) startOut(now);
        else if (formed && !isWarm(warmth)) return settle();
      } else if (phase === "out") {
        if (play(frames.out, BOOT_OUT_S, now) === 1) return finish();
      } else return;
      raf = requestAnimationFrame(step);
    }

    const reveal = (): void => {
      if (phase === "done" || wantOut) return;
      wantOut = true;
      if (!animated()) {
        unboot(host, false);
        return finish();
      }
      if (phase === "idle") startOut(performance.now());
    };
    const unsubscribeReady = onAppReady(reveal);
    const fallback = window.setTimeout(reveal, BOOT_FALLBACK_MS);
    // A window sent to the back mid-swap would stall its frames: finish at once.
    const unsubscribeMotion = subscribeMotion((level) => {
      if (level === "full" || phase === "done") return;
      if (wantOut) {
        unboot(host, false);
        finish();
      } else if (phase === "in") {
        cancelAnimationFrame(raf);
        raf = 0;
        el.textContent = frames.settled;
        phase = "idle";
      }
    });
    function cleanup(): void {
      unsubscribeReady();
      unsubscribeMotion();
      window.clearTimeout(fallback);
    }

    if (phase === "in") {
      el.textContent = "";
      raf = requestAnimationFrame(step);
    } else el.textContent = frames.settled;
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
