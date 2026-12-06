import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { asciiFluidStyle, asciiStyle } from "./ascii-metrics";
import { createHeat, paintHeat } from "./ascii-heat";
import { useHomeBackgroundEnabled } from "./home-background";
import { studioMotionAllowed } from "./studio-ticker";
import { readMotionLevel, subscribeMotion } from "./window-motion";
import {
  dissolve,
  dissolveIntro,
  meta as dissolveMeta,
  type DissolveIntro,
} from "./vendor/ascii-rest/dissolve";
import { icosahedron, meta as icosaMeta } from "./vendor/ascii-rest/icosahedron";
import type { Frame } from "./vendor/ascii-rest/types";

/** The phrases the hero's dissolve cycles through. */
export const HERO_PHRASES = [
  "LET'S HAVE SOME FUN",
  "LET'S MAKE SOME MONEY",
  "LET'S SHIP SOMETHING",
  "LET'S BREAK NOTHING",
] as const;

/** A chat's empty page: talk, not code. */
export const CHAT_PHRASES = [
  "WHAT'S ON YOUR MIND",
  "ASK ME ANYTHING",
  "LET'S FIGURE IT OUT",
  "LET'S TALK IT THROUGH",
] as const;

/** A video's empty page: making something move. */
export const MOTION_PHRASES = [
  "LET'S MAKE A VIDEO",
  "LIGHTS CAMERA ACTION",
  "MAKE IT MOVE",
  "ROLL THE CAMERA",
] as const;

/** The New goal page's heading, set on the left above the form. */
export const GOAL_WORDS = ["NEW GOAL", "START A GOAL", "SET A GOAL"] as const;

/**
 * Plays an ascii.rest piece in a <pre> at its own frame rate, while the
 * window is in front. With reduced motion it shows one still frame. With
 * `heat`, cells that are forming or falling burn coral and cool (ascii-heat).
 * An `intro` (dissolveIntro) plays once first, then the loop takes over at t = 0.
 */
export function usePiece(
  frame: Frame,
  fps: number,
  still = false,
  heat = false,
  intro?: DissolveIntro,
): React.RefObject<HTMLPreElement | null> {
  const ref = useRef<HTMLPreElement>(null);
  // Before paint: the <pre> has its first frame (and so its height) from its
  // first paint, so nothing under it drops down a frame later.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (still || !studioMotionAllowed()) {
      el.textContent = frame(0);
      return;
    }
    const lead = intro ? intro.end - intro.start : 0;
    const at = (s: number): string =>
      intro && s < lead ? intro.frame(intro.start + s) : frame(s - lead);
    let raf = 0;
    let last = -1;
    let origin = performance.now();
    // Hidden at mount: the clock waits for the window, so the intro isn't missed.
    let pausedAt: number | null = readMotionLevel() === "full" ? null : performance.now();
    el.textContent = at(Math.max(0, (pausedAt ?? performance.now()) - origin) / 1000);
    const warmth = createHeat();
    let paintedAt = 0;
    const step = (now: number): void => {
      const s = (now - origin) / 1000;
      const f = Math.floor(s * fps);
      if (f !== last) {
        last = f;
        if (heat) {
          paintHeat(el, at(s), warmth, Math.max(0, Math.min(0.1, s - paintedAt)));
          paintedAt = s;
        } else el.textContent = at(s);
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
  }, [frame, fps, still, heat, intro]);
  return ref;
}

/**
 * Home's hero: ascii.rest's icosahedron turning over its dissolve, which
 * cycles the four phrases. Decoration only; the heading says it in words.
 */
const WORD_COLS = 176;

export function AsciiHero({
  phrases = HERO_PHRASES,
  heading = "Let's have some fun",
  children,
}: {
  /** What the dissolve cycles through; keep each under about 22 characters. */
  readonly phrases?: readonly string[];
  /** The page's heading, for screen readers (the art itself is hidden). */
  readonly heading?: string;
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
  // Keyed on the phrases, so a chat turning into a code session swaps them.
  const words = useMemo(() => dissolve({ words: phrases, cols: WORD_COLS, rows: 9 }), [phrases]);
  // The first phrase condenses from dust on mount; a later swap of phrases just cycles.
  const [mountPhrases] = useState(phrases);
  const intro = useMemo(
    () =>
      phrases === mountPhrases
        ? dissolveIntro({ words: phrases, cols: WORD_COLS, rows: 9 })
        : undefined,
    [phrases, mountPhrases],
  );
  // Settings → Effects can hold the hero still.
  const still = !useHomeBackgroundEnabled();
  const icosaRef = usePiece(icosa, icosaMeta.fps, still);
  const wordsRef = usePiece(words, dissolveMeta.fps, still, true, intro);
  return (
    <div className="hero" data-fonts={fontsReady || undefined}>
      <pre ref={icosaRef} className="ascii icosa" aria-hidden="true" style={asciiStyle(3.5)} />
      <div className="hero-text">
        <h1 className="sr-only">{heading}</h1>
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
