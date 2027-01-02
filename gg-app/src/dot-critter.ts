// Shared critter identities, motion and poses in a 32-unit box.
import { drawSoftie } from "./softie";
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

const sprites = new Map<string, Uint8Array>();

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
            [0.73, 1],
            [0.83, 0.08],
            [0.94, 1],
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
            [0.69, 1],
            [0.8, 0.08],
            [0.91, 1],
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

function hsh(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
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

// Two low-pass stages keep both position and velocity continuous across a reversal.
export class CritterHover {
  private target = { x: 0, y: 0, weight: 0 };
  private lead = { ...this.target };
  x = 0;
  y = 0;
  weight = 0;

  aim(x: number, y: number): void {
    this.target = { x, y, weight: 1 };
  }

  release(): void {
    this.target = { x: 0, y: 0, weight: 0 };
  }

  advance(dt: number): boolean {
    // The first frame after a quiet interval can be a whole Studio tick late.
    const k = 1 - Math.exp(-Math.min(0.024, Math.max(0, dt)) / 0.048);
    let moving = false;
    for (const key of ["x", "y", "weight"] as const) {
      const end = this.target[key];
      this.lead[key] += (end - this.lead[key]) * k;
      this[key] += (this.lead[key] - this[key]) * k;
      if (Math.abs(end - this[key]) + Math.abs(end - this.lead[key]) < 0.003) {
        this[key] = this.lead[key] = end;
      } else moving = true;
    }
    return moving;
  }
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

function blendPose(a: Pose, b: Pose, k: number): Pose {
  return {
    lift: mix(a.lift, b.lift, k),
    shift: mix(a.shift, b.shift, k),
    sx: mix(a.sx, b.sx, k),
    sy: mix(a.sy, b.sy, k),
    ears: mix(a.ears, b.ears, k),
    footL: mix(a.footL, b.footL, k),
    footR: mix(a.footR, b.footR, k),
  };
}

export function drawCritter(
  g: CanvasRenderingContext2D,
  c: PlayCritter,
  size: number,
  st: CritterMood,
  t: number,
  rgb: string,
  still: boolean,
  m: CritterMotion = PLAIN_MOTION,
  moving = true,
  hover?: CritterHover,
): void {
  const active = !still && reacting(st, m);
  const base = active ? { ...m, react: -1 } : m;
  let p = moving ? pose(st, t, still, base) : REST_POSE;
  const e = eyeAnim(st, t, still, base);
  const time = still ? 0 : t * m.speed + m.phase;
  let smile = 0;
  let strength = 0;
  if (active) {
    // Blend against the live habit, not a frozen frame or a neutral pose.
    strength = (hover?.weight ?? 1) * ease(Math.min(1, m.react / 0.14, (REACT_S - m.react) / 0.22));
    if (moving) p = blendPose(p, pose(st, t, still, m), strength);
    const reaction = eyeAnim(st, t, still, m);
    e.dx = mix(e.dx, reaction.dx, strength);
    e.dy = mix(e.dy, reaction.dy, strength);
    e.open = mix(e.open, reaction.open, strength);
    if (m.reactKind === 1) smile = strength;
    else if (!m.reactKind)
      smile = strength * ease(Math.min(1, m.react / 0.2, Math.max(0, (0.86 - m.react) / 0.2)));
  }
  const expression =
    st === "done" ? "happy" : st === "asleep" ? "sleep" : st === "failed" ? "x" : "open";
  const gaze = st === "idle" && !still ? hover : undefined;
  const dx = e.dx * (1 - (gaze?.weight ?? 0)) + (gaze?.x ?? 0),
    dy = e.dy * (1 - (gaze?.weight ?? 0)) + (gaze?.y ?? 0);
  const lean =
    st === "asleep"
      ? 0.14
      : st === "failed"
        ? 0.18
        : !still && moving
          ? 0.034 * Math.cos(time) + dx * 0.024
          : 0;
  const ink = st === "failed" ? FAILED_RGB : rgb;
  g.save();
  if (st === "asleep") g.globalAlpha *= 0.73;
  g.translate(bodyShift(st, still, m) * strength, 0);
  if (size >= 38) {
    const alpha = g.globalAlpha;
    g.fillStyle = `rgb(${ink})`;
    for (let i = -6; i <= 6; i++) {
      g.globalAlpha = alpha * 0.29 * (1 - Math.abs(i) / 7) * Math.max(0.2, 1 + p.lift / 10);
      g.beginPath();
      g.arc(16 + i * 1.4, 31.3, 0.32, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = alpha;
  }
  drawSoftie(g, c, size, ink, p, {
    expression,
    dx,
    dy,
    open: e.open * (1 - smile),
    smile,
    lean,
    glint: shine(st, 4, 4, GRID, time, still),
  });
  if (st === "asleep" && size >= 26) {
    g.lineCap = "round";
    g.lineWidth = 1;
    g.strokeStyle = `rgb(${ink})`;
    for (let i = 0; i < 2; i++) {
      const q = (time * 0.32 + i * 0.5 + 0.23) % 1,
        x = 23 + q * 6,
        y = 12 - q * 9,
        d = 1 + q;
      g.save();
      g.globalAlpha = Math.sin(q * Math.PI);
      g.beginPath();
      g.moveTo(x - d, y - d);
      g.lineTo(x + d, y - d);
      g.lineTo(x - d, y + d);
      g.lineTo(x + d, y + d);
      g.stroke();
      g.restore();
    }
  }
  g.restore();
}
