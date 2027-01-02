import { useLayoutEffect, useMemo, useRef } from "react";
import type { PlayCoderStatus, PlayCritter } from "./agent";
import {
  CritterHover,
  REACT_S,
  TINT_FALLBACK,
  nextReaction,
  drawCritter,
  motionFor,
  type CritterMood,
} from "./dot-critter";
import { tokenRgb, useThemeName } from "./studio-ink";
import { requestSmoothTick, studioMotionAllowed, subscribeTick } from "./studio-ticker";

export interface DotCritterProps {
  readonly critter: PlayCritter;
  /** Box edge in CSS px. */
  readonly size: number;
  readonly mood?: CritterMood;
  /** Set for a meaningful image; otherwise the critter is decoration. */
  readonly label?: string;
  readonly className?: string;
  /** Picks its own idle habit and timing (an id); defaults to its look. */
  readonly seed?: string;
  /** Draws the art across the whole box, as openbot's avatars fill theirs. */
  readonly fill?: boolean;
}

/** The art fills about 70% of its box, so a filling critter draws 1.4× larger. */
export const FILL_SCALE = 1.4;

/** What hovering wakes the critter: the row or button it sits in, else itself. */
const HOVER_HOST = "button, a, [role='button'], .play-item";

/** A captain's or coder's status as its critter's mood. */
export function moodFor(status: PlayCoderStatus | "idle"): CritterMood {
  if (status === "working") return "working";
  if (status === "asking") return "needs";
  if (status === "queued") return "asleep";
  return "idle";
}

/** A Play captain as a Softie, drawn on canvas in its tint. */
export function DotCritter({
  critter,
  size: box,
  mood = "idle",
  label,
  className,
  seed,
  fill = false,
}: DotCritterProps): React.ReactElement {
  const size = fill ? Math.round(box * FILL_SCALE) : box;
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();
  const key = seed ?? `${critter.body}/${critter.ears}/${critter.eyes}/${critter.tint}`;
  const habit = useMemo(() => motionFor(key), [key]);
  // Callers often build the look fresh each render (dotLookFor), so restart only when it really changes.
  const { body, ears, eyes, tint } = critter;

  // Paint with the title, before WebKit can show an empty canvas or the previous folder.
  useLayoutEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    // The glow spills past the box, so the canvas is 1.4× and centred on it.
    const span = size * 1.4;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(span * dpr);
    cv.height = Math.round(span * dpr);
    const look: PlayCritter = { body, ears, eyes, tint };
    const rgb = tokenRgb(`--play-${tint}`, TINT_FALLBACK[tint]);
    const still = !studioMotionAllowed();
    const hover = new CritterHover();
    const k = size / 32;
    let last = performance.now() / 1000;
    let hoveredAt = -1;
    let reactKind = -1;
    let tap = false;
    const paint = (t: number): void => {
      const moving = hover.advance(t - last);
      last = t;
      const elapsed = Math.max(0, t - hoveredAt);
      const react = hoveredAt >= 0 && elapsed < REACT_S && (tap || hover.weight > 0) ? elapsed : -1;
      if (moving || react >= 0) requestSmoothTick(paint);
      const m = { ...habit, react, reactKind };
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, span, span);
      g.translate(size * 0.2, size * 0.2);
      g.scale(k, k);
      drawCritter(g, look, size, mood, t, rgb, still, m, true, tap ? undefined : hover);
    };
    // Start on the shared clock's time, so a restart doesn't snap the pose back to its first frame.
    paint(still ? 0 : performance.now() / 1000);
    // Every mood has its own shine, so every critter ticks.
    if (still) return;
    const host = cv.parentElement?.closest<HTMLElement>(HOVER_HOST) ?? cv.parentElement;
    const follow = (e: PointerEvent): void => {
      if (e.pointerType === "touch" || mood === "asleep" || mood === "failed") return;
      tap = false;
      if (mood === "idle") {
        const rect = cv.getBoundingClientRect();
        hover.aim(
          1.8 * Math.tanh((e.clientX - rect.left - rect.width / 2) / box),
          1.4 * Math.tanh((e.clientY - rect.top - rect.height / 2) / box),
        );
      } else hover.aim(0, 0);
      requestSmoothTick(paint);
    };
    const hop = (e: PointerEvent): void => {
      if (mood === "asleep" || mood === "failed") return;
      const now = performance.now() / 1000;
      if (hoveredAt < 0 || now - hoveredAt >= REACT_S || (!tap && !hover.weight)) {
        hoveredAt = now;
        reactKind = nextReaction(reactKind);
      }
      if (e.pointerType === "touch") {
        tap = true;
        requestSmoothTick(paint);
      } else follow(e);
    };
    const leave = (): void => {
      hover.release();
      requestSmoothTick(paint);
    };
    host?.addEventListener("pointerenter", hop);
    host?.addEventListener("pointermove", follow);
    host?.addEventListener("pointerleave", leave);
    host?.addEventListener("pointercancel", leave);
    host?.addEventListener("pointerdown", hop);
    const stop = subscribeTick(paint);
    return () => {
      host?.removeEventListener("pointerenter", hop);
      host?.removeEventListener("pointermove", follow);
      host?.removeEventListener("pointerleave", leave);
      host?.removeEventListener("pointercancel", leave);
      host?.removeEventListener("pointerdown", hop);
      stop();
    };
  }, [body, ears, eyes, tint, size, box, mood, theme, habit]);

  return (
    <span
      className={`dot-critter${className ? ` ${className}` : ""}`}
      data-tint={critter.tint}
      data-mood={mood}
      style={{ width: box, height: box }}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <canvas
        ref={ref}
        style={{
          width: size * 1.4,
          height: size * 1.4,
          left: (box - size * 1.4) / 2,
          top: (box - size * 1.4) / 2,
        }}
      />
    </span>
  );
}
