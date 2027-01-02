import { flushSync } from "react-dom";
import { prefersReducedMotion } from "./transcript-motion";

export function skipExit(): boolean {
  return (
    document.documentElement.hasAttribute("data-view-transition-update") || prefersReducedMotion()
  );
}

/**
 * Switch between whole screens (home, a list, a workspace): instantly, with
 * no View Transition. A screen crossfade snapshots the entire page, and
 * WebKit (the app's webview) paints that snapshot with horizontal magenta
 * lines near the top for a frame or two. Confirmed in the app: with the
 * crossfade off the lines never appear. The incoming screen still fades in
 * through its own entrance (the lists' and the workspace's dissolve), so the
 * change doesn't pop.
 */
export function showScreen(update: () => void): void {
  update();
}

/**
 * Run a UI update inside a View Transition so the old state can animate out
 * (see the "Exits" block in App.css) while the new state is already live.
 *
 * Falls back to calling `update` directly when the API is missing (older
 * WebKitGTK, jsdom in tests) or the user asked for reduced motion, so callers
 * never depend on the animation for correctness. `flushSync` makes React
 * commit inside the callback; without it the "new" snapshot would be taken
 * before React re-rendered and nothing would appear to change.
 */
export function withViewTransition(update: () => void): void;
export function withViewTransition(
  update: () => void,
  local: true,
  surface?: HTMLElement,
): ViewTransition | undefined;
export function withViewTransition(
  update: () => void,
  local = false,
  surface?: HTMLElement,
): ViewTransition | undefined {
  const root = document.documentElement;
  // React can close a child surface while committing a parent transition.
  // That removal belongs to the existing snapshot, not a second root snapshot.
  if (skipExit() || typeof document.startViewTransition !== "function") {
    update();
    return;
  }
  // Scope only when the capture box matches the menu's original containing block.
  const scope = surface as
    (HTMLElement & { startViewTransition?: Document["startViewTransition"] }) | undefined;
  const scoped = scope?.startViewTransition?.bind(scope);
  const counter = scoped && scope ? scope : root;
  if (local) {
    counter.dataset.localTransitions = String(Number(counter.dataset.localTransitions ?? 0) + 1);
  }
  const release = (): void => {
    if (!local) return;
    const remaining = Number(counter.dataset.localTransitions ?? 1) - 1;
    if (remaining > 0) counter.dataset.localTransitions = String(remaining);
    else delete counter.dataset.localTransitions;
  };
  let updated = false;
  const commit = (): void => {
    if (updated) return;
    updated = true;
    root.setAttribute("data-view-transition-update", "");
    try {
      flushSync(update);
    } finally {
      root.removeAttribute("data-view-transition-update");
    }
  };
  try {
    const transition = scoped ? scoped(commit) : document.startViewTransition(commit);
    transition.ready.catch(ignoreSkipped);
    void settle();
    async function settle(): Promise<void> {
      try {
        await transition.finished;
      } catch {
        // A skipped transition still commits its update.
      } finally {
        release();
      }
    }
    return transition;
  } catch {
    release();
    if (!updated) update();
    return;
  }
}

function ignoreSkipped(): void {
  // Intentionally empty: skipping only loses the animation, never the update.
}
