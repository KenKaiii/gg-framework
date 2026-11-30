// One clock for the Studio's small canvases (critter marks, working rings,
// lanes): a single rAF loop, throttled to ~11 fps, that only runs while
// something is subscribed, the window is the one in front, and the user
// hasn't asked for reduced motion.

import { prefersReducedMotion } from "./transcript-motion";
import { readMotionLevel, subscribeMotion } from "./window-motion";

type Tick = (seconds: number) => void;

const FRAME_MS = 90;
const subscribers = new Set<Tick>();
let raf = 0;
let last = 0;
let unsubscribeMotion: (() => void) | null = null;

function frame(now: number): void {
  raf = 0;
  if (now - last >= FRAME_MS) {
    last = now;
    for (const tick of subscribers) tick(now / 1000);
  }
  schedule();
}

function schedule(): void {
  if (raf || subscribers.size === 0 || readMotionLevel() !== "full") return;
  raf = requestAnimationFrame(frame);
}

/** Whether the Studio's decorative loops may move at all. */
export function studioMotionAllowed(): boolean {
  return !prefersReducedMotion();
}

/**
 * Call `tick` with the time in seconds on every frame while animating.
 * Returns the unsubscribe. With reduced motion it never ticks.
 */
export function subscribeTick(tick: Tick): () => void {
  if (!studioMotionAllowed()) return () => {};
  subscribers.add(tick);
  unsubscribeMotion ??= subscribeMotion(() => schedule());
  schedule();
  return () => {
    subscribers.delete(tick);
    if (subscribers.size === 0) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      unsubscribeMotion?.();
      unsubscribeMotion = null;
    }
  };
}
