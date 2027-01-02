// The plan review's crew, on one canvas over the feedback box. The floor is the
// plan: a numbered stake per step. The crew paces it, one critter keeps up with
// how far you've read, footprints press in coral and cool, and they react to
// what you're about to decide: hovering Accept they hop and face it, hovering
// Reject they huddle. Accepting raises the stakes into blocks and beams the
// crew out; rejecting crumbles them and the crew scatters. Decorative: the
// status line says the same in words.
//
// It runs its own rAF while the review is open and the window is in front,
// not the Studio's ~11fps ticker: it answers the pointer and the scroll
// directly, and at 11fps that read as lag.
import { useEffect, useRef } from "react";
import type { PlayCritter } from "./agent";
import { asciiHash } from "./ascii-ground";
import { ASCII_FAMILY } from "./ascii-metrics";
import { ICON_GRID, ICONS } from "./icons";
import { dotLookFor } from "./CritterMark";
import { TINT_FALLBACK, drawCritter, motionFor, type CritterMood } from "./dot-critter";
import { heatRgb, inkRgb, mixRgb, tokenRgb, useThemeName } from "./studio-ink";
import { TERRAINS, pickTerrain, terrainGlyph } from "./terrain";
import { prefersReducedMotion } from "./transcript-motion";
import { laneSize } from "./useGroundFit";
import { readMotionLevel, subscribeMotion } from "./window-motion";

export type CrewOutcome = "accept" | "reject" | "feedback";
export type CrewHover = "accept" | "reject" | null;

/** How long each decision's payoff plays before the review dissolves out. */
export const PAYOFF_MS: Readonly<Record<CrewOutcome, number>> = {
  accept: 1300,
  reject: 700,
  feedback: 700,
};
/** More stakes than this crowd the floor; the rest of a long plan goes unmarked. */
export const MAX_STAKES = 12;
/** The canvas height in CSS px (Studio.css `.plan-crew`). */
export const CREW_HEIGHT = 72;
const ROW = 8;
const FONT_PX = 8;
const IDLE_SIT_S = 60;
const replyPath = ICONS["chat-dots"].match(/ d="([^"]+)"/)?.[1];
const reply = typeof Path2D !== "undefined" && replyPath ? new Path2D(replyPath) : null;
const BEAM_FRAME_S = 0.03;
const BEAM_FRAMES = 18;
const APPEAR_AT = 6;
const PRINT_LIFE_S = 1.1;

/** Pure: each stake's x, evenly over the floor with a margin at both ends. */
export function stakeXs(steps: number, width: number): number[] {
  const n = Math.max(0, Math.min(MAX_STAKES, Math.floor(steps)));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * (width - 40) + 20));
}

/** Pure: a critter cell's size in px, growing with the floor like the sub-agent lane. */
export function crewPx(width: number): number {
  return Math.max(2, Math.round(laneSize(width) / 9));
}

/** Pure: a crew critter's box edge in px, from its cell size. */
export function crewBox(px: number): number {
  return px * 9;
}

const STEP_HEADING =
  /^(?:implementation\s+steps|steps(?:\s+to\s+implement)?|tasks|to-?dos?|todo)\s*:?$/i;

/** The plan's step items in rendered markdown: the first list under a steps heading. */
export function stepItemsIn(root: ParentNode | null): HTMLLIElement[] {
  if (!root) return [];
  for (const heading of root.querySelectorAll("h2, h3")) {
    if (!STEP_HEADING.test(heading.textContent?.trim() ?? "")) continue;
    for (let el = heading.nextElementSibling; el; el = el.nextElementSibling) {
      if (/^H[1-3]$/.test(el.tagName)) break;
      if (el.tagName === "OL") {
        return [...el.children].filter((c): c is HTMLLIElement => c.tagName === "LI");
      }
    }
  }
  return [];
}

interface Walker {
  readonly look: PlayCritter;
  readonly motion: ReturnType<typeof motionFor>;
  x: number;
  dir: 1 | -1;
  readonly lo: number;
  readonly hi: number;
  readonly speed: number;
  readonly reader: boolean;
  beamIn: number;
  beamOut: number;
  heat: number;
  hopAt: number;
  hops: number;
  gone: boolean;
  lastPrint: number;
  exitSpeed: number;
}

interface Sim {
  born: number;
  walkers: Walker[];
  prints: { col: number; t: number }[];
  grains: { x: number; y: number; vx: number; vy: number; t: number }[];
  stakeHot: number[];
  crumbled: number[];
  outcome: CrewOutcome | null;
  outcomeAt: number;
  hover: CrewHover;
  hotStep: number;
  idleSince: number;
}

interface Props {
  critters: readonly string[];
  steps: number;
  /** The step under the pointer, or -1. */
  hotStep: number;
  hover: CrewHover;
  outcome: CrewOutcome | null;
  /** The plan's scroller: one critter keeps pace with it. */
  scrollRef: React.RefObject<HTMLElement | null>;
  random?: () => number;
}

/** One crew critter as a Softie, standing on `bottom` and facing its way. */
function paintCritter(
  g: CanvasRenderingContext2D,
  w: Walker,
  x: number,
  bottom: number,
  box: number,
  mood: CritterMood,
  t: number,
  rgb: string,
  still: boolean,
): void {
  g.save();
  // Its feet (y 30 of 32) on the floor, mirrored when it walks left.
  g.translate(w.dir < 0 ? x + box : x, bottom - box + (box * 2) / 32);
  g.scale(((w.dir < 0 ? -1 : 1) * box) / 32, box / 32);
  drawCritter(g, w.look, box, mood, t, rgb, still, { ...w.motion, react: -1 });
  g.restore();
}

const tintOf = (look: PlayCritter): string =>
  tokenRgb(`--play-${look.tint}`, TINT_FALLBACK[look.tint]);

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export function PlanCrew({
  critters,
  steps,
  hotStep,
  hover,
  outcome,
  scrollRef,
  random = Math.random,
}: Props): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ hotStep, hover, outcome });
  const redraw = useRef<(() => void) | null>(null);
  const theme = useThemeName();
  useEffect(() => {
    live.current = { hotStep, hover, outcome };
  });
  // A still canvas (reduced motion, or a resting window) repaints on change.
  useEffect(() => redraw.current?.(), [theme, hotStep, hover, outcome]);

  useEffect(() => {
    const cv = canvasRef.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const still = prefersReducedMotion();
    const terrainId = pickTerrain(random);
    const terrain = TERRAINS[terrainId];
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const now0 = performance.now() / 1000;
    const sim: Sim = {
      born: still ? -Infinity : now0,
      walkers: [],
      prints: [],
      grains: [],
      stakeHot: [],
      crumbled: [],
      outcome: null,
      outcomeAt: 0,
      hover: null,
      hotStep: -1,
      idleSince: now0,
    };
    let W = 0;
    let cellW = 4.8;
    let last = now0;
    let raf = 0;

    const size = (): void => {
      W = cv.clientWidth;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(CREW_HEIGHT * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = `${FONT_PX}px ${ASCII_FAMILY}`;
      cellW = g.measureText("▓").width || 4.8;
      if (sim.walkers.length === 0 && W > 0) {
        sim.walkers = critters.slice(0, 4).map((id, i) => {
          const lo = Math.min(0.6, 0.05 + i * 0.18 + random() * 0.05);
          return {
            look: dotLookFor(id),
            motion: motionFor(id),
            x: 20 + i * Math.max(0, (W - 120) / 3),
            dir: i % 2 ? -1 : 1,
            lo,
            hi: Math.min(0.95, lo + 0.3 + random() * 0.15),
            speed: 16 + i * 3,
            reader: i === 0,
            beamIn: still ? -1 : now0 + 0.85 + i * 0.2,
            beamOut: -1,
            heat: 0,
            hopAt: -1,
            hops: 1,
            gone: false,
            lastPrint: 0,
            exitSpeed: 0,
          };
        });
      }
    };

    const beam = (x: number, ww: number, f: number, fade: number, t: number, fy: number): void => {
      if (still) return;
      const heat = heatRgb();
      const cols = Math.ceil(ww / cellW) + 1;
      const grow = Math.min(1, (f + 1) / APPEAR_AT);
      const rows = fy / ROW;
      for (let cy = 0; cy < rows && cy / rows <= grow; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          const n = asciiHash(cx + Math.floor(f) * 13, cy + Math.floor(t * 20));
          if (n < 0.35) continue;
          g.fillStyle = `rgba(${heat},${Math.max(0, 0.25 + 0.6 * fade) * (n > 0.8 ? 1 : 0.6)})`;
          g.fillText(n > 0.8 ? "▓" : n > 0.6 ? "▒" : "░", x - cellW / 2 + cx * cellW, cy * ROW);
        }
      }
    };

    const draw = (t: number): void => {
      if (W <= 0) size();
      if (W <= 0) return;
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      const ink = inkRgb();
      const heat = heatRgb();
      const dim = tokenRgb("--text-dim", "142,150,161");
      const groundInk = [
        tokenRgb(`--play-${terrain.topInk}`, TINT_FALLBACK[terrain.topInk]),
        tokenRgb(`--play-${terrain.underInk}`, TINT_FALLBACK[terrain.underInk]),
      ] as const;
      const px = crewPx(W);
      const box = crewBox(px);
      const fy = CREW_HEIGHT - ROW * 2;
      const age = t - sim.born;
      const now = live.current;

      // Notice what changed since the last frame.
      if (now.hover !== sim.hover || now.hotStep !== sim.hotStep) sim.idleSince = t;
      if (now.hover === "accept" && sim.hover !== "accept") {
        sim.walkers.forEach((w, i) => {
          w.hopAt = t + i * 0.07;
          w.hops = 1;
        });
      }
      sim.hover = now.hover;
      sim.hotStep = now.hotStep;
      if (now.outcome && !sim.outcome) {
        sim.outcome = now.outcome;
        sim.outcomeAt = t;
        sim.walkers.forEach((w, i) => {
          if (now.outcome === "accept") {
            w.hopAt = t + i * 0.05;
            w.hops = 1;
            w.beamOut = t + 0.35 + i * 0.1;
          } else {
            const ww = box;
            const dist = w.x + ww / 2 < W / 2 ? w.x + ww : W - w.x;
            w.exitSpeed = Math.max(160, dist / 0.45);
          }
        });
      }
      const since = t - sim.outcomeAt;

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, CREW_HEIGHT);
      g.font = `${FONT_PX}px ${ASCII_FAMILY}`;
      g.textBaseline = "top";

      // Ground (this showing's terrain): rises bottom row first; footprints press in coral and cool.
      sim.prints = sim.prints.filter((p) => t - p.t < PRINT_LIFE_S);
      const printAt = new Map(sim.prints.map((p) => [p.col, p.t]));
      const cols = Math.ceil(W / cellW);
      for (const r of [0, 1] as const) {
        for (let c = 0; c < cols; c++) {
          let ch = terrainGlyph(terrainId, c, r);
          const base = groundInk[r];
          const alpha = r === 0 ? 0.75 : 0.45;
          let color = `rgba(${base},${alpha})`;
          const pt = r === 0 ? printAt.get(c) : undefined;
          if (pt !== undefined) {
            const k = 1 - (t - pt) / PRINT_LIFE_S;
            ch = "▒";
            color = `rgba(${mixRgb(base, heat, k)},${alpha + (1 - alpha) * k})`;
          }
          if (ch === " ") continue;
          if (age < 1 && asciiHash(c, r + 99) > (age - (1 - r) * 0.18) / 0.45) continue;
          g.fillStyle = color;
          g.fillText(ch, c * cellW, fy + r * ROW);
        }
      }

      // Stakes: a number over a post. Hovering a step lights its stake;
      // accepting raises them into blocks; rejecting crumbles them.
      stakeXs(steps, W).forEach((x, i) => {
        const hot = clamp01((sim.stakeHot[i] ?? 0) + (sim.hotStep === i ? dt * 6 : -dt * 1.6));
        sim.stakeHot[i] = hot;
        if (sim.outcome === "reject" && (sim.crumbled[i] ?? -1) < 0 && since > i * 0.05) {
          sim.crumbled[i] = t;
          if (!still) {
            for (let k = 0; k < 10; k++) {
              sim.grains.push({
                x: x + (random() - 0.5) * 8,
                y: fy - 10 - random() * 14,
                vx: (random() - 0.5) * 30,
                vy: -random() * 20,
                t,
              });
            }
          }
        }
        if ((sim.crumbled[i] ?? -1) >= 0) return;
        const up = clamp01((age - 0.45 - i * 0.07) / 0.2);
        if (up <= 0) return;
        const rise = sim.outcome === "accept" ? clamp01((since - 0.1 - i * 0.06) / 0.3) : 0;
        const tint = rise > 0 ? 1 - clamp01((since - 0.4 - i * 0.06) / 0.8) : hot;
        const blocks = Math.round(rise * 4);
        g.fillStyle = `rgba(${mixRgb(ink, heat, tint)},${rise > 0 ? 1 : 0.55 + 0.45 * hot})`;
        if (blocks > 0) {
          for (let b = 0; b < blocks; b++) g.fillText("▓▓▓", x - cellW * 1.5, fy - (b + 1) * ROW);
        } else {
          g.fillText("┃", x - cellW / 2, fy - ROW);
          if (up > 0.5) g.fillText("┃", x - cellW / 2, fy - ROW * 2);
        }
        g.save();
        g.font = `10px ${ASCII_FAMILY}`;
        g.fillStyle = `rgba(${mixRgb(dim, heat, tint)},${(0.85 + 0.15 * tint) * up})`;
        g.fillText(String(i + 1), x - 3, fy - ROW * (blocks > 0 ? blocks : 2) - 13);
        g.restore();
      });
      sim.grains = sim.grains.filter((p) => t - p.t < 1.2);
      for (const p of sim.grains) {
        const a = t - p.t;
        g.fillStyle = `rgba(${dim},${0.8 * (1 - a / 1.2)})`;
        g.fillText(
          a < 0.4 ? "▒" : "░",
          p.x + p.vx * a,
          Math.min(fy + 2, p.y + p.vy * a + 60 * a * a),
        );
      }

      // The crew.
      const scroller = scrollRef.current;
      const range = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
      const readF = scroller && range > 0 ? scroller.scrollTop / range : 0;
      const sitter = sim.walkers.length > 1 ? 1 : 0;
      const waiting = !sim.outcome && !still && t - sim.idleSince > IDLE_SIT_S;
      const stakes = stakeXs(steps, W);
      sim.walkers.forEach((w, i) => {
        if (w.gone) return;
        const ww = box;
        const own = tintOf(w.look);
        if (w.beamIn > 0) {
          const f = (t - w.beamIn) / BEAM_FRAME_S;
          if (f < 0) return;
          if (f <= BEAM_FRAMES) {
            beam(w.x, ww, f, 1 - Math.abs(f - APPEAR_AT) / BEAM_FRAMES, t, fy);
            if (f < APPEAR_AT) return;
            w.heat = clamp01(1 - (f - APPEAR_AT) / (BEAM_FRAMES - APPEAR_AT));
            paintCritter(g, w, w.x, fy + 1, box, "idle", t, mixRgb(own, heat, w.heat), still);
            return;
          }
          w.beamIn = -1;
          w.heat = 0;
        }
        let moving = false;
        const go = (target: number, speed: number): void => {
          const d = target - w.x;
          if (Math.abs(d) < 1.5) return;
          w.dir = d > 0 ? 1 : -1;
          w.x += Math.sign(d) * Math.min(Math.abs(d), speed * dt);
          moving = true;
        };
        const sits = waiting && i === sitter;
        if (still) {
          // Standing where they arrived.
        } else if (sim.outcome === "accept") {
          // Hop, then beam out (below).
        } else if (sim.outcome) {
          if (since > 0.1 + i * 0.04) go(w.x + ww / 2 < W / 2 ? -ww - 4 : W + 4, w.exitSpeed);
          if (w.x <= -ww || w.x >= W) w.gone = true;
        } else if (sim.hover === "accept") {
          w.dir = 1;
        } else if (sim.hover === "reject") {
          go(W / 2 - ww / 2 + (i - 1.5) * (ww + 2), 60);
          if (!moving) w.dir = i < 2 ? 1 : -1;
        } else if (sits) {
          // Sat down where it was.
        } else if (
          sim.hotStep >= 0 &&
          stakes[sim.hotStep] !== undefined &&
          i === nearest(stakes[sim.hotStep] ?? 0)
        ) {
          go((stakes[sim.hotStep] ?? 0) - ww - 4, 70);
          if (!moving) w.dir = 1;
        } else if (w.reader) {
          go(10 + readF * (W - ww - 20), 50);
        } else {
          const lo = w.lo * (W - ww);
          const hi = w.hi * (W - ww);
          if (w.x <= lo) w.dir = 1;
          if (w.x >= hi) w.dir = -1;
          w.x += w.dir * w.speed * dt;
          moving = true;
        }
        if (moving && Math.abs(w.x - w.lastPrint) > cellW * 2.2) {
          w.lastPrint = w.x;
          sim.prints.push({ col: Math.floor((w.x + ww / 2) / cellW), t });
        }
        let lift = 0;
        if (w.hopAt > 0 && !still) {
          const a = t - w.hopAt;
          if (a >= 0 && a < 0.3 * w.hops) lift = Math.sin(((a % 0.3) / 0.3) * Math.PI) * 6;
        }
        let shown = true;
        if (w.beamOut > 0) {
          const f = (t - w.beamOut) / BEAM_FRAME_S;
          if (f >= 0) {
            w.heat = clamp01(f / APPEAR_AT);
            beam(w.x, ww, f, 1 - Math.abs(f - 8) / BEAM_FRAMES, t, fy);
            if (f > 8) shown = false;
            if (f > BEAM_FRAMES) w.gone = true;
          }
        }
        if (!shown) return;
        const mood: CritterMood = sits ? "asleep" : moving ? "working" : "idle";
        // A walking critter bobs a cell on its stride.
        const bob = moving && !still && Math.floor(t * 4.5 + i) % 2 ? px : 0;
        paintCritter(
          g,
          w,
          w.x,
          fy + 1 - lift - bob,
          box,
          mood,
          t,
          mixRgb(own, heat, w.heat),
          still,
        );
        if (sits && reply) {
          g.save();
          g.translate(w.x + ww / 2 - 7, fy - box * 0.8 - 13 + Math.sin(t * 2.4) * 1.5);
          g.scale(14 / ICON_GRID, 14 / ICON_GRID);
          g.fillStyle = `rgb(${heat})`;
          g.fill(reply);
          g.restore();
        }
      });
    };

    const nearest = (x: number): number => {
      let best = -1;
      let d = Infinity;
      sim.walkers.forEach((w, i) => {
        if (w.reader || w.gone || Math.abs(w.x - x) >= d) return;
        d = Math.abs(w.x - x);
        best = i;
      });
      return best;
    };

    const loop = (ms: number): void => {
      raf = 0;
      draw(ms / 1000);
      schedule();
    };
    const schedule = (): void => {
      if (raf || still || readMotionLevel() !== "full") return;
      raf = requestAnimationFrame(loop);
    };
    redraw.current = () => {
      if (!raf) draw(performance.now() / 1000);
    };
    size();
    draw(now0);
    schedule();
    const wake = (): void => {
      sim.idleSince = performance.now() / 1000;
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", wake);
    window.addEventListener("wheel", wake, { passive: true });
    const unsubscribe = subscribeMotion(() => {
      // Back in front: don't let the pause count as time walked.
      last = performance.now() / 1000;
      schedule();
    });
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            size();
            redraw.current?.();
          });
    ro?.observe(cv);
    return () => {
      cancelAnimationFrame(raf);
      redraw.current = null;
      unsubscribe();
      ro?.disconnect();
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("wheel", wake);
    };
  }, [critters, steps, scrollRef, random]);

  return <canvas ref={canvasRef} className="plan-crew" aria-hidden="true" />;
}
