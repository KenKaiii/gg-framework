/**
 * The transcript's two scripted moves, in the same dissolve language as the
 * plan pane (`plan-dissolve-in` in App.css): content resolves out of a soft
 * blur instead of sliding.
 *
 * Both run as Web Animations with NO `fill`, so a finished animation drops off
 * the timeline by itself. A held (`fill: "forwards"`) animation on a node that
 * is later removed stays on WebKit's timeline for the life of the window (see
 * `discard` in critter-fx.ts), so nothing here holds a frame.
 */

/** Equal to `--ease-out` / `--ease-in` in App.css; scripts/motion-tokens.test.mjs enforces it. */
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

const HIDDEN: Keyframe = { opacity: 0, filter: "blur(8px)" };
const SHOWN: Keyframe = { opacity: 1, filter: "blur(0px)" };

/** Session-local high-water mark: cancellation, paging and Activity cannot replay rows. */
export function createEntranceLifetime(firstId: number): {
  consume: (id: number) => boolean;
  settle: (id: number) => void;
} {
  let next = firstId;
  return {
    consume(id) {
      if (id < next) return false;
      next = id + 1;
      return true;
    },
    settle(id) {
      next = Math.max(next, id + 1);
    },
  };
}

/** Opacity only. Geometry belongs to the layout transaction, not each new row. */
export function enterTranscriptRow(el: HTMLElement): () => void {
  if (prefersReducedMotion() || typeof el.animate !== "function") return () => {};
  const token = getComputedStyle(el).getPropertyValue("--dur-dissolve").trim();
  const duration = parseFloat(token) * (token.endsWith("ms") ? 1 : 1000);
  const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: Number.isFinite(duration) ? duration : 0,
    easing: EASE_OUT,
  });
  return () => animation.cancel();
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

/**
 * Older rows just mounted above the reader: blur-fade them in. Walks up from
 * `below` (the row that was first before the load) and stops a screen above
 * the viewport, since rows further up finish animating before anyone scrolls
 * to them.
 */
export function dissolveInAbove(scroller: HTMLElement, below: Element): void {
  if (typeof below.animate !== "function") return;
  const reduce = prefersReducedMotion();
  const limit = scroller.getBoundingClientRect().top - scroller.clientHeight;
  for (let node = below.previousElementSibling; node; node = node.previousElementSibling) {
    if (node.getBoundingClientRect().bottom < limit) break;
    node.animate(reduce ? [{ opacity: 0 }, { opacity: 1 }] : [HIDDEN, SHOWN], {
      duration: reduce ? 160 : 420,
      easing: EASE_OUT,
    });
  }
}

/**
 * Restored history just replaced the skeleton: blur-fade in the rows on
 * screen, together, so the chat resolves in place instead of snapping. Rows
 * off screen are left alone (nobody sees them arrive). Same no-`fill` rule as
 * everything here.
 */
export function dissolveInVisible(scroller: HTMLElement): void {
  if (typeof scroller.animate !== "function") return;
  const reduce = prefersReducedMotion();
  const view = scroller.getBoundingClientRect();
  for (const node of Array.from(scroller.children)) {
    const box = node.getBoundingClientRect();
    if (box.bottom < view.top || box.top > view.bottom) continue;
    node.animate(reduce ? [{ opacity: 0 }, { opacity: 1 }] : [HIDDEN, SHOWN], {
      duration: reduce ? 160 : 420,
      easing: EASE_OUT,
    });
  }
}

/**
 * Restored history just replaced the skeleton: keep it invisible while it
 * settles at the bottom, then dissolve in the rows on screen. Settled means
 * `busy` is false (rows still mounting), `ready` resolved (fonts), and the
 * scroll shape unchanged for two frames; `capMs` bounds the wait. Nothing
 * paints mid-settle, so the chat appears once, already in place. Returns a
 * cancel, which shows it as it is.
 */
export function revealWhenSettled(
  scroller: HTMLElement,
  settle: () => void,
  {
    ready = Promise.resolve(),
    busy = () => false,
    capMs = 400,
  }: { ready?: PromiseLike<unknown>; busy?: () => boolean; capMs?: number } = {},
): () => void {
  if (typeof scroller.animate !== "function") {
    settle();
    return () => undefined;
  }
  // Opacity only on the scroller: blurring it would smear its edge and scrollbar.
  // Outlasts the cap so a late timer never uncovers a half-settled frame.
  const hold = scroller.animate([{ opacity: 0 }, { opacity: 0 }], { duration: capMs + 1000 });
  let done = false;
  let raf = 0;
  let readyNow = false;
  const markReady = (): void => {
    readyNow = true;
  };
  void Promise.resolve(ready).then(markReady, markReady);
  const stop = (): void => {
    done = true;
    window.clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
  const finish = (): void => {
    if (done) return;
    stop();
    settle();
    // Rows start hidden in the same task the hold ends, so no frame shows them.
    dissolveInVisible(scroller);
    hold.cancel();
  };
  let shape = "";
  let calm = 0;
  const tick = (): void => {
    settle();
    const now = `${scroller.scrollHeight}:${scroller.scrollTop}:${scroller.clientHeight}`;
    calm = now === shape && !busy() ? calm + 1 : 0;
    shape = now;
    if (calm >= 2 && readyNow) finish();
    else raf = requestAnimationFrame(tick);
  };
  const timer = window.setTimeout(finish, capMs);
  raf = requestAnimationFrame(tick);
  return () => {
    stop();
    hold.cancel();
  };
}

/**
 * Dissolve the transcript out, `land` (jump the scroll position) while it is
 * invisible, then resolve it back in, so a long jump reads as one cut instead
 * of a blur of passing rows. Returns a cancel (for unmount, or a newer jump
 * taking over); it never lands. Reduced motion just lands.
 */
export function teleport(scroller: HTMLElement, land: () => void): () => void {
  if (typeof scroller.animate !== "function" || prefersReducedMotion()) {
    land();
    return () => undefined;
  }
  let current: Animation = scroller.animate([SHOWN, HIDDEN], {
    duration: 160,
    easing: EASE_IN,
  });
  current.onfinish = () => {
    land();
    // Started in the same task the out-dissolve ends, so the frame that would
    // show the old position at full opacity is never painted.
    current = scroller.animate([HIDDEN, SHOWN], { duration: 260, easing: EASE_OUT });
  };
  return () => current.cancel();
}
