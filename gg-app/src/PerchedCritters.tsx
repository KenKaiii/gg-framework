import { useEffect, useRef } from "react";
import { CritterMark } from "./CritterMark";
import { studioMotionAllowed } from "./studio-ticker";
import { readMotionLevel, subscribeMotion } from "./window-motion";

/** A perched critter's box edge in CSS px. */
export const PERCH_SIZE = 20;
/** The glyphs a critter can stand on (a letter's edge is ░); dust (. ·) gives way. Moving grains are ruled out by settling. */
const SOLID = "░▒▓█";
/** The widest dip (px) a critter hops over instead of dropping into it. */
const HOP_SPAN = PERCH_SIZE * 2;
/** How high (px) a hop over a dip arcs. */
const HOP_LIFT = 6;
/** Gravity in px/s², for falls and jumps. */
const GRAVITY = 1400;
/** A column that wore away holds no one for this long (s), so it reads as gone, not as debris. */
const WEAR_HOLD = 0.6;
/** A column that grew is footing only once it has been still this long (s). */
const GROW_HOLD = 0.25;

/** Pure: the highest row with a solid glyph across columns c0..c1, or rows.length for none. */
export function perchRow(rows: readonly string[], c0: number, c1: number): number {
  let top = rows.length;
  for (let c = Math.max(0, c0); c <= c1; c++)
    for (let r = 0; r < top; r++)
      if (SOLID.includes(rows[r]?.[c] ?? " ")) {
        top = r;
        break;
      }
  return top;
}

/**
 * Pure: each column's footing with dips up to `span` columns wide bridged at the
 * lower of their two rims, so a critter crosses a letter's hollow or the gap
 * between letters instead of dropping into it.
 */
export function bridgeDips(tops: readonly number[], span: number): number[] {
  return tops.map((top, c) => {
    let left = Infinity;
    let right = Infinity;
    for (let i = Math.max(0, c - span); i < c; i++) left = Math.min(left, tops[i] ?? Infinity);
    for (let i = c + 1; i <= Math.min(tops.length - 1, c + span); i++)
      right = Math.min(right, tops[i] ?? Infinity);
    return Math.min(top, Math.max(left, right));
  });
}

interface Walker {
  x: number;
  y: number;
  vy: number;
  air: boolean;
  dir: number;
  speed: number;
}

/**
 * The home's critters walking across the tops of the phrase's letters (the
 * <pre> behind `wordsRef`), hopping the dips between them. When a letter wears
 * away they fall to the ground under it, and they jump back up once the next
 * phrase's letters have formed. Decorative.
 */
export function PerchedCritters({
  critters,
  wordsRef,
  cols,
  still,
}: {
  readonly critters: readonly string[];
  readonly wordsRef: React.RefObject<HTMLPreElement | null>;
  /** Characters across the phrase, so a column maps to px. */
  readonly cols: number;
  readonly still: boolean;
}): React.ReactElement {
  const layerRef = useRef<HTMLDivElement>(null);
  // Walkers outlive re-renders and re-runs, so nobody snaps back to the start.
  const walkersRef = useRef(new Map<string, Walker>());
  // The parent rebuilds the list each render; only a real change re-runs the effect.
  const roster = critters.join("\n");

  useEffect(() => {
    const layer = layerRef.current;
    const pre = wordsRef.current;
    if (!layer || !pre) return;
    const keys = roster ? roster.split("\n") : [];
    const known = walkersRef.current;
    for (const key of known.keys()) if (!keys.includes(key)) known.delete(key);
    const walkers = keys.map((key, i) => {
      let k = known.get(key);
      if (!k) {
        k = { x: -1, y: Number.NaN, vy: 0, air: false, dir: i % 2 ? -1 : 1, speed: 20 + i * 5 };
        known.set(key, k);
      }
      return { k, el: layer.children[i] as HTMLElement | undefined };
    });
    // Each column's top, and until when it is still settling (wearing away or forming).
    const seen = new Int16Array(cols).fill(-1);
    const unsettled = new Float64Array(cols);
    let last = -1;
    let clock = 0;
    // Layout px (offsetWidth), not a DOMRect: the app zooms <html> with CSS zoom.
    const place = (t: number, moving: boolean): void => {
      const w = pre.offsetWidth;
      const h = pre.offsetHeight;
      if (w <= 0 || h <= 0) return;
      const rows = (pre.textContent ?? "").split("\n");
      const cw = w / cols;
      const ch = h / Math.max(1, rows.length);
      const dt = !moving || last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      if (moving) last = t;
      clock += dt;
      const tops = Array.from({ length: cols }, (_, c) => {
        const top = perchRow(rows, c, c);
        const was = seen[c] ?? -1;
        if (moving && was >= 0 && top !== was)
          unsettled[c] = Math.max(unsettled[c] ?? 0, clock + (top > was ? WEAR_HOLD : GROW_HOLD));
        seen[c] = top;
        // A settling column is no footing: falls go all the way down, in one drop.
        return moving && clock < (unsettled[c] ?? 0) ? rows.length : top;
      });
      const bridged = bridgeDips(tops, Math.ceil(HOP_SPAN / cw));
      walkers.forEach(({ k, el }, i) => {
        if (k.x < 0) k.x = ((i + 0.5) / walkers.length) * (w - PERCH_SIZE);
        if (moving) {
          k.x += k.dir * k.speed * dt;
          if (k.x <= 0) k.dir = 1;
          if (k.x >= w - PERCH_SIZE) k.dir = -1;
        }
        k.x = Math.max(0, Math.min(w - PERCH_SIZE, k.x));
        const c0 = Math.max(0, Math.floor((k.x + 4) / cw));
        const c1 = Math.min(cols - 1, Math.floor((k.x + PERCH_SIZE - 4) / cw));
        let raw = rows.length;
        let row = rows.length;
        for (let c = c0; c <= c1; c++) {
          raw = Math.min(raw, tops[c] ?? rows.length);
          row = Math.min(row, bridged[c] ?? rows.length);
        }
        // Over a bridged dip: a small arc from rim to rim, so it reads as a hop.
        let lift = 0;
        if (row < raw) {
          let a = c0;
          let b = c1;
          while (a > 0 && (bridged[a - 1] ?? 0) < (tops[a - 1] ?? 0)) a--;
          while (b < cols - 1 && (bridged[b + 1] ?? 0) < (tops[b + 1] ?? 0)) b++;
          const from = a * cw - 4;
          const to = (b + 1) * cw - PERCH_SIZE + 4;
          const p = to > from ? Math.max(0, Math.min(1, (k.x - from) / (to - from))) : 0.5;
          lift = HOP_LIFT * Math.sin(Math.PI * p);
        }
        const target = (row >= rows.length ? h : row * ch) - PERCH_SIZE - lift;
        if (Number.isNaN(k.y) || !moving) {
          k.y = target;
          k.vy = 0;
          k.air = false;
        } else if (k.air) {
          k.vy += GRAVITY * dt;
          k.y += k.vy * dt;
          if (k.vy >= 0 && k.y >= target) {
            // Landed; a letter that formed under the fall is jumped onto, not popped onto.
            if (k.y - target > 3) k.vy = -Math.sqrt(2 * GRAVITY * (k.y - target + HOP_LIFT));
            else {
              k.y = target;
              k.vy = 0;
              k.air = false;
            }
          }
        } else if (target < k.y - 3) {
          k.air = true;
          k.vy = -Math.sqrt(2 * GRAVITY * (k.y - target + HOP_LIFT));
        } else if (target > k.y + 3) {
          k.air = true;
          k.vy = 0;
        } else k.y = target;
        if (el) el.style.transform = `translate(${k.x}px, ${k.y}px) scaleX(${k.dir})`;
      });
    };
    const ro =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => place(last, false));
    ro?.observe(pre);
    if (still || !studioMotionAllowed()) {
      place(0, false);
      return () => ro?.disconnect();
    }
    let raf = 0;
    const step = (ms: number): void => {
      place(ms / 1000, true);
      raf = requestAnimationFrame(step);
    };
    const play = (): void => {
      if (raf) return;
      // Back in front: the pause doesn't count as time walked.
      last = -1;
      raf = requestAnimationFrame(step);
    };
    const pause = (): void => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    if (walkers.some(({ k }) => Number.isNaN(k.y))) place(0, false);
    if (readMotionLevel() === "full") play();
    const unsubscribe = subscribeMotion((level) => (level === "full" ? play() : pause()));
    return () => {
      unsubscribe();
      pause();
      ro?.disconnect();
    };
  }, [roster, wordsRef, cols, still]);

  return (
    <div ref={layerRef} className="perch-layer" aria-hidden="true">
      {critters.map((key) => (
        <span key={key} className="perch">
          <CritterMark critter={key} size={PERCH_SIZE} walking={!still} align="bottom" />
        </span>
      ))}
    </div>
  );
}
