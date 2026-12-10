// The launch splash's signals: main.tsx marks the window shown once it's on
// screen, and the app marks itself ready once its first real page is showing
// (or it crashed). The splash plays in between.

type Listener = () => void;

/** A one-time signal: fires once, and late listeners hear it on the next microtask. */
function oneShot(): {
  fire: () => void;
  fired: () => boolean;
  on: (cb: Listener) => () => void;
  reset: () => void;
} {
  let done = false;
  const listeners = new Set<Listener>();
  return {
    fire: () => {
      if (done) return;
      done = true;
      const waiting = [...listeners];
      listeners.clear();
      for (const listener of waiting) listener();
    },
    fired: () => done,
    on: (cb) => {
      if (done) {
        let live = true;
        queueMicrotask(() => live && cb());
        return () => {
          live = false;
        };
      }
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    reset: () => {
      done = false;
      listeners.clear();
    },
  };
}

/** How long the splash waits on the sidebar's data once the page itself is ready, in ms. */
export const BOOT_DATA_WAIT_MS = 2500;

const ready = oneShot();
const shown = oneShot();

/** Tell the splash the first page is showing. Later calls do nothing. */
export const markAppReady = ready.fire;
export const isAppReady = ready.fired;
/** Call `cb` once the app is ready. Returns the unsubscribe. */
export const onAppReady = ready.on;

/** Tell the splash its window is on screen (after reveal_window). */
export const markWindowShown = shown.fire;
/** Call `cb` once the window is shown. Returns the unsubscribe. */
export const onWindowShown = shown.on;

/** Tests only: back to not ready and not shown. */
export function resetAppReadyForTests(): void {
  ready.reset();
  shown.reset();
}
