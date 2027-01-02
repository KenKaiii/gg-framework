// The Reasoning slider's fill: two rows of ░▒▓ that thicken with the level and
// toward the knob. Pure and seeded, so a frame is the same for the same input;
// the slider moves `drift` on the studio ticker to make the field wander.

const LIGHT = "░";
const MID = "▒";
const DENSE = "▓";

/** Where a level sits from 0 (off) to 1 (the highest the model supports). */
export function levelPosition(levels: readonly string[], level: string | null | undefined): number {
  if (!level || levels.length === 0) return 0;
  const at = levels.indexOf(level);
  return at < 0 ? 0 : (at + 1) / levels.length;
}

// A small integer hash (cheap, well spread) mapped to [0, 1).
function noise(seed: number, row: number, col: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(row + 1, 0xc2b2ae35);
  h = Math.imul(h ^ col, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function glyph(r: number, density: number): string {
  if (r >= density) return " ";
  if (r < density * 0.3) return DENSE;
  if (r < density * 0.65) return MID;
  return LIGHT;
}

/**
 * Two rows, each `cols` characters wide, for the slider's filled track.
 * `position` is levelPosition(); `drift` shifts the noise sideways.
 */
export function reasoningField(
  cols: number,
  position: number,
  drift = 0,
  seed = 7,
): [string, string] {
  const width = Math.max(0, Math.floor(cols));
  const t = Math.min(1, Math.max(0, position));
  const rows: [string, string] = ["", ""];
  if (t === 0) return [" ".repeat(width), " ".repeat(width)];
  for (let row = 0; row < 2; row++) {
    let line = "";
    for (let x = 0; x < width; x++) {
      // 0 at the track's start, 1 beside the knob.
      const toKnob = width <= 1 ? 1 : x / (width - 1);
      const density = Math.min(0.97, (0.25 + 0.7 * t) * (0.4 + 0.6 * toKnob));
      line += glyph(noise(seed, row, x + Math.floor(drift)), density);
    }
    rows[row] = line;
  }
  return rows;
}

/** The model key's three-character gauge: "···" off, "▓▓▓" at the top level. */
export function miniField(position: number): string {
  const t = Math.min(1, Math.max(0, position)) * 3;
  let out = "";
  for (let i = 0; i < 3; i++) {
    const v = t - i;
    out += v >= 1 ? DENSE : v >= 0.5 ? MID : v > 0 ? LIGHT : "·";
  }
  return out;
}

const KEYS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);

/** The `--think-*` colour token a level wears; an unknown level reads as medium. */
export function thinkingKey(level: string | null | undefined): string {
  if (!level) return "off";
  return KEYS.has(level) ? level : "medium";
}
