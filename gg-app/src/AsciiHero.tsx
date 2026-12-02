import { useEffect, useRef, useState } from "react";
import { asciiFluidStyle, asciiStyle } from "./ascii-metrics";
import { createHeat, paintHeat } from "./ascii-heat";
import { useHomeBackgroundEnabled } from "./home-background";
import { studioMotionAllowed } from "./studio-ticker";
import { readMotionLevel, subscribeMotion } from "./window-motion";
import { dissolve, meta as dissolveMeta } from "./vendor/ascii-rest/dissolve";
import { icosahedron, meta as icosaMeta } from "./vendor/ascii-rest/icosahedron";
import type { Frame } from "./vendor/ascii-rest/types";

/** The phrases the hero's dissolve cycles through. */
export const HERO_PHRASES = [
  "LET'S HAVE SOME FUN",
  "LET'S MAKE SOME MONEY",
  "LET'S SHIP SOMETHING",
  "LET'S BREAK NOTHING",
] as const;

/**
 * Plays an ascii.rest piece in a <pre> at its own frame rate, while the
 * window is in front. With reduced motion it shows one still frame. With
 * `heat`, cells that are forming or falling burn coral and cool (ascii-heat).
 */
export function usePiece(
  frame: Frame,
  fps: number,
  still = false,
  heat = false,
): React.RefObject<HTMLPreElement | null> {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = frame(0);
    if (still || !studioMotionAllowed()) return;
    let raf = 0;
    let last = -1;
    let origin = performance.now();
    let pausedAt: number | null = null;
    const warmth = createHeat();
    let paintedAt = 0;
    const step = (now: number): void => {
      const t = (now - origin) / 1000;
      const f = Math.floor(t * fps);
      if (f !== last) {
        last = f;
        if (heat) {
          paintHeat(el, frame(t), warmth, Math.min(0.1, t - paintedAt));
          paintedAt = t;
        } else el.textContent = frame(t);
      }
      raf = requestAnimationFrame(step);
    };
    const play = (): void => {
      if (raf) return;
      if (pausedAt !== null) origin += performance.now() - pausedAt;
      pausedAt = null;
      raf = requestAnimationFrame(step);
    };
    const pause = (): void => {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      pausedAt = performance.now();
    };
    if (readMotionLevel() === "full") play();
    const unsubscribe = subscribeMotion((level) => (level === "full" ? play() : pause()));
    return () => {
      unsubscribe();
      cancelAnimationFrame(raf);
    };
  }, [frame, fps, still, heat]);
  return ref;
}

/**
 * Home's hero: ascii.rest's icosahedron turning over its dissolve, which
 * cycles the four phrases. Decoration only; the heading says it in words.
 */
const WORD_COLS = 176;

export function AsciiHero({
  children,
}: {
  readonly children?: React.ReactNode;
}): React.ReactElement {
  // Measured once the bundled mono font has loaded, so cells are exact.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => alive && setFontsReady(true));
    return () => {
      alive = false;
    };
  }, []);
  const [icosa] = useState(() => icosahedron());
  const [words] = useState(() => dissolve({ words: HERO_PHRASES, cols: WORD_COLS, rows: 9 }));
  // Settings → Effects can hold the hero still.
  const still = !useHomeBackgroundEnabled();
  const icosaRef = usePiece(icosa, icosaMeta.fps, still);
  const wordsRef = usePiece(words, dissolveMeta.fps, still, true);
  return (
    <div className="hero" data-fonts={fontsReady || undefined}>
      <pre ref={icosaRef} className="ascii icosa" aria-hidden="true" style={asciiStyle(3.5)} />
      <div className="hero-text">
        <h1 className="sr-only">Let&apos;s have some fun</h1>
        <pre
          ref={wordsRef}
          className="ascii hero-words"
          aria-hidden="true"
          style={asciiFluidStyle(4, WORD_COLS)}
        />
        {children}
      </div>
    </div>
  );
}
