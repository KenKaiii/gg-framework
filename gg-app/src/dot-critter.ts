// Play's captains as Dot matrix critters: a body shape quantised onto an LED
// grid, with eyes cut out of it. Ported from the Room display demo's drawDots.

import type { PlayCritter, PlayTint } from "./agent";

export type CritterMood = "idle" | "working" | "needs" | "done" | "failed" | "asleep";

/**
 * How one critter moves: its own idle habit, speed and place in the cycle, so a
 * room of them never moves in step, plus how long ago it was hovered (-1: not).
 */
export interface CritterMotion {
  readonly variant: number;
  readonly phase: number;
  readonly speed: number;
  readonly react: number;
  /** Which hover reaction is playing (REACTIONS). */
  readonly reactKind?: number;
}
export const PLAIN_MOTION: CritterMotion = { variant: 0, phase: 0, speed: 1, react: -1 };
/** A hover reaction's length, in seconds. */
export const REACT_S = 1.1;
/** Hover reactions: hop and smile, wiggle, look around, double hop, stretch, sleepy blink. */
export const REACTIONS = 6;

/** A hover reaction other than the last one, so two hovers in a row never match. */
export function nextReaction(last: number, rand: () => number = Math.random): number {
  const pick = Math.floor(rand() * (REACTIONS - 1));
  return last >= 0 && pick >= last ? pick + 1 : pick;
}
const IDLE_HABITS = 4;

/** A critter's own motion, picked from its seed (an id, else its look). */
export function motionFor(seed: string): Omit<CritterMotion, "react"> {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const u = (n: number): number => ((Math.imul(h ^ (h >>> 15), n) >>> 0) % 10007) / 10007;
  return {
    variant: Math.floor(u(2246822519) * IDLE_HABITS),
    phase: u(3266489917) * 13,
    speed: 0.82 + u(668265263) * 0.36,
  };
}

const reacting = (st: CritterMood, m: CritterMotion): boolean =>
  m.react >= 0 && m.react < REACT_S && st !== "asleep" && st !== "failed";

/** Canvas can't read CSS variables directly: these mirror Play.css's dark tints. */
export const TINT_FALLBACK: Record<PlayTint, string> = {
  grey: "236,239,242",
  sky: "90,169,255",
  butter: "255,201,64",
  sage: "79,212,126",
  sand: "255,159,67",
  lilac: "169,133,255",
  mint: "46,224,198",
  peri: "127,143,255",
  rose: "255,112,176",
  steel: "143,182,220",
  olive: "185,220,74",
};
export const FAILED_RGB = "109,115,123";

interface Body {
  d: string;
  top: number;
  eye: number;
  l: number;
  r: number;
}

const BODIES: Record<PlayCritter["body"], Body> = {
  wide: {
    d: "M16 9.5C23.6 9.5 28.5 13.6 28.5 19.6 28.5 25.4 23.4 28.8 16 28.8S3.5 25.4 3.5 19.6C3.5 13.6 8.4 9.5 16 9.5Z",
    top: 9.5,
    eye: 19,
    l: 3.5,
    r: 28.5,
  },
  round: {
    d: "M16 7.5C22.9 7.5 27 12.4 27 18.8 27 25 22.6 29 16 29S5 25 5 18.8C5 12.4 9.1 7.5 16 7.5Z",
    top: 7.5,
    eye: 18.5,
    l: 5,
    r: 27,
  },
  tall: {
    d: "M16 6C21.6 6 25 10.4 25 16.6v5.2c0 4.4-3.8 7.4-9 7.4s-9-3-9-7.4v-5.2C7 10.4 10.4 6 16 6Z",
    top: 6,
    eye: 16.8,
    l: 7,
    r: 25,
  },
  diamond: {
    d: "M16 3.6c1.3 0 2.4.6 3.3 1.5l7.6 7.8c1.7 1.8 1.7 4.6 0 6.4l-7.6 7.8c-1.8 1.9-4.8 1.9-6.6 0l-7.6-7.8c-1.7-1.8-1.7-4.6 0-6.4l7.6-7.8c.9-.9 2-1.5 3.3-1.5Z",
    top: 3.6,
    eye: 16,
    l: 4,
    r: 28,
  },
  gem: {
    d: "M13.6 5.1c1.4-1 3.4-1 4.8 0l8.4 6c1.4 1 2 2.8 1.5 4.4l-3.1 9.8c-.6 1.7-2.1 2.8-3.9 2.8H10.7c-1.8 0-3.3-1.1-3.9-2.8l-3.1-9.8c-.5-1.6.1-3.4 1.5-4.4Z",
    top: 4.4,
    eye: 17.4,
    l: 3.6,
    r: 28.4,
  },
};

function earParts(kind: PlayCritter["ears"], b: Body): Array<{ d: string; w: number }> {
  const { top: t, l, r } = b;
  const circ = (cx: number, cy: number, rr: number): string =>
    `M${cx - rr} ${cy}a${rr} ${rr} 0 1 0 ${2 * rr} 0a${rr} ${rr} 0 1 0 ${-2 * rr} 0Z`;
  switch (kind) {
    case "cat":
      return [
        {
          d: `M${l + 2.2} ${t + 6.2} ${l - 0.4} ${t - 1.2} ${l + 7.4} ${t + 1.4}Z M${r - 2.2} ${t + 6.2} ${r + 0.4} ${t - 1.2} ${r - 7.4} ${t + 1.4}Z`,
          w: 2.4,
        },
      ];
    case "round":
      return [{ d: circ(l + 4.2, t + 1.6, 3.6) + circ(r - 4.2, t + 1.6, 3.6), w: 0 }];
    case "horn":
      return [{ d: `M13.4 ${t + 1.5} 16 ${t - 4.2} 18.6 ${t + 1.5}Z`, w: 2 }];
    case "antenna":
      return [{ d: `M15.1 ${t - 3.4}h1.8v4.5h-1.8Z` + circ(16, t - 3.4, 2.2), w: 0 }];
    default:
      return [];
  }
}

const MASK_N = 128;
interface Mask {
  m: Float32Array;
  h: Float32Array;
}
const masks = new Map<string, Mask>();

function blur(src: Float32Array, n: number, r: number): Float32Array {
  let a = new Float32Array(src);
  const b = new Float32Array(n * n);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < n) s += a[y * n + xx] ?? 0;
        }
        b[y * n + x] = s / (2 * r + 1);
      }
    a = new Float32Array(n * n);
    for (let x = 0; x < n; x++)
      for (let y = 0; y < n; y++) {
        let s = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < n) s += b[yy * n + x] ?? 0;
        }
        a[y * n + x] = s / (2 * r + 1);
      }
  }
  return a;
}

/** The shape's coverage at 4× the 32-unit viewBox, plus a blurred copy for shading. */
function maskFor(c: PlayCritter): Mask {
  const key = `${c.body}/${c.ears}`;
  const cached = masks.get(key);
  if (cached) return cached;
  const m = new Float32Array(MASK_N * MASK_N);
  const cv = document.createElement("canvas");
  cv.width = cv.height = MASK_N;
  const g = cv.getContext("2d");
  if (g && typeof Path2D !== "undefined") {
    const b = BODIES[c.body];
    g.scale(4, 4);
    g.fillStyle = g.strokeStyle = "#fff";
    g.lineJoin = "round";
    for (const e of earParts(c.ears, b)) {
      const p = new Path2D(e.d);
      g.fill(p);
      if (e.w) {
        g.lineWidth = e.w;
        g.stroke(p);
      }
    }
    g.fill(new Path2D(b.d));
    const data = g.getImageData(0, 0, MASK_N, MASK_N)?.data;
    if (data) for (let i = 0; i < MASK_N * MASK_N; i++) m[i] = (data[i * 4 + 3] ?? 0) / 255;
  }
  const mask = { m, h: blur(m, MASK_N, 6) };
  masks.set(key, mask);
  return mask;
}

function samp(arr: Float32Array, u: number, v: number): number {
  const x = Math.floor(u * 4);
  const y = Math.floor(v * 4);
  return x < 0 || y < 0 || x >= MASK_N || y >= MASK_N ? 0 : (arr[y * MASK_N + x] ?? 0);
}

const ease = (p: number): number => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
function seg(p: number, pts: Array<[number, number]>): number {
  for (let i = 1; i < pts.length; i++) {
    const [p1, v1] = pts[i]!;
    if (p <= p1) {
      const [p0, v0] = pts[i - 1]!;
      return v0 + (v1 - v0) * ease(p1 === p0 ? 1 : (p - p0) / (p1 - p0));
    }
  }
  return pts[pts.length - 1]![1];
}

function eyeAnim(
  st: CritterMood,
  t0: number,
  still: boolean,
  m: CritterMotion,
): { dx: number; dy: number; open: number } {
  if (still) return { dx: st === "needs" ? 0.5 : 0, dy: st === "needs" ? -1.1 : 0, open: 1 };
  if (reacting(st, m)) {
    const p = m.react / REACT_S;
    switch (m.reactKind ?? 0) {
      case 2:
        return {
          dx: seg(p, [
            [0, 0],
            [0.12, -1.6],
            [0.35, -1.6],
            [0.48, 1.6],
            [0.7, 1.6],
            [0.84, 0],
            [1, 0],
          ]),
          dy: 0,
          open: seg(p, [
            [0, 1],
            [0.88, 1],
            [0.9, 0.08],
            [0.93, 1],
            [1, 1],
          ]),
        };
      case 3:
        return { dx: 0, dy: -1, open: 1 };
      case 4:
        return {
          dx: 0,
          dy: -1.6,
          open: seg(p, [
            [0, 1],
            [0.78, 1],
            [0.8, 0.08],
            [0.83, 1],
            [1, 1],
          ]),
        };
      case 5:
        return {
          dx: 0,
          dy: 0.6,
          open: seg(p, [
            [0, 1],
            [0.2, 0.08],
            [0.62, 0.08],
            [0.8, 1],
            [1, 1],
          ]),
        };
      default:
        return { dx: 0, dy: -1.2, open: 1 };
    }
  }
  const t = t0 * m.speed + m.phase;
  if (st === "idle" && m.variant === 1) {
    // Glances up, then a double blink.
    const p = (t % 5.5) / 5.5;
    return {
      dx: seg(p, [
        [0, 0],
        [0.2, 0],
        [0.25, -1.2],
        [0.5, -1.2],
        [0.55, 0],
        [1, 0],
      ]),
      dy: seg(p, [
        [0, 0],
        [0.2, 0],
        [0.25, -1],
        [0.5, -1],
        [0.55, 0],
        [1, 0],
      ]),
      open: seg(p, [
        [0, 1],
        [0.74, 1],
        [0.76, 0.08],
        [0.78, 1],
        [0.82, 1],
        [0.84, 0.08],
        [0.86, 1],
        [1, 1],
      ]),
    };
  }
  if (st === "idle" && m.variant === 2) {
    // Looks down, then hops (bodyLift) and blinks on landing.
    const p = (t % 6) / 6;
    return {
      dx: 0,
      dy: seg(p, [
        [0, 0],
        [0.3, 0],
        [0.35, 0.9],
        [0.6, 0.9],
        [0.66, -0.6],
        [0.8, 0],
        [1, 0],
      ]),
      open: seg(p, [
        [0, 1],
        [0.8, 1],
        [0.82, 0.08],
        [0.84, 1],
        [1, 1],
      ]),
    };
  }
  if (st === "idle" && m.variant === 3) {
    // Slow side to side, a long look each way.
    const p = (t % 8) / 8;
    return {
      dx: seg(p, [
        [0, 0],
        [0.15, -1.5],
        [0.45, -1.5],
        [0.6, 1.5],
        [0.9, 1.5],
        [1, 0],
      ]),
      dy: 0,
      open: seg(p, [
        [0, 1],
        [0.5, 1],
        [0.52, 0.08],
        [0.54, 1],
        [1, 1],
      ]),
    };
  }
  if (st === "idle") {
    const p = (t % 7) / 7;
    return {
      dx: seg(p, [
        [0, 0],
        [0.28, 0],
        [0.32, 1.5],
        [0.58, 1.5],
        [0.62, 0],
        [1, 0],
      ]),
      dy: 0,
      open: seg(p, [
        [0, 1],
        [0.86, 1],
        [0.88, 0.08],
        [0.9, 1],
        [1, 1],
      ]),
    };
  }
  if (st === "working") {
    const p = (t % 2.4) / 2.4;
    return {
      dx: seg(p, [
        [0, -1.2],
        [0.22, 1.6],
        [0.4, 1.6],
        [0.6, -1.2],
        [1, -1.2],
      ]),
      dy: 0.3,
      open: seg(p, [
        [0, 1],
        [0.82, 1],
        [0.84, 0.1],
        [0.88, 1],
        [1, 1],
      ]),
    };
  }
  if (st === "needs") {
    const p = (t % 2) / 2;
    return {
      dx: 0.5,
      dy: seg(p, [
        [0, -1.1],
        [0.55, -1.1],
        [0.7, -1.8],
        [0.85, -1.1],
        [1, -1.1],
      ]),
      open: 1,
    };
  }
  return { dx: 0, dy: 0, open: 1 };
}

/** How far the body sways sideways, in viewBox units: only the hover wiggle. */
export function bodyShift(st: CritterMood, still: boolean, m: CritterMotion): number {
  if (still || !reacting(st, m) || m.reactKind !== 1) return 0;
  const p = m.react / REACT_S;
  return 1.5 * Math.sin(p * 4 * Math.PI) * (1 - p);
}

/** How far the body bobs, in viewBox units. */
export function bodyLift(
  st: CritterMood,
  t0: number,
  still: boolean,
  m: CritterMotion = PLAIN_MOTION,
): number {
  if (still) return 0;
  if (reacting(st, m)) {
    const p = m.react / REACT_S;
    switch (m.reactKind ?? 0) {
      case 1:
      case 2:
        return 0;
      case 3:
        return seg(p, [
          [0, 0],
          [0.15, -2.2],
          [0.3, 0],
          [0.45, -2.2],
          [0.6, 0],
          [1, 0],
        ]);
      case 4:
        return seg(p, [
          [0, 0],
          [0.2, -1.6],
          [0.7, -1.6],
          [0.85, 0],
          [1, 0],
        ]);
      case 5:
        return seg(p, [
          [0, 0],
          [0.3, 0.8],
          [0.7, 0.8],
          [1, 0],
        ]);
      default:
        return seg(p, [
          [0, 0],
          [0.18, -3.6],
          [0.36, 0],
          [0.5, -1.4],
          [0.62, 0],
          [1, 0],
        ]);
    }
  }
  const t = t0 * m.speed + m.phase;
  if (st === "idle" && m.variant === 2)
    return seg((t % 6) / 6, [
      [0, 0],
      [0.66, 0],
      [0.72, -2.4],
      [0.78, 0],
      [1, 0],
    ]);
  if (st === "working") return -0.55 * (1 - Math.cos(((t % 1.2) / 1.2) * 2 * Math.PI));
  if (st === "needs")
    return seg((t % 2) / 2, [
      [0, 0],
      [0.55, 0],
      [0.66, -3.2],
      [0.78, 0],
      [1, 0],
    ]);
  return 0;
}

type Seg = Array<[number, number]>;
function eyeSegs(L: number, R: number, y: number, st: CritterMood): Seg[] {
  const out: Seg[] = [];
  for (const cx of [L, R]) {
    if (st === "done")
      out.push([
        [cx - 1.8, y + 0.8],
        [cx, y - 1.1],
        [cx + 1.8, y + 0.8],
      ]);
    else if (st === "failed")
      out.push(
        [
          [cx - 1.4, y - 1.4],
          [cx + 1.4, y + 1.4],
        ],
        [
          [cx + 1.4, y - 1.4],
          [cx - 1.4, y + 1.4],
        ],
      );
    else if (st === "asleep")
      out.push([
        [cx - 1.7, y + 0.6],
        [cx + 1.7, y + 0.6],
      ]);
  }
  return out;
}

function nearSegs(u: number, v: number, segs: Seg[], d: number): boolean {
  for (const s of segs)
    for (let i = 1; i < s.length; i++) {
      const [ax, ay] = s[i - 1]!;
      const [bx, by] = s[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const q = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)));
      if (Math.hypot(u - ax - q * dx, v - ay - q * dy) < d) return true;
    }
  return false;
}

function hsh(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Grid columns for a box edge: coarser when small, so the shape stays legible. */
export function dotsN(size: number): number {
  return size >= 140 ? 22 : size >= 60 ? 17 : size >= 30 ? 14 : 12;
}

/**
 * How bright one dot is in its mood's shine: a gloss lit from the top left on
 * every critter, plus each mood's own light moving over it (a sweep while
 * working, a passing glint at rest, a ripple when it needs you, twinkles when
 * done, a flicker when failed, a slow tide asleep). Still: the gloss alone.
 */
export function shine(
  st: CritterMood,
  gx: number,
  gy: number,
  n: number,
  tm: number,
  still: boolean,
): number {
  const d = (gx + gy) / (2 * n);
  const gloss = 1.08 - 0.22 * d;
  if (still) return gloss;
  switch (st) {
    case "working":
      return 0.72 + 0.28 * Math.sin((gx + gy) * 0.7 - tm * 9);
    case "idle": {
      // One narrow band of light crossing every few seconds.
      const off = d - (((tm / 4.2) % 1) * 2.4 - 0.7);
      return gloss * (0.86 + 0.5 * Math.exp(-(off * off) / 0.006));
    }
    case "needs": {
      const r = Math.hypot(gx / n - 0.5, gy / n - 0.5);
      return gloss * (0.8 + 0.22 * Math.sin(r * 16 - tm * 6));
    }
    case "done":
      return gloss * (0.86 + 0.4 * Math.max(0, Math.sin(tm * 2.2 + hsh(gx, gy) * 40)) ** 8);
    case "failed":
      return gloss * (hsh(gx + Math.floor(tm * 5), gy) > 0.85 ? 0.55 : 1);
    case "asleep":
      return gloss * (0.82 + 0.18 * Math.sin(gy * 0.5 - tm * 1.2));
  }
}

/** Paint one frame in viewBox units (0 to 32), the context already scaled. */
export function drawDots(
  g: CanvasRenderingContext2D,
  c: PlayCritter,
  size: number,
  st: CritterMood,
  t: number,
  rgb: string,
  still: boolean,
  m: CritterMotion = PLAIN_MOTION,
): void {
  const b = BODIES[c.body];
  // Mid-hop on hover it smiles (^ ^), whatever it was doing.
  const kind = m.reactKind ?? 0;
  const happy =
    !still &&
    reacting(st, m) &&
    (kind === 0 ? m.react > 0.1 && m.react < REACT_S * 0.75 : kind === 1);
  const gap = c.eyes === "close" ? 2.6 : c.eyes === "wide" ? 4 : 3.2;
  const L = 15.6 - gap;
  const R = 15.6 + gap;
  const rx = c.eyes === "big" ? 2.1 : 1.75;
  const ry = c.eyes === "big" ? 3.2 : 2.7;
  const M = maskFor(c);
  const N = dotsN(size);
  const cell = 32 / N;
  // Small marks (Code's sidebar, chat lines) use touching dots, so the shape reads solid.
  const small = size < 24;
  const rad = cell * (small ? 0.5 : 0.38);
  const e = eyeAnim(st, t, still, m);
  const open = !happy && st !== "done" && st !== "failed" && st !== "asleep";
  const segs = eyeSegs(L, R, b.eye, happy ? "done" : st);
  const sdx = Math.round(e.dx / cell);
  const sdy = Math.round(e.dy / cell);
  const ecols = rx * 2 > cell * 1.5 ? 2 : 1;
  const erows = Math.max(2, Math.round((ry * 2) / cell));
  const eyeCell = (gx: number, gy: number): boolean => {
    for (const cx of [L, R]) {
      const c0 = Math.round(cx / cell - ecols / 2) + sdx;
      const r0 = Math.round(b.eye / cell - erows / 2) + sdy;
      if (gx >= c0 && gx < c0 + ecols && gy >= r0 && gy < r0 + erows)
        return e.open < 0.5 ? gy === r0 + Math.floor(erows / 2) : true;
    }
    return false;
  };
  const fill = `rgb(${st === "failed" ? FAILED_RGB : rgb})`;
  for (let gy = -1; gy < N + 1; gy++)
    for (let gx = 0; gx < N; gx++) {
      const u = (gx + 0.5) * cell;
      const v = (gy + 0.5) * cell;
      let lit = samp(M.m, u, v) > 0.5;
      if (lit && open && eyeCell(gx, gy)) lit = false;
      if (lit && !open && nearSegs(u, v, segs, cell * 0.62)) lit = false;
      if (lit && st === "failed" && hsh(gx, gy) > 0.8) lit = false;
      if (!lit) continue;
      let I = (small ? 0.88 : 0.72) + (small ? 0.12 : 0.28) * Math.min(1, samp(M.h, u, v) * 1.6);
      I = Math.min(1, I * shine(st, gx, gy, N, t * m.speed + m.phase, still));
      if (st === "asleep") I *= 0.5;
      g.fillStyle = fill;
      if (size >= 40) {
        g.globalAlpha = 0.18 * I;
        g.beginPath();
        g.arc(u, v, rad * 1.9, 0, 7);
        g.fill();
      }
      g.globalAlpha = I;
      g.beginPath();
      g.arc(u, v, rad, 0, 7);
      g.fill();
    }
  g.globalAlpha = 1;
}
