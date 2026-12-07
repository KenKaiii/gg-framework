// The ASCII ground critters walk on: two rows of shaded blocks, densest in the
// middle and crumbling away at both ends. Deterministic, so it never shimmers.

export function asciiHash(a: number, b: number): number {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One row of ground: `chars` from sparse to dense, densest in the middle and crumbling at the ends. */
export function shapedRow(
  cols: number,
  y: number,
  chars: string,
  top: number,
  edge: number,
  noise: number,
): string {
  let out = "";
  for (let x = 0; x < cols; x++) {
    const d = cols > 1 ? Math.abs(x - (cols - 1) / 2) / ((cols - 1) / 2) : 0;
    const k = Math.max(
      0,
      Math.min(
        0.999,
        top * (1 - Math.max(0, d - edge) / (1 - edge)) +
          (asciiHash(x * 7 + 3, y * 13 + 1) - 0.5) * noise,
      ),
    );
    out += chars[Math.floor(k * chars.length)] ?? " ";
  }
  return out;
}

/** Two rows of ground, `cols` characters wide. */
export function groundText(cols: number): string {
  const n = Math.max(0, Math.floor(cols));
  return `${shapedRow(n, 0, " ·░▒▓", 0.82, 0.6, 0.55)}\n${shapedRow(n, 1, "  ·.░▒", 0.62, 0.3, 0.7)}`;
}

/**
 * The ground rising out of nothing, frame `f` of about 16: each cell goes
 * blank, then · then ░, then its own glyph, bottom row first.
 */
export function risingGround(final: string, f: number): string {
  const rows = final.split("\n");
  const n = rows.length;
  return rows
    .map((r, y) =>
      [...r]
        .map((c, x) => {
          if (c === " ") return " ";
          const at = (n - 1 - y) * 4 + asciiHash(x * 3, y * 7) * 8;
          return f < at ? " " : f < at + 1 ? "·" : f < at + 2 ? "░" : c;
        })
        .join(""),
    )
    .join("\n");
}

/** A column of light, frame `f` of 18: where a critter beams in. */
export function beamFrame(f: number, cols = 6, rows = 9): string {
  const G = " ·░▒▓█";
  const grow = Math.min(1, (f + 1) / 6);
  const fade = Math.max(0, (f - 9) / 7);
  const out: string[] = [];
  for (let y = 0; y < rows; y++) {
    let r = "";
    for (let x = 0; x < cols; x++) {
      const edge = Math.abs(x - (cols - 1) / 2) / ((cols - 1) / 2);
      const lvl =
        y / rows < grow
          ? (1 - edge * 0.55) * (0.5 + (0.5 * y) / rows) -
            fade * 1.2 +
            (asciiHash(x + f * 3, y) - 0.5) * 0.3
          : 0;
      r += G[Math.max(0, Math.min(G.length - 1, Math.round(lvl * (G.length - 1))))] ?? " ";
    }
    out.push(r);
  }
  return out.join("\n");
}

/** The beam's last frame index. */
export const BEAM_FRAMES = 17;
