import type { PlayCritter, PlayTint } from "./agent";
import type { Pose } from "./dot-critter";

const { sin, cos, abs, sqrt, exp, min, max } = Math;
const TAU = 2 * Math.PI;
const clip = (n: number) => max(0, min(1, n));
const bell = (x: number) => exp(-x * x);
const N = 112;
type Lobe = [
  x: number,
  y: number,
  rx: number,
  ry: number,
  curve: number,
  angle: number,
  taper: number,
  blend: number,
];

// Half-width, half-height, curve exponent, taper. Shape and ears are independent saved choices.
const shapes: Record<PlayCritter["body"], [number, number, number, number]> = {
  wide: [77, 54, 2.6, 0.09],
  round: [70, 60, 2.22, 0.07],
  tall: [56, 65, 2.19, 0.12],
  diamond: [66, 62, 2.34, 0.18],
  gem: [65, 56, 2.05, 0.04],
};
const feet = { wide: [46, 43, 21], round: [34, 48, 20], tall: [24, 54, 16] };

// Shadow and reflected light relative to the Play tint, including custom inks and beam heat.
const lighting: Record<PlayTint, number[]> = {
  sky: [-67, -120, -45, -22, 74, 0],
  rose: [-63, -98, -65, 0, 47, -66],
  lilac: [-85, -112, -63, 82, -18, -1],
  butter: [-22, -118, -59, 0, 38, 7],
  mint: [-46, -117, -52, 113, 31, -79],
  grey: [-115, -109, -83, 12, 14, 13],
  steel: [-85, -100, -62, 41, 50, 35],
  peri: [-75, -95, -50, 63, 29, 0],
  sage: [-65, -104, -42, 87, 41, 4],
  sand: [-38, -101, -55, 0, 66, 25],
  olive: [-89, -96, -54, 58, 30, 34],
};

// Cache geometry separately: the beam changes colour every tick, but never changes the normals.
const materials = new Map<string, Uint8ClampedArray>();
const shells = new Map<string, HTMLCanvasElement>();

function material({ body, ears }: PlayCritter): Uint8ClampedArray {
  const key = body + ears;
  const cached = materials.get(key);
  if (cached) return cached;
  const parts: Lobe[] = [];
  const lobe = (...part: Lobe): void => {
    parts.push(part);
  };
  const [width, radius, curve, taper] = shapes[body];
  lobe(0, body === "gem" ? -5 : 0, width, radius, curve, 0, taper, 10);
  for (const side of [-1, 1]) {
    if (ears === "cat") lobe(width * 0.61 * side, 12 - radius, 20, 39, 2.25, side * 0.35, 0.5, 33);
    if (ears === "round") lobe(width * 0.67 * side, 13 - radius, 22, 23, 2.1, 0, 0, 22);
    if (ears === "horn")
      lobe(width * 0.43 * side, -radius - 2, 9.1, 24, 2.2, side * 0.38, 0.16, 16);
    if (body === "tall") lobe(53 * side, 14, 12, 19, 2.1, -side * 0.38, 0, 11);
    if (body === "diamond" || body === "gem") {
      lobe(48 * side, body === "diamond" ? 42 : 40, 17, 25, 2.24, -side * 0.28, -0.08, 13);
      lobe(16 * side, body === "diamond" ? 46 : 44, 15, 25, 2.3, side * 0.05, -0.05, 14);
    } else {
      const [x, y, r] = feet[body];
      lobe(x * side, y, r, 17, 2.34, -side * 0.29, 0.08, 16);
    }
  }
  const weights = softieMaterial(N, parts);
  materials.set(key, weights);
  return weights;
}

// Yaa uses the same light and surface at print resolution, outside the live canvas cache.
export function softieMaterial(N: number, parts: Lobe[]): Uint8ClampedArray {
  const S = 206 / N;
  const field = new Float32Array(N * N).fill(-10000);
  for (const [x, y, rx, ry, n, angle, taper, blend] of parts) {
    const c = cos(angle),
      s = sin(angle),
      depth = min(rx, ry) * 0.65 + max(rx, ry) * 0.35;
    const ax = rx * (1 + abs(taper)) + abs(s) * ry + 10,
      ay = ry + abs(s) * rx + 10;
    for (let j = max(0, Math.floor(N / 2 + (y - ay) / S)); j < min(N, N / 2 + (y + ay) / S); j++) {
      const dy = (j - N / 2) * S - y;
      for (
        let i = max(0, Math.floor(N / 2 + (x - ax) / S));
        i < min(N, N / 2 + (x + ax) / S);
        i++
      ) {
        const dx = (i - N / 2) * S - x,
          v = (dy * c + dx * s) / ry,
          u = (dx * c - dy * s) / (rx * max(0.2, 1 + v * taper)),
          index = j * N + i;
        const f = depth * (1 - abs(u) ** n - abs(v) ** n),
          d = field[index];
        field[index] = max(f, d) + (0.25 * max(0, blend - abs(d - f)) ** 2) / blend;
      }
    }
  }
  // Soften the joins while keeping the feet and ears distinct.
  const sum = new Float64Array(N * N);
  for (let j = 1; j < N; j++)
    for (let i = 1; i < N; i++) {
      const k = j * N + i;
      sum[k] = max(-26, field[k]) + sum[k - N] + sum[k - 1] - sum[k - N - 1];
    }
  const r = Math.max(1, Math.round(3.68 / S));
  for (let j = r + 1; j < N - r; j++)
    for (let i = r + 1; i < N - r; i++) {
      const k = j * N + i;
      if (field[k] < -14) continue;
      const n = k - r * N - r,
        m = k + r * N + r;
      field[k] = (sum[m] - sum[n + 2 * r] - sum[m - 2 * r] + sum[n]) / (4 * r * r);
    }
  const height = field.map((d) => sqrt(max(0, d)) * 7.25);
  const weights = new Uint8ClampedArray(N * N * 4);
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++) {
      const index = j * N + i,
        f = field[index];
      if (f < -S) continue;
      const x = (i - N / 2) * S,
        y = (j - N / 2) * S;
      let dx = (height[index - 1] - height[index + 1]) / (2 * S),
        dy = (height[index - N] - height[index + N]) / (2 * S);
      const z = 1 / sqrt(dx * dx + dy * dy + 1);
      dx *= z;
      dy *= z;
      const light = clip(0.52 * z - 0.49 * dx - 0.72 * dy),
        side = clip(0.94 * dx + 0.34 * dy),
        low = clip(0.76 * dy - 0.42 * dx);
      const rim = (1 - z) ** 2,
        edge = exp(-max(f, 0) * 0.21),
        tint = clip(0.2 + 0.61 * light - 0.002 * y + 0.26 * side + 0.24 * low);
      const gloss = bell((dx + 0.4) / 0.25) * bell((dy + 0.63) / 0.126) * z;
      const strip = bell((dx + 0.55) / 0.32) * bell((dy + 0.74) / 0.07) * z;
      const back = bell((dx - 0.84) / 0.1) * bell((dy + 0.18) / 0.54);
      const shine = clip(
        0.1 * light ** 3 +
          0.81 * gloss +
          0.71 * strip +
          0.52 * back +
          0.37 * rim +
          0.36 * edge +
          0.45 * low ** 9,
      );
      const bounce = clip(0.62 * low ** 3 + 0.52 * side ** 3 + 0.34 * rim + 0.22 * edge);
      const scatter = bell((x + 18) / 66) * bell((y - 37) / 28) * 0.2;

      weights[4 * index] = 255 * tint;
      weights[4 * index + 1] = 255 * (bounce + scatter);
      weights[4 * index + 2] = 255 * shine;
      weights[4 * index + 3] = 255 * clip(0.5 + f / (2 * S));
    }
  return weights;
}

export function shadeSoftie(look: PlayCritter, rgb: string, out: Uint8ClampedArray): void {
  tintMaterial(material(look), look.tint, rgb, out);
}

export function tintMaterial(
  weights: Uint8ClampedArray,
  tint: PlayTint,
  rgb: string,
  out: Uint8ClampedArray,
): void {
  const base = rgb.split(",").map(Number),
    offsets = lighting[tint];
  const depth = clip((max(...base) - 100) / 140);
  const bright = base.map((n) => min(255, n * (1 + 0.42 * (1 - depth))));
  const low = base.map((n, i) => max(n * 0.32, n + offsets[i] * depth));
  const high = base.map((n, i) => min(255, n + offsets[i + 3] * depth + 64 * (1 - depth)));
  for (let i = 0; i < weights.length; i += 4) {
    out[i + 3] = weights[i + 3];
    if (!out[i + 3]) continue;
    const tint = weights[i] / 255,
      bounce = weights[i + 1] / 255,
      shine = weights[i + 2] / 255;
    for (let q = 0; q < 3; q++) {
      const main = low[q] + (bright[q] - low[q]) * tint;
      const soft = main + (high[q] - main) * bounce;
      out[i + q] = soft + (252 - soft) * shine;
    }
  }
}

function shell(c: PlayCritter, rgb: string): HTMLCanvasElement | null {
  const key = c.body + c.ears + c.tint + rgb;
  const hit = shells.get(key);
  if (hit) {
    shells.delete(key);
    shells.set(key, hit);
    return hit;
  }
  const cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  const im = ctx.createImageData(N, N);
  shadeSoftie(c, rgb, im.data);
  ctx.putImageData(im, 0, 0);
  if (shells.size >= 64) shells.delete(shells.keys().next().value!);
  shells.set(key, cv);
  return cv;
}

type Context = CanvasRenderingContext2D;
const white = "rgb(250,252,255)",
  ink = "rgb(12,11,32)";
export function pearl(g: Context, x: number, y: number, r: number, rgb: string): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = `rgb(${rgb})`;
  g.fill();
  g.beginPath();
  g.arc(x - r * 0.28, y - r * 0.42, r * 0.24, 0, TAU);
  g.fillStyle = white;
  g.fill();
}

export type SoftExpression = "open" | "happy" | "blink" | "x" | "sleep";
interface Face {
  expression: SoftExpression;
  dx: number;
  dy: number;
  open: number;
  smile?: number;
  lean: number;
  glint: number;
  turn?: number;
}

export function drawSoftie(
  g: Context,
  look: PlayCritter,
  size: number,
  rgb: string,
  p: Pose,
  face: Face,
): void {
  const image = shell(look, rgb);
  if (!image) return;
  const tiny = size < 32,
    turn = face.turn ?? 0,
    front = cos(turn),
    side = sin(turn);
  const feetY = { wide: 60, round: 65, tall: 71, diamond: 71, gem: 69 }[look.body];
  const scale = 0.153;
  g.save();
  g.translate(16 + p.shift, 30 + p.lift);
  g.rotate(face.lean + 0.048 * (p.footR - p.footL));
  g.scale(scale * p.sx * (1 - 0.15 * side * side), scale * (p.sy - p.ears * 0.016));
  g.translate(0, -feetY);
  const [width, radius] = shapes[look.body];
  if (look.ears === "antenna") {
    const x = 14 + face.dx * 3 + p.ears * 3,
      y = -radius - 16;
    g.strokeStyle = `rgb(${rgb})`;
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, -radius + 7);
    g.quadraticCurveTo(1, y, x, y);
    g.stroke();
    pearl(g, x, y, 11, rgb);
  }
  g.drawImage(image, -103, -103, 206, 206);
  g.fillStyle = white;
  g.save();
  g.globalAlpha *= clip(face.glint * 0.74);
  g.beginPath();
  g.ellipse(-width * 0.36 + face.dx, -radius * 0.61, 6, 3, -0.46, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(-width * 0.36 + face.dx + 10, -radius * 0.68, 2, 0, TAU);
  g.fill();
  g.restore();
  if (front > 0.05) {
    const gap = { normal: 24, big: 22, close: 16, wide: 30 }[look.eyes];
    const y = look.body === "tall" ? -6 : look.body === "gem" ? 3 : 0;
    g.translate(face.dx * 5.5 + side * width * 0.5, y + face.dy * 5);
    g.scale(front, 1);
    for (const s of [-1, 1]) {
      const x = s * gap;
      if (!tiny) {
        const cheek = x + s * min(18, width - gap - 9);
        g.save();
        g.globalAlpha *= 0.78;
        for (const [i, j] of [
          [-5, 0],
          [0, -5],
          [5, 0],
          [0, 5],
        ]) {
          g.beginPath();
          g.arc(cheek + i, 16 + j, 2.35, 0, TAU);
          g.fillStyle = white;
          g.fill();
        }
        g.restore();
      }
      if (face.expression === "open" && face.open > 0.2) {
        const highlight = clip((face.open - 0.2) * 2);
        const ry = (look.eyes === "big" ? 19 : 16) * face.open,
          rx = tiny ? 11 : 9.5;
        g.beginPath();
        g.ellipse(x, 0.9, rx + 1, ry + 1, 0, 0, TAU);
        g.fillStyle = `rgba(250,252,255,${0.42 * highlight})`;
        g.fill();
        g.beginPath();
        g.ellipse(x, 0, rx, ry, 0, 0, TAU);
        g.fillStyle = ink;
        g.fill();
        if (highlight > 0) {
          g.beginPath();
          g.arc(x - 3, -ry * 0.45, (tiny ? 3.5 : 3) * highlight, 0, TAU);
          g.fillStyle = white;
          g.fill();
        }
      } else {
        g.strokeStyle = ink;
        g.lineCap = "round";
        g.lineWidth = tiny ? 8 : 6;
        g.beginPath();
        if (face.expression === "x") {
          for (const dir of [-1, 1]) {
            g.moveTo(x - 7, 7 * dir);
            g.lineTo(x + 7, -7 * dir);
          }
        } else {
          const curl =
            face.expression === "happy"
              ? 1
              : face.expression === "sleep"
                ? -0.64
                : clip(((face.smile ?? 0) - 0.8) * 5);
          const span = face.expression === "open" ? 7 + 3 * curl : 10;
          g.moveTo(x - span, 4 * curl);
          g.quadraticCurveTo(x, -14 * curl, x + span, 4 * curl);
        }
        g.stroke();
      }
    }
  }
  g.restore();
}
