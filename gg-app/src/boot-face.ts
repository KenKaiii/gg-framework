// The app icon's face in beads, as in the CLI banner, and the two ways it moves
// on the launch splash: beads gathering in from dust, and wearing back to it.
// Frames run over t in 0..1 and use the ramp " .·•●", which ascii-heat reads.
import type { Frame } from "./vendor/ascii-rest/types";

export const FACE = [
  "##########",
  "##  ##  ##",
  "##  ##  ##",
  "##########",
  "##########",
  "##########",
] as const;

const DOTS = " .·•●";
// Blank cells around the face, so grains have room to drift and fall.
const PAD_X = 3;
const PAD_Y = 1;
const W = FACE[0].length * 2 - 1 + 2 * PAD_X;
const H = FACE.length + 2 * PAD_Y;

const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const ease = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

interface Bead {
  readonly k: number;
  readonly c: number;
  readonly r: number;
  /** 0 at the face's middle, 1 at its farthest bead. */
  readonly reach: number;
}

const BEADS: readonly Bead[] = (() => {
  const cells = FACE.flatMap((row, y) =>
    [...row].flatMap((ch, x) => (ch === "#" ? [{ x, y }] : [])),
  );
  const mx = (FACE[0].length - 1) / 2;
  const my = (FACE.length - 1) / 2;
  const far = Math.max(...cells.map(({ x, y }) => Math.hypot(x - mx, (y - my) * 1.4)));
  return cells.map(({ x, y }, k) => ({
    k,
    c: PAD_X + 2 * x,
    r: PAD_Y + y,
    reach: Math.hypot(x - mx, (y - my) * 1.4) / far,
  }));
})();

function canvas(): { level: Float32Array; splat: (x: number, y: number, v: number) => void } {
  const level = new Float32Array(W * H);
  const splat = (x: number, y: number, v: number): void => {
    const c = Math.round(x);
    const r = Math.round(y);
    if (c >= 0 && c < W && r >= 0 && r < H) level[r * W + c] = Math.max(level[r * W + c] ?? 0, v);
  };
  return { level, splat };
}

function text(level: Float32Array): string {
  const lines: string[] = [];
  for (let r = 0; r < H; r++) {
    let line = "";
    for (let c = 0; c < W; c++) {
      line += DOTS[Math.round(Math.min(1, level[r * W + c] ?? 0) * (DOTS.length - 1))] ?? " ";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

/** Beads condense from the middle out; about half gather in as a grain from a cell or two away. */
export const faceIn: Frame = (t) => {
  const { level, splat } = canvas();
  const FILL = 0.3;
  for (const b of BEADS) {
    const land = 0.05 + 0.5 * b.reach + 0.15 * hash(b.k, 1);
    if (t >= land) splat(b.c, b.r, 0.25 + 0.75 * ease((t - land) / FILL));
    else if (hash(b.k, 2) < 0.55) {
      const f = (land - t) / (0.18 + 0.1 * hash(b.k, 3));
      if (f < 1) {
        const q = f * f;
        const th = 6.283 * hash(b.k, 4);
        const d = 1 + 1.5 * hash(b.k, 5);
        splat(b.c + 2 * d * Math.cos(th) * q, b.r + d * Math.sin(th) * q, 0.2 + 0.3 * (1 - f));
      }
    }
  }
  return text(level);
};

/** Beads wear thin from the middle out; about half drop away as a grain that falls and fades. */
export const faceOut: Frame = (t) => {
  const { level, splat } = canvas();
  const ERODE = 0.25;
  for (const b of BEADS) {
    const go = 0.35 * b.reach + 0.1 * hash(b.k, 6);
    const e = (t - go) / ERODE;
    if (hash(b.k, 7) > 0.5) splat(b.c, b.r, 1 - ease(e));
    else if (e < 1) splat(b.c, b.r, 1 - 0.5 * Math.max(0, e));
    else {
      const age = t - go - ERODE;
      const life = 0.2 + 0.08 * hash(b.k, 8);
      if (age < life) {
        splat(
          b.c + (4 + 6 * hash(b.k, 9)) * age,
          b.r + (3 + 3 * hash(b.k, 10)) * age + 20 * age * age,
          0.7 * (1 - (0.8 * age) / life),
        );
      }
    }
  }
  return text(level);
};
