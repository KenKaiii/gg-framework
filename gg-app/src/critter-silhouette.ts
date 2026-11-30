// Flat 9×9 critter silhouettes for the Studio: project marks, the sub-agent
// lane, the Home parade and the chat's critter line. Each cell stands for a
// 2×2 block of the 18×18 sprite and is on when half or more of the block is
// critter; an eye pixel inside a mostly solid cell punches it, so faces
// survive the shrink. The result is trimmed to the sprite's bounds (shared by
// both walk frames, so walking doesn't jitter), so short critters like the
// slime and frog can be centred instead of sitting low in their box.

import { CRITTERS, frameRows, hashKey, type CritterDef } from "./critter-sprites";

export const SIL_CELLS = 9;

export interface Silhouette {
  /** On cells, `width` × `height`, row-major. */
  readonly rows: readonly (readonly boolean[])[];
  readonly width: number;
  readonly height: number;
}

export interface SilhouettePair {
  readonly frames: readonly [Silhouette, Silhouette];
  readonly width: number;
  readonly height: number;
  readonly hops: boolean;
}

function sample(rows: readonly string[]): boolean[][] {
  const out: boolean[][] = [];
  for (let y = 0; y < SIL_CELLS; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < SIL_CELLS; x++) {
      let body = 0;
      let eye = false;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const ch = rows[y * 2 + dy]?.[x * 2 + dx] ?? ".";
          if (ch !== ".") body++;
          if (ch === "K" || ch === "W") eye = true;
        }
      }
      row.push(body >= 2 && !(eye && body >= 3 && y > 0 && y < SIL_CELLS - 1));
    }
    out.push(row);
  }
  return out;
}

const cache = new Map<string, SilhouettePair>();

/** A critter's two walk frames as silhouettes, trimmed to their shared bounds. */
export function silhouetteOf(critter: CritterDef): SilhouettePair {
  const known = cache.get(critter.id);
  if (known) return known;
  const full = [sample(frameRows(critter, 0)), sample(frameRows(critter, 1))] as const;
  let x0 = SIL_CELLS;
  let y0 = SIL_CELLS;
  let x1 = -1;
  let y1 = -1;
  for (const grid of full) {
    grid.forEach((row, y) =>
      row.forEach((on, x) => {
        if (!on) return;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }),
    );
  }
  if (x1 < 0) {
    x0 = 0;
    y0 = 0;
    x1 = 0;
    y1 = 0;
  }
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const trim = (grid: boolean[][]): Silhouette => ({
    rows: grid.slice(y0, y1 + 1).map((row) => row.slice(x0, x1 + 1)),
    width,
    height,
  });
  const pair: SilhouettePair = {
    frames: [trim(full[0]), trim(full[1])],
    width,
    height,
    hops: critter.move === "hop",
  };
  cache.set(critter.id, pair);
  return pair;
}

/** The silhouette for a critter id; unknown ids fall back to the first critter. */
export function silhouetteFor(id: string): SilhouettePair {
  const critter = CRITTERS.find((c) => c.id === id) ?? CRITTERS[0];
  if (!critter) throw new Error("critter roster is empty");
  return silhouetteOf(critter);
}

export type SilhouetteAlign = "center" | "bottom";

/**
 * Paint one frame into a `size`×`size` box (CSS px; the caller sets the
 * device-pixel transform). Cells are `size / 9`, so every critter keeps the
 * same scale; `align` centres the shape or stands it on the box's floor.
 */
export function paintSilhouette(
  g: CanvasRenderingContext2D,
  pair: SilhouettePair,
  frame: 0 | 1,
  size: number,
  color: string,
  align: SilhouetteAlign = "center",
): void {
  const c = size / SIL_CELLS;
  const ox = ((SIL_CELLS - pair.width) / 2) * c;
  const oy = align === "bottom" ? size - pair.height * c : ((SIL_CELLS - pair.height) / 2) * c;
  const hop = pair.hops && frame === 1 ? -c : 0;
  g.fillStyle = color;
  pair.frames[frame].rows.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) g.fillRect(ox + x * c, oy + y * c + hop, c, c);
    }),
  );
}

/** A project's critter: picked from its folder, so it keeps the same one. */
export function projectCritter(path: string): string {
  const critter = CRITTERS[hashKey(path) % CRITTERS.length];
  return critter?.id ?? "fox";
}
