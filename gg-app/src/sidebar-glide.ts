import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { viewportScale } from "./motion-geometry";
import { FOLD_END } from "./sidebar-fold";
import { prefersReducedMotion } from "./transcript-motion";

// Mirrored by scripts/motion-tokens.test.mjs: rows glide like the chat's, and
// arrive in the app's dissolve.
const DURATION_MS = 220;
const DISSOLVE_MS = 340;
/** How long a row that left takes to fade from where it was; the rows under it wait this long to close the gap. */
const EXIT_MS = 90;
/** How long a whole new list (another mode's) takes to fade in. */
export const LIST_FADE_MS = 140;
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
/** More arrivals than this at once is a new list (another view), not news: no dissolve. */
const MAX_ENTERING = 6;

/** Where one item sat: inside which scope, and how far down it. */
export interface GlideSpot {
  scope: string;
  top: number;
  /** How far down the whole list, for an item that moves to another scope. */
  abs?: number;
  /** The nearest glide item it sits inside, which may be moving too. */
  parent?: string;
  /** Where it sat in the scroller's content, and its width there (for a row that leaves). */
  left?: number;
  width?: number;
}

/**
 * Pure: what moved between two layouts. An item that stayed in its scope and
 * moved glides from where it is seen now (`shown`: a glide still in flight)
 * to its new place. One that moved to another scope (a session into or out of
 * Now) glides across the list, less whatever its new parent glides; one that's
 * new dissolves in, unless a whole new list arrived at once. `next` is in
 * document order, so a parent's glide is known before its children's.
 */
export function planGlides(
  prev: ReadonlyMap<string, GlideSpot>,
  next: ReadonlyMap<string, GlideSpot>,
  shown: ReadonlyMap<string, number> = new Map(),
): { moves: { key: string; dy: number }[]; enters: string[] } {
  const moves: { key: string; dy: number }[] = [];
  const enters: string[] = [];
  const planned = new Map<string, number>();
  const carried = (spot: GlideSpot): number => {
    let dy = 0;
    for (let at = spot.parent; at !== undefined; at = next.get(at)?.parent) {
      dy += planned.get(at) ?? 0;
    }
    return dy;
  };
  for (const [key, spot] of next) {
    const was = prev.get(key);
    if (!was) {
      enters.push(key);
      continue;
    }
    let dy: number;
    if (was.scope === spot.scope) dy = was.top - spot.top;
    else if (was.abs !== undefined && spot.abs !== undefined)
      dy = was.abs - spot.abs - carried(spot);
    else {
      enters.push(key);
      continue;
    }
    if (Math.abs(dy) < 0.5) continue;
    dy += shown.get(key) ?? 0;
    planned.set(key, dy);
    moves.push({ key, dy });
  }
  const freshList = prev.size === 0 || enters.length > MAX_ENTERING;
  return { moves, enters: freshList ? [] : enters };
}

/**
 * Pure: the items that left, each once: not one whose parent left with it (the
 * parent fades as a whole), and none when most of the list went at once (a
 * whole list replaced is not one item leaving).
 */
export function planExits(
  prev: ReadonlyMap<string, GlideSpot>,
  next: ReadonlyMap<string, GlideSpot>,
): string[] {
  const gone = [...prev.keys()].filter((key) => !next.has(key));
  if (gone.length > MAX_ENTERING) return [];
  return gone.filter((key) => {
    const parent = prev.get(key)?.parent;
    return parent === undefined || next.has(parent);
  });
}

/** A copy of an item that just left, faded out where it was, then removed. */
function fadeOut(box: HTMLElement, node: HTMLElement, spot: GlideSpot): void {
  if (typeof node.animate !== "function" || spot.abs === undefined) return;
  const ghost = node.cloneNode(true) as HTMLElement;
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>("[data-glide]")])
    el.removeAttribute("data-glide");
  // Not a drag peer of the list it fades over (usePinDrag reads its box's children).
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>("[data-pin-key]")]) {
    el.removeAttribute("data-pin-key");
    el.removeAttribute("data-pin-group");
  }
  ghost.setAttribute("data-ghost", node.dataset.glide ?? "");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  Object.assign(ghost.style, {
    position: "absolute",
    top: `${spot.abs}px`,
    left: `${spot.left ?? 0}px`,
    width: `${spot.width ?? node.offsetWidth}px`,
    margin: "0",
    pointerEvents: "none",
  });
  box.appendChild(ghost);
  const exit = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: EXIT_MS,
    easing: EASING,
  });
  exit.onfinish = () => ghost.remove();
  exit.oncancel = () => ghost.remove();
}

// Glides move rows with `transform`, which the compositor animates on its own:
// a row keeps gliding through a busy frame (a chat opening) instead of
// freezing and then landing in one step.
const offsetY = (node: HTMLElement): number => {
  const transform = getComputedStyle(node).transform;
  if (!transform || transform === "none" || typeof DOMMatrixReadOnly === "undefined") return 0;
  return new DOMMatrixReadOnly(transform).m42;
};

/** Where every item is now (where it rests, under any glide in flight), without moving anything. */
function measure(
  box: HTMLElement,
  flights: ReadonlyMap<string, Animation>,
): { nodes: Map<string, HTMLElement>; next: Map<string, GlideSpot>; shown: Map<string, number> } {
  const nodes = new Map<string, HTMLElement>();
  const next = new Map<string, GlideSpot>();
  const shown = new Map<string, number>();
  // In-flight offsets of each item and the items around it, so `abs` is where it rests.
  const lift = new Map<string, number>();
  // DOMRects include zoom; scroll offsets, transforms and ghost styles use layout pixels.
  const bounds = box.getBoundingClientRect();
  const { scrollTop, scrollLeft } = box;
  const scopes = new Map<HTMLElement, number>();
  const scale = viewportScale(box, bounds);
  // The Search disclosure moves the whole list; don't replay its inset as a reorder.
  const inset = Number.parseFloat(getComputedStyle(box).paddingTop) || 0;
  scopes.set(box, bounds.top + inset * scale - scrollTop * scale);
  for (const node of box.querySelectorAll<HTMLElement>("[data-glide]")) {
    const key = node.dataset.glide!;
    if (nodes.has(key)) continue;
    if (node.closest("[data-folding]")) continue;
    const scope = node.parentElement?.closest<HTMLElement>("[data-glide-scope]") ?? box;
    const parent = node.parentElement?.closest<HTMLElement>("[data-glide]")?.dataset.glide;
    const oy = flights.has(key) ? offsetY(node) : 0;
    const up = oy + (parent !== undefined ? (lift.get(parent) ?? 0) : 0);
    lift.set(key, up);
    const rect = node.getBoundingClientRect();
    let scopeTop = scopes.get(scope);
    if (scopeTop === undefined) {
      scopeTop = scope.getBoundingClientRect().top - scope.scrollTop * scale;
      scopes.set(scope, scopeTop);
    }
    const top = (rect.top - scopeTop) / scale - oy;
    nodes.set(key, node);
    next.set(key, {
      scope: scope.dataset.glideScope || "root",
      top,
      abs: (rect.top - bounds.top) / scale + scrollTop - up,
      left: (rect.left - bounds.left) / scale + scrollLeft,
      width: rect.width / scale,
      ...(parent !== undefined && nodes.has(parent) ? { parent } : {}),
    });
    if (oy) shown.set(key, oy);
  }
  return { nodes, next, shown };
}

// The box itself too: dragged sections are its own children, so it carries their drag's marks.
const holds = (box: HTMLElement, selector: string): boolean =>
  box.matches(selector) || box.querySelector(selector) !== null;

/**
 * Glides the sidebar's items (`data-glide="<key>"`) to their new places when
 * the list reorders, and dissolves new ones in. Positions are read inside the
 * nearest `data-glide-scope`, so a row moves with its project and only glides
 * on its own when it moves within it. While an item is dragged
 * (`data-pin-sorting`, usePinDrag.ts) the layout from before it is kept, and
 * the drop (`data-pin-instant`) is only measured: the drag moved it. A group folding
 * (`data-folding`, sidebar-fold.ts) moves its own rows: it starts from the
 * layout as it was, so what else changed with it still glides; from then on the
 * list is only measured, and again once it ends (`gg-fold-end`). A row that
 * leaves fades first, and the rows under it close the gap after.
 */
export function useSidebarGlide(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
  /** Another list (a mode change): nothing carries over, and it fades in whole. */
  list: unknown = null,
): void {
  const spots = useRef<Map<string, GlideSpot>>(new Map());
  const flights = useRef<Map<string, Animation>>(new Map());
  // Last pass's items, so one that leaves can fade out where it was.
  const lastNodes = useRef<Map<string, HTMLElement>>(new Map());
  const layout = useRef<{ width: number; height: number } | null>(null);
  const lastList = useRef<unknown>(list);
  const wasEnabled = useRef(enabled);
  const lastFolding = useRef<Set<EventTarget>>(new Set());
  useLayoutEffect(() => {
    const box = root.current;
    if (!box) return;
    // Mid-drag the items sit under the drag's own transforms: keep the layout from before it.
    if (holds(box, "[data-pin-sorting]")) return;
    const listChanged = !Object.is(lastList.current, list);
    if (!enabled) {
      wasEnabled.current = false;
      lastList.current = list;
      layout.current = null;
      return;
    }
    // Highlight and readout changes don't reorder the list. Keep the last settled geometry.
    const width = box.clientWidth;
    const height = box.scrollHeight;
    const folding = new Set<EventTarget>(box.querySelectorAll("[data-folding]"));
    if (
      !listChanged &&
      layout.current?.width === width &&
      layout.current.height === height &&
      !folding.size &&
      !lastFolding.current.size &&
      !holds(box, "[data-pin-instant]")
    ) {
      const rows = box.querySelectorAll<HTMLElement>("[data-glide]");
      let i = 0;
      if (rows.length === lastNodes.current.size) {
        for (const [key, node] of lastNodes.current) {
          if (rows[i] !== node || node.dataset.glide !== key) break;
          i++;
        }
        if (i === rows.length) return;
      }
    }
    layout.current = { width, height };
    const { nodes, next, shown } = measure(box, flights.current);
    lastList.current = list;
    // Clearing a search restores a list, not a reorder of the filtered results.
    const prev = listChanged || !wasEnabled.current ? new Map<string, GlideSpot>() : spots.current;
    wasEnabled.current = enabled;
    const prevNodes = lastNodes.current;
    spots.current = next;
    lastNodes.current = nodes;
    for (const key of flights.current.keys()) if (!nodes.has(key)) flights.current.delete(key);
    const midFold = [...folding].some((group) => lastFolding.current.has(group));
    lastFolding.current = folding;
    if (prefersReducedMotion()) return;
    // A fold under way moves its own rows (and the ones under it), as a drop does: only take the new layout.
    if (midFold || holds(box, "[data-pin-instant]")) return;
    if (listChanged) {
      // Another mode's list: it fades in whole, quickly, instead of swapping in one frame.
      if (typeof box.animate === "function")
        box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LIST_FADE_MS, easing: EASING });
      return;
    }
    let left = 0;
    for (const key of planExits(prev, next)) {
      const was = prevNodes.get(key);
      const spot = prev.get(key);
      // Still there: it's in a group that's shutting, which fades it.
      if (was && spot && !was.isConnected) {
        fadeOut(box, was, spot);
        left++;
      }
    }
    const { moves, enters } = planGlides(prev, next, shown);
    for (const { key, dy } of moves) {
      const node = nodes.get(key)!;
      if (typeof node.animate !== "function") continue;
      flights.current.get(key)?.cancel();
      // A row left: it is gone before the rows close the gap, so none slide over it.
      const flight = node.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], {
        duration: DURATION_MS,
        easing: EASING,
        ...(left > 0 ? { delay: EXIT_MS, fill: "backwards" as const } : {}),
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
  // A fold ended: its rows (and the ones it moved) are where they now rest.
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const onEnd = (e: Event): void => {
      if (e.target) lastFolding.current.delete(e.target);
      layout.current = null;
      const { nodes, next } = measure(box, flights.current);
      spots.current = next;
      lastNodes.current = nodes;
    };
    box.addEventListener(FOLD_END, onEnd);
    return () => box.removeEventListener(FOLD_END, onEnd);
  }, [root]);
}
