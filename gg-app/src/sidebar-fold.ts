import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { prefersReducedMotion } from "./transcript-motion";

// Mirrored by scripts/motion-tokens.test.mjs (--dur-fold-*, --ease-fold).
const OPEN_MS = 260;
const CLOSE_MS = 240;
const FADE_IN_MS = 180;
const FADE_OUT_MS = 90;
/** Opening, the rows fade in once most of the height is there. */
const FADE_IN_DELAY_MS = 140;
const EASING = "cubic-bezier(0.33, 1, 0.68, 1)";

/** Fired (bubbling) by a group whose fold just finished, so the list's glide can take its new layout as is. */
export const FOLD_END = "gg-fold-end";

export type FoldPhase = "open" | "opening" | "closing" | "closed";

/** Pure: the phase a group goes to when it is told to be `open`. */
export function nextPhase(phase: FoldPhase, open: boolean, animate: boolean): FoldPhase {
  if (open) return phase === "open" ? "open" : animate ? "opening" : "open";
  return phase === "closed" ? "closed" : animate ? "closing" : "closed";
}

interface Leg {
  from: number;
  to: number;
  duration: number;
  delay: number;
}

/**
 * Pure: one fold from where the group is shown now (a reversal starts mid-way).
 * Shutting: the rows fade out, then the height closes. Opening: the height
 * opens, then the rows fade in. `natural` is the group's full height.
 */
export function foldPlan(
  dir: "open" | "close",
  shown: { height: number; opacity: number },
  natural: number,
): { height: Leg; opacity: Leg } {
  const full = Math.max(natural, 1);
  if (dir === "open") {
    const left = Math.min(1, Math.max(0, (natural - shown.height) / full));
    return {
      height: { from: shown.height, to: natural, duration: Math.round(OPEN_MS * left), delay: 0 },
      opacity: {
        from: shown.opacity,
        to: 1,
        duration: Math.round(FADE_IN_MS * (1 - shown.opacity)),
        delay: shown.opacity > 0 ? 0 : Math.round(FADE_IN_DELAY_MS * left),
      },
    };
  }
  const fade = Math.round(FADE_OUT_MS * shown.opacity);
  return {
    opacity: { from: shown.opacity, to: 0, duration: fade, delay: 0 },
    height: {
      from: shown.height,
      to: 0,
      duration: Math.round(CLOSE_MS * Math.min(1, shown.height / full)),
      delay: fade,
    },
  };
}

const canAnimate = (): boolean =>
  !prefersReducedMotion() &&
  typeof HTMLElement !== "undefined" &&
  typeof HTMLElement.prototype.animate === "function";

function shownOf(el: HTMLElement): { height: number; opacity: number } {
  const style = getComputedStyle(el);
  const height = parseFloat(style.height);
  const opacity = parseFloat(style.opacity);
  return {
    height: Number.isFinite(height) ? height : el.offsetHeight,
    opacity: Number.isFinite(opacity) ? opacity : 1,
  };
}

/**
 * Owns a sidebar group's height while it folds: the group stays mounted (and
 * inert) while it shuts, and mounts first when it opens. Reduced motion, or no
 * Web Animations, folds at once. Returns the phase to render.
 */
export function useFold(ref: RefObject<HTMLElement | null>, open: boolean): FoldPhase {
  const [phase, setPhase] = useState<FoldPhase>(open ? "open" : "closed");
  const [wasOpen, setWasOpen] = useState(open);
  let current = phase;
  if (open !== wasOpen) {
    current = nextPhase(phase, open, canAnimate());
    setWasOpen(open);
    setPhase(current);
  }
  const running = useRef<Animation[]>([]);
  const ended = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (current === "open" && ended.current) {
      ended.current = false;
      el?.dispatchEvent(new Event(FOLD_END, { bubbles: true }));
    }
    if (!el || (current !== "opening" && current !== "closing")) return;
    const reversing = running.current.length > 0;
    const shown = reversing
      ? shownOf(el)
      : current === "opening"
        ? { height: 0, opacity: 0 }
        : { height: el.offsetHeight, opacity: 1 };
    for (const a of running.current) a.cancel();
    running.current = [];
    const natural = current === "opening" ? el.offsetHeight : el.offsetHeight || shown.height;
    const plan = foldPlan(current === "opening" ? "open" : "close", shown, natural);
    const options = (leg: Leg): KeyframeAnimationOptions => ({
      duration: leg.duration,
      delay: leg.delay,
      easing: EASING,
      fill: "both",
    });
    const height = el.animate(
      [
        { height: `${plan.height.from}px`, overflow: "hidden" },
        { height: `${plan.height.to}px`, overflow: "hidden" },
      ],
      options(plan.height),
    );
    const opacity = el.animate(
      [{ opacity: plan.opacity.from }, { opacity: plan.opacity.to }],
      options(plan.opacity),
    );
    const mine = [height, opacity];
    running.current = mine;
    let left = mine.length;
    const done = (): void => {
      if (running.current !== mine || --left > 0) return;
      running.current = [];
      if (current === "opening") {
        for (const a of mine) a.cancel();
        ended.current = true;
        setPhase("open");
      } else {
        // Its rows are out of the list's layout already (height 0): tell the glide now, then unmount.
        el.dispatchEvent(new Event(FOLD_END, { bubbles: true }));
        setPhase("closed");
      }
    };
    for (const a of mine) a.onfinish = done;
  }, [ref, current]);

  useLayoutEffect(
    () => () => {
      for (const a of running.current) a.cancel();
      running.current = [];
    },
    [],
  );
  return current;
}
