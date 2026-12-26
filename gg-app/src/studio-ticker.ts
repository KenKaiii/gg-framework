// One clock for the Studio's small canvases (critter marks, working rings,
// lanes): a single loop at ~11 fps, asleep between ticks, that only runs while
// something is subscribed, the window is the one in front, and the user
// hasn't asked for reduced motion.

import { prefersReducedMotion } from "./transcript-motion";
import { readMotionLevel, subscribeMotion } from "./window-motion";

type Tick = (seconds: number) => void;

const FRAME_MS = 90;
const subscribers = new Set<Tick>();
let raf = 0;
let timer = 0;
let last = 0;
let unsubscribeMotion: (() => void) | null = null;

function frame(now: number): void {
  raf = 0;
  last = now;
  for (const tick of subscribers) tick(now / 1000);
  schedule();
}

function canRun(): boolean {
  return subscribers.size > 0 && readMotionLevel() === "full";
}

function schedule(): void {
  if (raf || timer || !canRun()) return;
  // Sleep between ticks: a pending rAF makes WebKit render every display frame, even an idle one.
  const wait = Math.max(0, FRAME_MS - (performance.now() - last));
  timer = window.setTimeout(() => {
    timer = 0;
    if (canRun()) raf = requestAnimationFrame(frame);
  }, wait);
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
      window.clearTimeout(timer);
      raf = 0;
      timer = 0;
      unsubscribeMotion?.();
      unsubscribeMotion = null;
    }
  };
}
