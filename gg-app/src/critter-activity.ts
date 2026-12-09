// A Play critter acting out what its agent is doing (Play's working line).
// Ported from the approved lab: .gg/design-lab/play-avatar-motion-2026-12-09.html
import type { PlayCritter } from "./agent";
import { eyesFor, FAILED_RGB, GRID, PART, partsFor, spriteFor } from "./dot-critter";

export type CritterActivity =
  | "idle"
  | "thinking"
  | "reading"
  | "searching"
  | "editing"
  | "running"
  | "delegating"
  | "needs"
  | "done"
  | "failed";

export const CRITTER_ACTIVITIES: readonly CritterActivity[] = [
  "idle",
  "thinking",
  "reading",
  "searching",
  "editing",
  "running",
  "delegating",
  "needs",
  "done",
  "failed",
];

export type EyeMode = "open" | "blink" | "happy" | "x";

/** A loose dot drawn around the body: thoughts, sparks, a burst, a tear. */
export interface Particle {
  x: number;
  y: number;
  r: number;
  /** Brightness: 1 is the tint, above 1 whitens it. */
  I: number;
  a: number;
  rgb?: string;
}

/** The little one a delegating critter buds off. */
export interface Mini {
  x: number;
  y: number;
  a: number;
  sy: number;
}

/** Moves one body dot: its position and brightness. */
export type DotFn = (gx: number, gy: number, x: number, y: number) => [number, number, number];

/** One moment of a critter's pose, in its 32-unit drawing space. */
export interface ActivityFrame {
  lift: number;
  shift: number;
  sx: number;
  sy: number;
  /** Turn about the body's upright axis, in radians. */
  turn: number;
  tilt: number;
  scale: number;
  ears: number;
  footL: number;
  footR: number;
  eyeDx: number;
  eyeDy: number;
  eyes: EyeMode;
  /** 0 the tint, 1 fully the failed grey. */
  grey: number;
  dot?: DotFn;
  behind?: Particle[];
  front?: Particle[];
  minis?: Mini[];
}

export const REST_FRAME: ActivityFrame = {
  lift: 0,
  shift: 0,
  sx: 1,
  sy: 1,
  turn: 0,
  tilt: 0,
  scale: 1,
  ears: 0,
  footL: 0,
  footR: 0,
  eyeDx: 0,
  eyeDy: 0,
  eyes: "open",
  grey: 0,
};

const TAU = Math.PI * 2;
const CELL = 32 / GRID;
const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const ease = (p: number): number => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const swing = (p: number): number => 0.5 - 0.5 * Math.cos(p * TAU);

function seg(p: number, pts: Array<[number, number]>, f = ease): number {
  if (p <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [p1, v1] = pts[i]!;
    if (p <= p1) {
      const [p0, v0] = pts[i - 1]!;
      return v0 + (v1 - v0) * f(p1 === p0 ? 1 : (p - p0) / (p1 - p0));
    }
  }
  return pts[pts.length - 1]![1];
}

function hsh(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const blinkAt = (p: number, at: number, w = 0.035): EyeMode =>
  Math.abs(p - at) < w ? "blink" : "open";

// One jump: crouch, up `h`, squash on landing, settle. p in [s, s+d].
function hop(
  p: number,
  s: number,
  d: number,
  h: number,
): { lift: number; sy: number; ears: number; air: number } {
  const q = (p - s) / d;
  if (q < 0 || q > 1) return { lift: 0, sy: 1, ears: 0, air: 0 };
  const lift = seg(q, [
    [0, 0],
    [0.22, 0],
    [0.5, -h],
    [0.72, 0],
    [0.82, -h * 0.18],
    [0.9, 0],
    [1, 0],
  ]);
  const sy = seg(q, [
    [0, 1],
    [0.22, 0.86],
    [0.32, 1.12],
    [0.5, 1],
    [0.72, 0.84],
    [0.84, 1.04],
    [1, 1],
  ]);
  const ears = seg(q, [
    [0, 0],
    [0.22, 0],
    [0.36, 1.6],
    [0.56, -1.4],
    [0.74, 1],
    [0.9, 0],
    [1, 0],
  ]);
  return { lift, sy, ears, air: q > 0.22 && q < 0.72 ? (q - 0.22) / 0.5 : q >= 0.72 ? 1 : 0 };
}

/** Each activity's loop, by seconds since it began. */
export const ACTIVITY_FRAMES: Record<CritterActivity, (t: number) => ActivityFrame> = {
  idle(t) {
    const T = 5;
    const p = (t % T) / T;
    const look = seg(p, [
      [0, 0],
      [0.45, 0],
      [0.55, 0.4],
      [0.75, 0.4],
      [0.85, 0],
    ]);
    return {
      ...REST_FRAME,
      sy: 1 + 0.025 * Math.sin(t * 2.2),
      sx: 1 - 0.015 * Math.sin(t * 2.2),
      turn: look,
      eyeDx: look > 0.25 ? 1 : 0,
      eyes: p < 0.04 || (p > 0.8 && p < 0.83) ? "blink" : "open",
    };
  },
  thinking(t) {
    const T = 4.4;
    const p = (t % T) / T;
    const look = Math.sin(p * TAU);
    const behind: Particle[] = [];
    const front: Particle[] = [];
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k < 4; k++) {
        const al = t * 2.6 + (i * TAU) / 3 - k * 0.17;
        const z = Math.sin(al);
        const pt = {
          x: 16 + 15 * Math.cos(al),
          y: 11 + 4 * z - 0.6 * swing(p * 2),
          r: (0.7 + (0.45 * (z + 1)) / 2) * (1 - k * 0.3),
          I: 0.9 + (0.6 * (z + 1)) / 2,
          a: 1 - k * 0.32,
        };
        (z < 0 ? behind : front).push(pt);
      }
    }
    return {
      ...REST_FRAME,
      turn: 0.6 * look,
      tilt: -0.05 * look,
      lift: -0.6 * swing(p * 2),
      eyeDy: -1,
      eyes: blinkAt(p, 0.5),
      behind,
      front,
    };
  },
  reading(t) {
    const T = 3;
    const p = (t % T) / T;
    const s = t % T;
    let eye: number;
    let line = 0;
    let nod: number;
    let turn: number;
    if (s < 2.2) {
      line = s < 1.1 ? 0 : 1;
      const q = (s % 1.1) / 1.1;
      // Saccades: hop across the line in three fixes, then snap back.
      eye = q < 0.3 ? -1 : q < 0.6 ? 0 : q < 0.9 ? 1 : -1;
      turn =
        0.16 *
        seg(
          q,
          [
            [0, -1],
            [0.85, 1],
            [1, -1],
          ],
          (x) => x,
        );
      nod = q > 0.9 ? 0.6 * Math.sin(((q - 0.9) / 0.1) * Math.PI) : 0;
    } else {
      // Page turn: a flick of the head and a blink.
      const q = (s - 2.2) / 0.8;
      turn = seg(q, [
        [0, -0.16],
        [0.3, 0.55],
        [0.7, 0.55],
        [1, -0.16],
      ]);
      eye = q > 0.2 && q < 0.75 ? 1 : 0;
      nod = -0.5 * Math.sin(q * Math.PI);
    }
    return {
      ...REST_FRAME,
      eyeDx: eye,
      eyeDy: line,
      turn,
      lift: nod,
      ears: nod * -0.8,
      sy: 0.97,
      eyes: blinkAt(p, 0.93, 0.03),
    };
  },
  searching(t) {
    const T = 3.2;
    const p = (t % T) / T;
    const turn = seg(p, [
      [0, 0],
      [0.08, -1.0],
      [0.34, -1.0],
      [0.44, 1.0],
      [0.7, 1.0],
      [0.78, 0],
      [1, 0],
    ]);
    const holding = (p > 0.1 && p < 0.34) || (p > 0.46 && p < 0.7);
    const sniff = holding ? 0.28 * Math.max(0, Math.sin(t * 26)) : 0;
    const j = hop(p, 0.78, 0.22, 3.2);
    return {
      ...REST_FRAME,
      turn,
      shift: turn * 1.1,
      tilt: turn * 0.05,
      lift: -sniff + j.lift,
      sy: j.sy,
      sx: 2 - j.sy,
      ears: j.ears + sniff * 1.5,
      eyeDx: turn > 0.4 ? 1 : turn < -0.4 ? -1 : 0,
      eyeDy: j.air > 0 ? -1 : 0,
    };
  },
  editing(t) {
    const T = 2.6;
    const s = t % T;
    const slot = 0.11;
    const typing = s < 1.9;
    const k = Math.floor(t / slot);
    const d = (t % slot) / slot;
    const hit = typing && hsh(k, 3) > 0.3;
    const press = hit ? Math.sin(Math.PI * d) : 0;
    const front: Particle[] = [];
    for (let j = 0; j < 6; j++) {
      const kk = k - j;
      const ss = (kk * slot) % T;
      if (ss > 1.9 || hsh(kk, 9) < 0.8) continue;
      const age = t - kk * slot;
      if (age > 0.55) continue;
      const dir = hsh(kk, 5) > 0.5 ? 1 : -1;
      front.push({
        x: 16 + dir * (6 + 14 * age),
        y: 13 - 16 * age + 26 * age * age,
        r: 0.5 * (1 - age / 0.7),
        I: 1.6,
        a: 1 - age / 0.55,
      });
    }
    const q = (s - 1.9) / 0.7;
    const pauseTurn = typing
      ? 0
      : seg(q, [
          [0, 0],
          [0.3, 0.35],
          [0.75, 0.35],
          [1, 0],
        ]);
    const nod = typing ? 0 : 0.7 * Math.sin(clamp(q / 0.5) * Math.PI);
    return {
      ...REST_FRAME,
      sy: typing ? 0.93 + 0.03 * press : 1,
      sx: typing ? 1.05 : 1,
      lift: typing ? 0 : nod,
      ears: -0.9 * press,
      footL: hit && k % 2 ? -0.9 * press : 0,
      footR: hit && !(k % 2) ? -0.9 * press : 0,
      eyeDy: typing ? 1 : 0,
      turn: pauseTurn + (typing ? 0.06 * Math.sin(t * 3) : 0),
      eyes: typing ? "open" : blinkAt(q, 0.55, 0.08),
      front,
      ...(typing
        ? {
            dot: (gx: number, gy: number, x: number, y: number): [number, number, number] => [
              x,
              y + (gy > 9 ? 0.35 * press * Math.sin(gx * 1.7 + k) : 0),
              1,
            ],
          }
        : {}),
    };
  },
  running(t) {
    const T = 2.4;
    const p = (t % T) / T;
    const crouch = seg(p, [
      [0, 1],
      [0.2, 0.84],
      [0.26, 1.14],
      [0.36, 1],
    ]);
    const air = clamp((p - 0.24) / 0.4);
    const lift = p > 0.24 && p < 0.64 ? -7 * Math.sin(air * Math.PI) : 0;
    const land = seg(p, [
      [0.62, 1],
      [0.68, 0.8],
      [0.76, 1.06],
      [0.84, 1],
    ]);
    const sy = p < 0.5 ? crouch : land;
    const spin = TAU * ease(air);
    const settle = p > 0.66 ? 0.28 * Math.sin((p - 0.66) * 38) * Math.exp(-(p - 0.66) * 14) : 0;
    const sweep = (p - 0.24) / 0.4;
    return {
      ...REST_FRAME,
      lift,
      sy,
      sx: 2 - sy,
      turn: spin + settle,
      ears: p > 0.24 && p < 0.7 ? 1.8 * Math.cos(air * Math.PI) : 0,
      eyes: blinkAt(p, 0.88),
      dot: (_gx, gy, x, y) => [
        x,
        y,
        1 + (sweep > 0 && sweep < 1 ? 0.45 * Math.max(0, 1 - Math.abs(gy / GRID - sweep) * 5) : 0),
      ],
    };
  },
  delegating(t) {
    const T = 3.4;
    const p = (t % T) / T;
    const wob = p < 0.28 ? 0.07 * Math.sin(p * 70) * (p / 0.28) : 0;
    const pinch = seg(p, [
      [0.22, 1],
      [0.3, 0.9],
      [0.36, 1.04],
      [0.42, 1],
    ]);
    const minis: Mini[] = [];
    if (p > 0.26 && p < 0.95) {
      const q = clamp((p - 0.34) / 0.5);
      const born = clamp((p - 0.26) / 0.08);
      const hopQ = (q * 2) % 1;
      minis.push({
        x: 29 + 12 * q,
        y: 30 - (q > 0 ? 5 * Math.sin(hopQ * Math.PI) : 0) - (1 - born) * 3,
        a: born * (1 - clamp((p - 0.82) / 0.13)),
        sy: q > 0 && hopQ < 0.12 ? 0.8 : 1,
      });
    }
    const turn = seg(p, [
      [0.28, 0],
      [0.4, 0.75],
      [0.84, 0.75],
      [0.96, 0],
    ]);
    return {
      ...REST_FRAME,
      sx: (1 + wob) * (2 - pinch),
      sy: pinch * (1 - wob),
      turn,
      shift: turn * 0.6,
      eyeDx: turn > 0.4 ? 1 : 0,
      eyes: p > 0.86 && p < 0.9 ? "blink" : "open",
      minis,
      ears: wob * 12,
    };
  },
  needs(t) {
    const T = 2.6;
    const p = (t % T) / T;
    const a = hop(p, 0, 0.3, 3.4);
    const b = hop(p, 0.26, 0.28, 2.2);
    const j = a.lift !== 0 || a.sy !== 1 ? a : b;
    const lean =
      1 +
      0.08 *
        seg(p, [
          [0, 0],
          [0.12, 1],
          [0.5, 1],
          [0.62, 0],
        ]);
    const flap = p < 0.55 ? 1.3 * Math.sin(t * 22) : 0;
    const ripple = (gx: number, gy: number): number =>
      1 + 0.28 * Math.max(0, Math.cos(Math.hypot(gx - 7.5, gy - 9) * 0.9 - t * 7));
    return {
      ...REST_FRAME,
      lift: j.lift,
      sy: j.sy,
      sx: 2 - j.sy,
      scale: lean,
      ears: j.ears + flap,
      eyeDy: -1,
      turn: p > 0.6 ? 0.18 * Math.sin((p - 0.6) * 14) : 0,
      eyes: blinkAt(p, 0.82),
      dot: (gx, gy, x, y) => [x, y, ripple(gx, gy)],
    };
  },
  done(t) {
    const T = 3.6;
    const p = (t % T) / T;
    const air = clamp((p - 0.1) / 0.3);
    const lift = p > 0.1 && p < 0.4 ? -6 * Math.sin(air * Math.PI) : 0;
    const sy = seg(p, [
      [0, 1],
      [0.08, 0.85],
      [0.13, 1.12],
      [0.25, 1],
      [0.38, 1],
      [0.43, 0.82],
      [0.5, 1.04],
      [0.56, 1],
    ]);
    const front: Particle[] = [];
    const age = (p - 0.4) * T;
    if (age > 0 && age < 1.1) {
      for (let i = 0; i < 12; i++) {
        const an = (i / 12) * TAU + 0.26;
        const sp = 11 + 4 * hsh(i, 1);
        const dist = sp * age * (1 - age / 2.2);
        front.push({
          x: 16 + Math.cos(an) * dist * 1.15,
          y: 18 + Math.sin(an) * dist + 7 * age * age,
          r: 0.75 * (1 - age / 1.1) + 0.15,
          I: i % 2 ? 1.75 : 1.2,
          a: 1 - age / 1.1,
        });
      }
    }
    const sway = p > 0.56 ? Math.sin((p - 0.56) * TAU * 1.3) : 0;
    return {
      ...REST_FRAME,
      lift: lift - (p > 0.56 ? 0.4 * swing((p - 0.56) * 2.6) : 0),
      sy,
      sx: 2 - sy,
      turn: TAU * ease(air),
      tilt: 0.06 * sway,
      ears: p > 0.1 && p < 0.45 ? 1.5 * Math.cos(air * Math.PI) : 0,
      eyes: p > 0.36 ? "happy" : "open",
      front,
    };
  },
  failed(t) {
    const T = 3.8;
    const p = (t % T) / T;
    const shiver = p < 0.22 ? 0.55 * Math.sin(t * 70) * (1 - p / 0.22) : 0;
    const back = clamp((p - 0.9) / 0.1);
    const slump = seg(p, [
      [0.2, 0],
      [0.42, 1],
      [0.9, 1],
      [1, 0],
    ]);
    const sigh = p > 0.45 && p < 0.9 ? 0.03 * Math.sin((p - 0.45) * 16) : 0;
    const age = (p - 0.45) * T;
    const front: Particle[] = [];
    if (age > 0 && age < 1.2)
      front.push({
        x: 12,
        y: 30.5 + 1.5 * age + 5 * age * age,
        r: 0.55,
        I: 0.8,
        a: 1 - age / 1.2,
        rgb: FAILED_RGB,
      });
    return {
      ...REST_FRAME,
      shift: shiver,
      sy: 1 - 0.17 * slump + sigh,
      sx: 1 + 0.12 * slump - sigh,
      tilt: -0.07 * slump,
      grey: clamp(p / 0.22) * (1 - back),
      eyes: p > 0.16 && p < 0.92 ? "x" : "open",
      ears: 2.2 * slump,
      eyeDy: 0,
      dot: (gx, gy, x, y) => [
        x,
        y + slump * (hsh(gx, 7) > 0.72 && gy > 6 ? 0.9 + 0.5 * hsh(gx, 8) : 0),
        1,
      ],
      front,
    };
  },
};

// A pose that reads at a glance with reduced motion: the moment each loop is clearest.
const STILL_AT: Record<CritterActivity, number> = {
  idle: 0.3,
  thinking: 0.5,
  reading: 0.4,
  searching: 0.6,
  editing: 0.05,
  running: 0,
  delegating: 1.8,
  needs: 2.2,
  done: 2.5,
  failed: 2.5,
};

/** One still pose per activity, for reduced motion. */
export function stillFrame(activity: CritterActivity): ActivityFrame {
  const f = ACTIVITY_FRAMES[activity](STILL_AT[activity]);
  // Still, a part-way particle or a dot ripple just looks like a glitch.
  return { ...f, behind: [], front: [], dot: undefined };
}

// --- transitions -------------------------------------------------------------------

/** How long one activity blends into the next, in seconds. */
export const BLEND_S = 0.5;
const wrap = (x: number): number => ((((x + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const fade = (ps: Particle[] | undefined, k: number): Particle[] =>
  (ps ?? []).map((q) => ({ ...q, a: q.a * k }));

/** Old pose into new (k 0..1), with an acknowledging beat mid-way: a dip, a blink, an ear flick. */
export function blend(a: ActivityFrame, b: ActivityFrame, k: number): ActivityFrame {
  const L = (x: number, y: number): number => x + (y - x) * k;
  const beat = Math.sin(Math.PI * k);
  // The turn goes the short way round.
  let d = wrap(b.turn) - wrap(a.turn);
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  const da = a.dot;
  const db = b.dot;
  return {
    lift: L(a.lift, b.lift) + 0.5 * beat,
    shift: L(a.shift, b.shift),
    sx: L(a.sx, b.sx) + 0.08 * beat,
    sy: L(a.sy, b.sy) - 0.1 * beat,
    turn: k >= 1 ? b.turn : k <= 0 ? a.turn : wrap(a.turn) + d * k,
    tilt: L(a.tilt, b.tilt),
    scale: L(a.scale, b.scale),
    ears: L(a.ears, b.ears) + 1.4 * Math.sin(TAU * k),
    footL: L(a.footL, b.footL),
    footR: L(a.footR, b.footR),
    eyeDx: Math.round(L(a.eyeDx, b.eyeDx)),
    eyeDy: Math.round(L(a.eyeDy, b.eyeDy)),
    eyes: k > 0.3 && k < 0.62 ? "blink" : k < 0.5 ? a.eyes : b.eyes,
    grey: L(a.grey, b.grey),
    ...(da || db
      ? {
          dot: (gx: number, gy: number, x: number, y: number): [number, number, number] => {
            const p = da ? da(gx, gy, x, y) : [x, y, 1];
            const q = db ? db(gx, gy, x, y) : [x, y, 1];
            return [L(p[0]!, q[0]!), L(p[1]!, q[1]!), L(p[2]!, q[2]!)];
          },
        }
      : {}),
    behind: [...fade(a.behind, 1 - k), ...fade(b.behind, k)],
    front: [...fade(a.front, 1 - k), ...fade(b.front, k)],
    minis: [
      ...(a.minis ?? []).map((m) => ({ ...m, a: m.a * (1 - k) })),
      ...(b.minis ?? []).map((m) => ({ ...m, a: m.a * k })),
    ],
  };
}

/** Plays one activity's loop, blending into the next when it changes, even mid-blend. */
export class ActivityPlayer {
  activity: CritterActivity;
  private pure: (t: number) => ActivityFrame;
  private fn: (t: number) => ActivityFrame;
  private until = 0;

  constructor(activity: CritterActivity, t = 0) {
    this.activity = activity;
    this.pure = this.fn = (x) => ACTIVITY_FRAMES[activity](x - t);
  }

  set(activity: CritterActivity, t: number): void {
    if (activity === this.activity) return;
    this.activity = activity;
    // Mid-blend, the blend itself is what fades out, so nothing jumps.
    const old = t >= this.until ? this.pure : this.fn;
    const next = (x: number): ActivityFrame => ACTIVITY_FRAMES[activity](x - t);
    this.pure = next;
    this.until = t + BLEND_S;
    const until = this.until;
    this.fn = (x) =>
      x >= until ? next(x) : blend(old(x), next(x), ease(clamp((x - t) / BLEND_S)));
  }

  frame(t: number): ActivityFrame {
    return this.fn(t);
  }
}

// --- drawing -----------------------------------------------------------------------

function mix(a: string, b: string, k: number): string {
  const A = a.split(",").map(Number);
  const B = b.split(",").map(Number);
  return A.map((v, i) => Math.round(v + ((B[i] ?? v) - v) * k)).join(",");
}

// Each sprite row's half-width: the radius of the cylinder the body turns on.
const rowRadii = new Map<string, Float32Array>();
function radii(c: Pick<PlayCritter, "body" | "ears">): Float32Array {
  const key = `${c.body}/${c.ears}`;
  const hit = rowRadii.get(key);
  if (hit) return hit;
  const S = spriteFor(c);
  const out = new Float32Array(GRID);
  for (let y = 0; y < GRID; y++) {
    let r = 0;
    for (let x = 0; x < GRID; x++)
      if (S[y * GRID + x]) r = Math.max(r, Math.abs((x + 0.5) * CELL - 16));
    out[y] = r + CELL / 2;
  }
  rowRadii.set(key, out);
  return out;
}

type Stroke = Array<[number, number]>;
function near(u: number, v: number, strokes: Stroke[], d: number): boolean {
  for (const s of strokes)
    for (let i = 1; i < s.length; i++) {
      const [ax, ay] = s[i - 1]!;
      const [bx, by] = s[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const q = clamp(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy));
      if (Math.hypot(u - ax - q * dx, v - ay - q * dy) < d) return true;
    }
  return false;
}

const MINI_ROWS = ["#...#", ".###.", "#####", "#.#.#", "#####", ".#.#."];

/**
 * Draws one frame in the 32-unit space (the caller scales and places it).
 * `rgb` and `miniRgb` are `r,g,b` triples; `size` is the drawn edge in CSS px.
 */
export function drawActivity(
  g: CanvasRenderingContext2D,
  c: PlayCritter,
  f: ActivityFrame,
  rgb: string,
  size: number,
  miniRgb: string,
): void {
  const S = spriteFor(c);
  const Pm = partsFor(c);
  const E = eyesFor(c);
  const R = radii(c);
  const [r0, g0, b0] = mix(rgb, FAILED_RGB, f.grey).split(",").map(Number) as [
    number,
    number,
    number,
  ];
  const tone = (I: number, base?: string): string => {
    const [r, gg, b] = base
      ? (base.split(",").map(Number) as [number, number, number])
      : [r0, g0, b0];
    const k = I <= 1 ? I : 1;
    const w = I > 1 ? Math.min(0.6, (I - 1) * 1.4) : 0;
    const ch = (v: number): number => Math.round(v * k + (255 - v * k) * w);
    return `rgb(${ch(r)},${ch(gg)},${ch(b)})`;
  };
  const small = size < 32;
  const bead = size >= 40;
  const rad = CELL * (small ? 0.5 : 0.42);
  const dot = (x: number, y: number, r: number, fill: string, a = 1): void => {
    if (a <= 0 || r <= 0) return;
    g.globalAlpha = a;
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  };
  const part = (ps?: Particle[]): void =>
    ps?.forEach((q) => dot(q.x, q.y, q.r, tone(q.I, q.rgb), clamp(q.a)));
  // World transform: lean-in scale about the middle, tilt about the feet.
  const place = (x: number, y: number): [number, number] => {
    x = 16 + (x - 16) * f.scale;
    y = 18 + (y - 18) * f.scale;
    const dx = x - 16;
    const dy = y - 30;
    const cs = Math.cos(f.tilt);
    const sn = Math.sin(f.tilt);
    return [16 + dx * cs - dy * sn + f.shift, 30 + dx * sn + dy * cs];
  };
  part(f.behind);
  if (bead) {
    const fly = Math.max(0.35, 1 + Math.min(0, f.lift) / 12);
    for (let gx = 0; gx < GRID; gx++) {
      const d = Math.abs((gx + 0.5) * CELL - 16) / (9 * fly * f.sx);
      if (d > 1) continue;
      dot(
        16 + ((gx + 0.5) * CELL - 16) * f.sx * fly + f.shift,
        31.4,
        rad * 0.75,
        tone(0.8),
        0.2 * fly * (1 - 0.6 * d * d),
      );
    }
  }
  const L = (E.left + E.w / 2) * CELL;
  const Rr = (E.left + E.w + E.gap + E.w / 2) * CELL;
  const ey = (E.row + E.h / 2) * CELL;
  const strokes: Stroke[] = [];
  for (const cx of [L, Rr]) {
    if (f.eyes === "happy")
      strokes.push([
        [cx - 1.8, ey + 0.8],
        [cx, ey - 1.1],
        [cx + 1.8, ey + 0.8],
      ]);
    else if (f.eyes === "x")
      strokes.push(
        [
          [cx - 1.4, ey - 1.4],
          [cx + 1.4, ey + 1.4],
        ],
        [
          [cx + 1.4, ey - 1.4],
          [cx - 1.4, ey + 1.4],
        ],
      );
    else if (f.eyes === "blink")
      strokes.push([
        [cx - 1.7, ey + 0.4],
        [cx + 1.7, ey + 0.4],
      ]);
  }
  const lit = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < GRID && y < GRID && S[y * GRID + x] === 1;
  const eyeCell = (gx: number, gy: number): 0 | 1 | 2 => {
    if (f.eyes !== "open") return 0;
    const top = E.row + f.eyeDy;
    if (gy < top || gy >= top + E.h) return 0;
    for (const base of [E.left, E.left + E.w + E.gap]) {
      let c0 = base + f.eyeDx;
      while (c0 > base && !lit(c0 + E.w, gy)) c0--;
      while (c0 < base && !lit(c0 - 1, gy)) c0++;
      if (gx >= c0 && gx < c0 + E.w) return gx === c0 && gy === top ? 2 : 1;
    }
    return 0;
  };
  const drawn: Array<[number, number, number, number]> = [];
  const turn = ((f.turn % TAU) + TAU) % TAU;
  for (let gy = 0; gy < GRID; gy++) {
    const r = R[gy]!;
    for (let ox = 0; ox < GRID; ox++) {
      const u = (ox + 0.5) * CELL;
      const sN = (u - 16) / r;
      if (Math.abs(sN) > 1) continue;
      // The body is a lit cylinder on a fixed LED grid: turning re-samples which dot of the drawing faces each LED.
      const a = Math.asin(sN) - turn;
      const front = Math.cos(a) > 0;
      const gx = Math.round((16 + r * Math.sin(a)) / CELL - 0.5);
      if (!lit(gx, gy)) continue;
      const v0 = (gy + 0.5) * CELL;
      const pt = Pm[gy * GRID + gx] ?? PART.body;
      const eye = front ? eyeCell(gx, gy) : 0;
      const cut = front && strokes.length > 0 && near((gx + 0.5) * CELL, v0, strokes, CELL * 0.62);
      let x = 16 + (u - 16) * f.sx;
      let y = v0;
      if (pt === PART.footL) y += f.footL + Math.min(0, f.lift);
      else if (pt === PART.footR) y += f.footR + Math.min(0, f.lift);
      else y = 30 + (y - 30) * f.sy + f.lift + (pt === PART.ears ? f.ears : 0);
      let I = 1;
      if (f.dot) [x, y, I] = f.dot(gx, gy, x, y);
      const [px, py] = place(x, y);
      if (eye === 2 && bead) drawn.push([px, py, -1, 1]);
      if (eye || cut) continue;
      const z = Math.sqrt(1 - sN * sN);
      const gloss = 0.1 * (1 - (ox + gy) / (GRID * 1.5));
      drawn.push([
        px,
        py,
        ((small ? 0.9 : 0.6) + (small ? 0.1 : 0.4) * Math.sqrt(z) + gloss) * I * (front ? 1 : 0.93),
        z,
      ]);
    }
  }
  drawn.sort((a, b) => a[3] - b[3]);
  for (const [x, y, I] of drawn) {
    if (I < 0) {
      dot(x, y, rad * 0.62, tone(1.7));
      continue;
    }
    dot(x, y, rad, tone(I));
    if (bead) dot(x - rad * 0.32, y - rad * 0.32, rad * 0.38, tone(Math.max(I, 0.9) * 1.32));
  }
  for (const m of f.minis ?? []) {
    MINI_ROWS.forEach((row, ry) => {
      for (let rx = 0; rx < 5; rx++)
        if (row[rx] === "#") {
          const [px, py] = place(m.x + (rx - 2) * CELL, m.y + (ry - 5) * CELL * m.sy);
          dot(px, py, rad, tone(ry < 3 ? 1.15 : 0.95, miniRgb), m.a);
        }
    });
  }
  part(f.front);
}
