// The launch splash's one signal: the app calls markAppReady() once its first
// real page is on screen (or it crashed), and the splash dissolves away.

type Listener = () => void;

let ready = false;
const listeners = new Set<Listener>();

/** Tell the splash the first page is showing. Later calls do nothing. */
export function markAppReady(): void {
  if (ready) return;
  ready = true;
  const waiting = [...listeners];
  listeners.clear();
  for (const listener of waiting) listener();
}

export function isAppReady(): boolean {
  return ready;
}

/** Call `cb` once the app is ready (on the next microtask if it already is). Returns the unsubscribe. */
export function onAppReady(cb: Listener): () => void {
  if (ready) {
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
}

/** Tests only: back to not ready. */
export function resetAppReadyForTests(): void {
  ready = false;
  listeners.clear();
}
