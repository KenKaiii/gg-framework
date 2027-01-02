import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { asciiFluidStyle } from "./ascii-metrics";
import { createHeat, paintHeat } from "./ascii-heat";
import { useHomeBackgroundEnabled } from "./home-background";
import { PerchedCritters } from "./PerchedCritters";
import { studioMotionAllowed } from "./studio-ticker";
import { pickTerrain, TERRAINS, terrainText } from "./terrain";
import { TerrainGround } from "./TerrainGround";
import { HomeYaa } from "./Yaa";
import { readMotionLevel, subscribeMotion } from "./window-motion";
import {
  dissolve,
  dissolveIntro,
  meta as dissolveMeta,
  type DissolveIntro,
} from "./vendor/ascii-rest/dissolve";
import type { Frame } from "./vendor/ascii-rest/types";

export const HOME_PHRASES = ["WELCOME HOME", "WHAT'S NEXT", "LET'S GET STARTED"] as const;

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

export const GOAL_WORDS = ["NEW GOAL", "START A GOAL", "SET A GOAL"] as const;
export const PLAY_PHRASES = ["LET'S PLAY", "TEAM UP", "LET'S BUILD TOGETHER"] as const;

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
 * Home's hero: ascii.rest's dissolve cycling the four phrases, with the
 * critters walking across the tops of its letters and a random terrain under
 * it (the phrase forms in that terrain's colour). Decoration only; the heading
 * says it in words.
 */
const WORD_COLS = 176;
// Only the sampled time varies on re-entry; baking the same lettering blocks the switch.
const lettering = new WeakMap<readonly string[], { words: Frame; intro: DissolveIntro }>();
function heroLettering(phrases: readonly string[]) {
  let piece = lettering.get(phrases);
  if (!piece) {
    const options = { words: phrases, cols: WORD_COLS, rows: 9 };
    piece = { words: dissolve(options), intro: dissolveIntro(options) };
    lettering.set(phrases, piece);
  }
  return piece;
}

export function AsciiHero({
  phrases = HERO_PHRASES,
  heading = "Let's have some fun",
  critters = [],
}: {
  /** What the dissolve cycles through; keep each under about 22 characters. */
  readonly phrases?: readonly string[];
  /** The page's heading, for screen readers (the art itself is hidden). */
  readonly heading?: string;
  /** Critter keys (a project's folder, or a critter id) to walk on the letters. */
  readonly critters?: readonly string[];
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
  const [terrain] = useState(pickTerrain);
  // Keyed on the phrases, so a chat turning into a code session swaps them.
  const piece = heroLettering(phrases);
  // The first phrase condenses from dust on mount; a later swap of phrases just cycles.
  const [mountPhrases] = useState(phrases);
  const intro = phrases === mountPhrases ? piece.intro : undefined;
  // Settings → Effects can hold the hero still.
  const still = !useHomeBackgroundEnabled();
  const wordsRef = usePiece(piece.words, dissolveMeta.fps, still, true, intro);
  return (
    <div
      className="hero"
      data-fonts={fontsReady || undefined}
      style={{ "--hero-heat": `var(--play-${TERRAINS[terrain].topInk})` } as React.CSSProperties}
    >
      <HomeYaa key={heading} />
      <div className="hero-text">
        <h1 className="sr-only">{heading}</h1>
        <div className="hero-stage">
          <pre
            ref={wordsRef}
            className="ascii hero-words"
            aria-hidden="true"
            style={asciiFluidStyle(4, WORD_COLS)}
          />
          <PerchedCritters critters={critters} wordsRef={wordsRef} cols={WORD_COLS} still={still} />
        </div>
        <TerrainGround
          text={terrainText(WORD_COLS, terrain)}
          terrain={terrain}
          cw={4}
          fluidCols={WORD_COLS}
        />
      </div>
    </div>
  );
}
