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

/** Every critter is hand-drawn on one 16 × 16 dot grid, so each dot is placed, not sampled. */
export const GRID = 16;
const CELL = 32 / GRID;

interface Body {
  /** Rows of the body, top to bottom: `#` lit, `.` dark. Columns 1 to 14 only, rows 1 to 14. */
  rows: readonly string[];
  /** The top row of the eyes. */
  eye: number;
  /** Where the ears stand: the row of their tips and the left ear's outer column. */
  earRow: number;
  earCol: number;
}

const BODIES: Record<PlayCritter["body"], Body> = {
  // A round blob on two stubby feet.
  round: {
    rows: [
      "................",
      "................",
      "................",
      "................",
      ".....######.....",
      "...##########...",
      "..############..",
      "..############..",
      ".##############.",
      ".##############.",
      ".##############.",
      ".##############.",
      "..############..",
      "...##########...",
      "...###....###...",
      "................",
    ],
    eye: 8,
    earRow: 2,
    earCol: 3,
  },
  // A squat toad, splay-footed.
  wide: {
    rows: [
      "................",
      "................",
      "................",
      "................",
      "................",
      "......####......",
      "....########....",
      "..############..",
      ".##############.",
      ".##############.",
      ".##############.",
      ".##############.",
      ".##############.",
      "..############..",
      ".####......####.",
      "................",
    ],
    eye: 9,
    earRow: 3,
    earCol: 2,
  },
  // A tall bean with little arms.
  tall: {
    rows: [
      "................",
      "................",
      "................",
      "................",
      ".....######.....",
      "....########....",
      "...##########...",
      "...##########...",
      "...##########...",
      "..############..",
      "..############..",
      "...##########...",
      "...##########...",
      "....########....",
      "....##....##....",
      "................",
    ],
    eye: 7,
    earRow: 2,
    earCol: 4,
  },
  // A ghost with a scalloped hem.
  diamond: {
    rows: [
      "................",
      "................",
      "................",
      "................",
      "......####......",
      "....########....",
      "...##########...",
      "..############..",
      "..############..",
      "..############..",
      "..############..",
      "..############..",
      "..############..",
      "..############..",
      "..##.##..##.##..",
      "................",
    ],
    eye: 8,
    earRow: 2,
    earCol: 3,
  },
  // A little squid: a domed head on four legs.
  gem: {
    rows: [
      "................",
      "................",
      "................",
      "................",
      "......####......",
      "....########....",
      "...##########...",
      "..############..",
      "..############..",
      "..############..",
      "..############..",
      "...##########...",
      "...#.##..##.#...",
      "..##.#....#.##..",
      "..#..##..##..#..",
      "................",
    ],
    eye: 8,
    earRow: 2,
    earCol: 3,
  },
};

/** The left ear, its tip on the top row; the right ear mirrors it. `dx` shifts it in from the ear column. */
const EARS: Record<
  Exclude<PlayCritter["ears"], "none">,
  { rows: readonly string[]; dx: number }
> = {
  cat: { rows: ["#..", "##.", "###"], dx: 0 },
  round: { rows: [".##.", "####", "####"], dx: -1 },
  horn: { rows: ["#.", "##", ".#"], dx: 2 },
  // Only the left one draws: a leaning stalk with a bead on top.
  antenna: { rows: [".....##", ".....##", "....#..", "....#.."], dx: 0 },
};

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

const sprites = new Map<string, Uint8Array>();
const shades = new Map<string, Float32Array>();

/** The critter's lit dots, row by row (GRID × GRID). */
export function spriteFor(c: Pick<PlayCritter, "body" | "ears">): Uint8Array {
  const key = `${c.body}/${c.ears}`;
  const cached = sprites.get(key);
  if (cached) return cached;
  const b = BODIES[c.body];
  const m = new Uint8Array(GRID * GRID);
  const lit = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < GRID && y < GRID) m[y * GRID + x] = 1;
  };
  b.rows.forEach((row, y) => {
    for (let x = 0; x < GRID; x++) if (row[x] === "#") lit(x, y);
  });
  if (c.ears !== "none") {
    const ear = EARS[c.ears];
    const one = c.ears === "antenna";
    ear.rows.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        if (row[dx] !== "#") continue;
        const x = b.earCol + ear.dx + dx;
        lit(x, b.earRow + dy);
        if (!one) lit(GRID - 1 - x, b.earRow + dy);
      }
    });
  }
  sprites.set(key, m);
  return m;
}

const parts = new Map<string, Uint8Array>();
/** Which rig part each dot belongs to (PART), so feet, body and ears can move on their own. */
export const PART = { body: 0, ears: 1, footL: 2, footR: 3 } as const;

export function partsFor(c: Pick<PlayCritter, "body" | "ears">): Uint8Array {
  const key = `${c.body}/${c.ears}`;
  const cached = parts.get(key);
  if (cached) return cached;
  const full = spriteFor(c);
  const bare = spriteFor({ body: c.body, ears: "none" });
  let foot = GRID - 1;
  while (foot > 0 && !rowSpan(bare, foot)) foot--;
  const out = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (!full[i]) continue;
      out[i] = !bare[i]
        ? PART.ears
        : y === foot
          ? x < GRID / 2
            ? PART.footL
            : PART.footR
          : PART.body;
    }
  parts.set(key, out);
  return out;
}

/** A soft copy of the sprite: dots near its edge draw a little dimmer, so it looks rounded. */
function shadeFor(c: PlayCritter): Float32Array {
  const key = `${c.body}/${c.ears}`;
  const cached = shades.get(key);
  if (cached) return cached;
  const h = blur(Float32Array.from(spriteFor(c)), GRID, 1);
  shades.set(key, h);
  return h;
}

/** The lit span of a sprite row, or null when the row is dark. */
function rowSpan(m: Uint8Array, y: number): [number, number] | null {
  let a = -1;
  let b = -1;
  for (let x = 0; x < GRID; x++)
    if (m[y * GRID + x]) {
      if (a < 0) a = x;
      b = x;
    }
  return a < 0 ? null : [a, b];
}

/** Where the eyes sit: the left eye's first column, its width and height, and the gap to the right eye. */
export function eyesFor(c: PlayCritter): {
  left: number;
  w: number;
  h: number;
  gap: number;
  row: number;
} {
  const b = BODIES[c.body];
  const m = spriteFor(c);
  const w = 2;
  const h = c.eyes === "big" ? 3 : 2;
  let gap = c.eyes === "close" ? 2 : c.eyes === "wide" ? 6 : 4;
  // Keep a dot of body outside each eye, so it never opens onto the edge.
  let inner = GRID;
  for (let y = b.eye; y < b.eye + h; y++) {
    const s = rowSpan(m, y);
    if (s) inner = Math.min(inner, GRID / 2 - s[0] - 1);
  }
  while (gap > 2 && gap / 2 + w > inner) gap -= 2;
  return { left: GRID / 2 - gap / 2 - w, w, h, gap, row: b.eye };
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

/**
 * Where a critter's parts are this frame, in viewBox units: the body's lift
 * and sideways lean, its squash and stretch from the feet (sx, sy), how far
 * the ears trail it, and each foot's own height. Moods move like animals, not
 * stamps: it crouches before it jumps, stretches on the way up, squashes as it
 * lands, and the ears catch up a beat late.
 */
export interface Pose {
  readonly lift: number;
  readonly shift: number;
  readonly sx: number;
  readonly sy: number;
  readonly ears: number;
  readonly footL: number;
  readonly footR: number;
}
export const REST_POSE: Pose = { lift: 0, shift: 0, sx: 1, sy: 1, ears: 0, footL: 0, footR: 0 };
/** 0 at rest, 1 at the top of one swing (p 0 to 1). */
const swing = (p: number): number => 0.5 - 0.5 * Math.cos(p * 2 * Math.PI);

/** Which loop of a `period`-second cycle it is on, and how far through it. */
function cycle(t: number, period: number): { n: number; p: number } {
  const n = Math.floor(t / period);
  return { n, p: t / period - n };
}

/**
 * A dice roll of its own for loop `n` (0 to 1): each critter, and each loop,
 * times its hops and pauses differently, so a room of them never moves in step.
 */
function roll(m: CritterMotion, n: number, salt: number): number {
  return hsh(Math.floor(m.phase * 7919) + salt * 104729, n);
}

/**
 * One jump inside a loop: crouch from `s`, up to `h` units high, land with a
 * squash, a small bounce, settled by `s + 0.34 * d`. Rest outside it.
 */
function jump(p: number, s: number, h: number, d = 1): Pose {
  const k = (x: number): number => s + x * d;
  if (p < s || p > k(0.36)) return REST_POSE;
  const lift = seg(p, [
    [s, 0],
    [k(0.08), 0],
    [k(0.16), -h],
    [k(0.24), 0],
    [k(0.28), -h * 0.27],
    [k(0.32), 0],
    [k(0.36), 0],
  ]);
  const sy = seg(p, [
    [s, 1],
    [k(0.08), 0.9],
    [k(0.12), 1.08],
    [k(0.18), 1],
    [k(0.24), 0.88],
    [k(0.3), 1],
    [k(0.36), 1],
  ]);
  const ears = seg(p, [
    [s, 0],
    [k(0.08), 0],
    [k(0.14), 1.4],
    [k(0.2), -1.2],
    [k(0.26), 0.8],
    [k(0.34), 0],
    [k(0.36), 0],
  ]);
  return { lift, shift: 0, sx: 2 - sy, sy, ears, footL: lift, footR: lift };
}

/** The first pose of the two that isn't at rest. */
const either = (a: Pose, b: Pose): Pose => (a === REST_POSE ? b : a);

export function pose(
  st: CritterMood,
  t0: number,
  still: boolean,
  m: CritterMotion = PLAIN_MOTION,
): Pose {
  if (still || st === "failed") return REST_POSE;
  if (reacting(st, m)) {
    const lift = bodyLift(st, t0, still, m);
    return { ...REST_POSE, lift, footL: lift, footR: lift };
  }
  const t = t0 * m.speed + m.phase;
  switch (st) {
    case "working": {
      const { n, p } = cycle(t, 0.9);
      // Now and then it stops for a beat, looking about, then carries on.
      if (roll(m, n, 1) < 0.2) return REST_POSE;
      const r = swing(p * 2);
      // Its own gait: a bounce on both feet, a waddle side to side, or a march.
      if (m.variant % 3 === 1) {
        const lift = -1.5 * r;
        const sy = 1 + 0.05 * r - 0.07 * swing(p * 2 + 0.5) * (1 - r);
        return {
          lift,
          shift: 0,
          sx: 2 - sy,
          sy,
          ears: 0.8 * swing(p * 2 - 0.15),
          footL: lift,
          footR: lift,
        };
      }
      const sy = 1 + 0.03 * r;
      return {
        lift: -1.2 * r,
        shift: m.variant % 3 === 2 ? 0.9 * Math.sin(p * 2 * Math.PI) : 0,
        sx: 2 - sy,
        sy,
        ears: 0.7 * swing(p * 2 - 0.18),
        footL: p < 0.5 ? -2 * Math.sin(p * 2 * Math.PI) : 0,
        footR: p >= 0.5 ? -2 * Math.sin((p - 0.5) * 2 * Math.PI) : 0,
      };
    }
    case "needs": {
      // Waits, then hops up at you: when, how high and how many times changes every loop.
      const { n, p } = cycle(t, 2.4);
      const a = roll(m, n, 2);
      if (a < 0.2) {
        // This time it only perks its ears.
        const s = 0.4 + 0.3 * roll(m, n, 3);
        return {
          ...REST_POSE,
          ears: seg(p, [
            [0, 0],
            [s, 0],
            [s + 0.05, -1.4],
            [s + 0.12, 0.6],
            [s + 0.2, 0],
            [1, 0],
          ]),
        };
      }
      const h = 6 * (0.7 + 0.45 * roll(m, n, 4));
      if (a > 0.72) {
        const s = 0.18 + 0.12 * roll(m, n, 3);
        return either(jump(p, s, h * 0.8), jump(p, s + 0.36, h));
      }
      return jump(p, 0.3 + 0.32 * roll(m, n, 3), h);
    }
    case "done": {
      // A big slow leap, sometimes a little one after: heights and timing its own each loop.
      const { n, p } = cycle(t, 2.6);
      const h = 8 * (0.8 + 0.35 * roll(m, n, 5));
      const s = 0.04 + 0.12 * roll(m, n, 6);
      const big = jump(p, s, h, 1.25);
      return roll(m, n, 7) < 0.6 ? either(big, jump(p, s + 0.48, h * 0.4, 0.8)) : big;
    }
    case "asleep": {
      const b = swing(t / 4.6);
      return { ...REST_POSE, sx: 1 + 0.03 * b, sy: 1 - 0.05 * b };
    }
    default: {
      // Idle: a slow breath into its feet, plus its own habit's hop.
      const b = swing(t / 3.4);
      const lift = bodyLift(st, t0, still, m);
      return { ...REST_POSE, lift, sx: 1 + 0.025 * b, sy: 1 - 0.035 * b, footL: lift, footR: lift };
    }
  }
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

/** Grid columns for a box edge: one grid at every size, so the art is the same drawing. */
export function dotsN(_size: number): number {
  return GRID;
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
      return 0.86 + 0.26 * Math.sin((gx + gy) * 0.7 - tm * 9);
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
  /** False: the body holds still (the shine still moves). */
  moving = true,
): void {
  // Mid-hop on hover it smiles (^ ^), whatever it was doing.
  const kind = m.reactKind ?? 0;
  const happy =
    !still &&
    reacting(st, m) &&
    (kind === 0 ? m.react > 0.1 && m.react < REACT_S * 0.75 : kind === 1);
  const S = spriteFor(c);
  const H = shadeFor(c);
  const Pm = partsFor(c);
  const P = moving ? pose(st, t, still, m) : REST_POSE;
  const eyes = eyesFor(c);
  const L = (eyes.left + eyes.w / 2) * CELL;
  const R = (eyes.left + eyes.w + eyes.gap + eyes.w / 2) * CELL;
  const eyeY = (eyes.row + eyes.h / 2) * CELL;
  // Small marks (Code's sidebar, chat lines) use touching dots, so the shape reads solid.
  const small = size < 32;
  // Big ones get a bead's highlight per dot, so they read as lit glass rather than flat discs.
  const bead = size >= 40;
  const rad = CELL * (small ? 0.5 : 0.42);
  const e = eyeAnim(st, t, still, m);
  const open = !happy && st !== "done" && st !== "failed" && st !== "asleep";
  const segs = eyeSegs(L, R, eyeY, happy ? "done" : st);
  const sdx = Math.round(e.dx / CELL);
  const sdy = Math.round(e.dy / CELL);
  const lit = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < GRID && y < GRID && S[y * GRID + x] === 1;
  /** 0: not an eye; 1: the eye's dark; 2: its catchlight, top left. */
  const eyeCell = (gx: number, gy: number): 0 | 1 | 2 => {
    const r0 = eyes.row + sdy;
    if (gy < r0 || gy >= r0 + eyes.h) return 0;
    for (const base of [eyes.left, eyes.left + eyes.w + eyes.gap]) {
      // Glancing aside never cuts the eye into the outline.
      let c0 = base + sdx;
      while (c0 > base && !lit(c0 + eyes.w, gy)) c0--;
      while (c0 < base && !lit(c0 - 1, gy)) c0++;
      if (gx >= c0 && gx < c0 + eyes.w) {
        if (e.open < 0.5) return gy === r0 + Math.floor(eyes.h / 2) ? 1 : 0;
        return gx === c0 && gy === r0 ? 2 : 1;
      }
    }
    return 0;
  };
  const [r0, g0, b0] = (st === "failed" ? FAILED_RGB : rgb).split(",").map(Number) as [
    number,
    number,
    number,
  ];
  // Brightness as colour, not transparency: below 1 it deepens, above it lifts toward white.
  const tone = (I: number): string => {
    const k = I <= 1 ? I : 1;
    const w = I > 1 ? Math.min(0.55, (I - 1) * 1.4) : 0;
    const ch = (v: number): number => Math.round(v * k + (255 - v * k) * w);
    return `rgb(${ch(r0)},${ch(g0)},${ch(b0)})`;
  };
  // Squash and stretch scale from the feet (y 30); the dots stay round, only their places move.
  const place = (u: number, v: number, part: number): [number, number] => {
    const x = 16 + (u - 16) * P.sx;
    if (part === PART.footL) return [x, v + P.footL];
    if (part === PART.footR) return [x, v + P.footR];
    return [x + P.shift, 30 + (v - 30) * P.sy + P.lift + (part === PART.ears ? P.ears : 0)];
  };
  if (bead) {
    // A row of faint dots under its feet: the shadow shrinks and fades as it leaves the ground.
    const f = Math.max(0.35, 1 + Math.min(0, Math.min(P.footL, P.footR)) / 12);
    const half = 9 * f;
    for (let gx = 0; gx < GRID; gx++) {
      const d = Math.abs((gx + 0.5) * CELL - 16) / half;
      if (d > 1) continue;
      g.globalAlpha = 0.2 * f * (1 - 0.6 * d * d);
      g.fillStyle = tone(0.8);
      g.beginPath();
      g.arc(16 + ((gx + 0.5) * CELL - 16) * P.sx, 31.4, rad * 0.75, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  }
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      if (!lit(gx, gy)) continue;
      const u0 = (gx + 0.5) * CELL;
      const v0 = (gy + 0.5) * CELL;
      const [u, v] = place(u0, v0, Pm[gy * GRID + gx] ?? PART.body);
      const eye = open ? eyeCell(gx, gy) : 0;
      if (eye === 2 && bead) {
        // A catchlight makes the eye look back at you, not a hole cut through.
        g.fillStyle = tone(1.7);
        g.beginPath();
        g.arc(u, v, rad * 0.62, 0, 7);
        g.fill();
      }
      if (eye) continue;
      if (!open && nearSegs(u0, v0, segs, CELL * 0.62)) continue;
      if (st === "failed" && hsh(gx, gy) > 0.8) continue;
      // Rounded: the rim falls off into shade, the top left catches the light.
      const rim = Math.min(1, (H[gy * GRID + gx] ?? 0) * 1.25);
      let I = (small ? 0.9 : 0.66) + (small ? 0.1 : 0.34) * rim;
      I *= shine(st, gx, gy, GRID, t * m.speed + m.phase, still);
      if (st === "asleep") I *= 0.55;
      g.fillStyle = tone(I);
      g.beginPath();
      g.arc(u, v, rad, 0, 7);
      g.fill();
      if (bead) {
        g.fillStyle = tone(Math.max(I, 0.9) * 1.32);
        g.beginPath();
        g.arc(u - rad * 0.32, v - rad * 0.32, rad * 0.38, 0, 7);
        g.fill();
      }
    }
}
