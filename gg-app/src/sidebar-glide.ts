import { useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "./transcript-motion";

// Mirrored by scripts/motion-tokens.test.mjs: rows glide like the chat's, and
// arrive in the app's dissolve.
const DURATION_MS = 220;
const DISSOLVE_MS = 340;
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
/** More arrivals than this at once is a new list (another view), not news: no dissolve. */
const MAX_ENTERING = 6;

/** Where one item sat: inside which scope, and how far down it. */
export interface GlideSpot {
  scope: string;
  top: number;
}

/**
 * Pure: what moved between two layouts. An item that stayed in its scope and
 * moved glides from where it is seen now (`shown`: a glide still in flight)
 * to its new place; one that's new to its scope dissolves in, unless a whole
 * new list arrived at once.
 */
export function planGlides(
  prev: ReadonlyMap<string, GlideSpot>,
  next: ReadonlyMap<string, GlideSpot>,
  shown: ReadonlyMap<string, number> = new Map(),
): { moves: { key: string; dy: number }[]; enters: string[] } {
  const moves: { key: string; dy: number }[] = [];
  const enters: string[] = [];
  for (const [key, spot] of next) {
    const was = prev.get(key);
    if (!was || was.scope !== spot.scope) {
      enters.push(key);
      continue;
    }
    if (Math.abs(was.top - spot.top) < 0.5) continue;
    moves.push({ key, dy: was.top - spot.top + (shown.get(key) ?? 0) });
  }
  const freshList = prev.size === 0 || enters.length > MAX_ENTERING;
  return { moves, enters: freshList ? [] : enters };
}

const offsetY = (node: HTMLElement): number =>
  parseFloat((getComputedStyle(node).translate ?? "").split(" ")[1] ?? "") || 0;

/**
 * Glides the sidebar's items (`data-glide="<key>"`) to their new places when
 * the list reorders, and dissolves new ones in. Positions are read inside the
 * nearest `data-glide-scope`, so a row moves with its project and only glides
 * on its own when it moves within it. Pinned items dragged into place
 * (`data-pin-key`) are left to the drag.
 */
export function useSidebarGlide(root: RefObject<HTMLElement | null>, enabled: boolean): void {
  const spots = useRef<Map<string, GlideSpot>>(new Map());
  const flights = useRef<Map<string, Animation>>(new Map());
  useLayoutEffect(() => {
    const box = root.current;
    if (!box) return;
    const nodes = new Map<string, HTMLElement>();
    const next = new Map<string, GlideSpot>();
    const shown = new Map<string, number>();
    for (const node of box.querySelectorAll<HTMLElement>("[data-glide]")) {
      const key = node.dataset.glide!;
      if (node.hasAttribute("data-pin-key") || nodes.has(key)) continue;
      const scope = node.parentElement?.closest<HTMLElement>("[data-glide-scope]") ?? box;
      const oy = flights.current.has(key) ? offsetY(node) : 0;
      const top =
        node.getBoundingClientRect().top - scope.getBoundingClientRect().top + scope.scrollTop - oy;
      nodes.set(key, node);
      next.set(key, { scope: scope.dataset.glideScope || "root", top });
      if (oy) shown.set(key, oy);
    }
    const prev = spots.current;
    spots.current = next;
    for (const key of flights.current.keys()) if (!nodes.has(key)) flights.current.delete(key);
    if (!enabled || prefersReducedMotion()) return;
    const { moves, enters } = planGlides(prev, next, shown);
    for (const { key, dy } of moves) {
      const node = nodes.get(key)!;
      if (typeof node.animate !== "function") continue;
      flights.current.get(key)?.cancel();
      const flight = node.animate([{ translate: `0px ${dy}px` }, { translate: "0px 0px" }], {
        duration: DURATION_MS,
        easing: EASING,
      });
      flights.current.set(key, flight);
      flight.onfinish = () => flights.current.get(key) === flight && flights.current.delete(key);
    }
    for (const key of enters) {
      const node = nodes.get(key)!;
      if (typeof node.animate !== "function") continue;
      // No `fill`: a finished animation drops off the timeline (see transcript-motion.ts).
      node.animate(
        [
          { opacity: 0, filter: "blur(6px)" },
          { opacity: 1, filter: "blur(0px)" },
        ],
        { duration: DISSOLVE_MS, easing: EASING },
      );
    }
  });
}
