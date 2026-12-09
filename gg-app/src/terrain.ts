import type { PlayTint } from "./agent";
import { asciiHash, shapedRow } from "./ascii-ground";

/** The ground the critters walk on, one picked at random each time a lane or parade shows. */
export type TerrainId = "meadow" | "dunes" | "shore" | "snow" | "crystal";

export interface Terrain {
  /** Surface glyphs, sparse to dense. */
  readonly top: string;
  /** The ground under it, sparse to dense. */
  readonly under: string;
  /** Play colours, so the ground sits with the critters on it. */
  readonly topInk: PlayTint;
  readonly underInk: PlayTint;
}

export const TERRAINS: Readonly<Record<TerrainId, Terrain>> = {
  meadow: { top: ' .,;"', under: " ·░▒▓", topInk: "sage", underInk: "olive" },
  dunes: { top: " ·.-~", under: " ·.░▒", topInk: "butter", underInk: "sand" },
  shore: { top: " ·~≈≈", under: " ·░▒▓", topInk: "sky", underInk: "mint" },
  snow: { top: " ·.°*", under: " ·░▒▓", topInk: "grey", underInk: "steel" },
  crystal: { top: " ·^*◆", under: " ·░▒▓", topInk: "lilac", underInk: "peri" },
};

export const TERRAIN_IDS = Object.keys(TERRAINS) as TerrainId[];

export function pickTerrain(random: () => number = Math.random): TerrainId {
  return TERRAIN_IDS[Math.floor(random() * TERRAIN_IDS.length)] ?? "meadow";
}

/** Two rows of a terrain, `cols` wide, shaped like the plain ground (groundText). */
export function terrainText(cols: number, id: TerrainId): string {
  const n = Math.max(0, Math.floor(cols));
  const t = TERRAINS[id];
  return `${shapedRow(n, 0, t.top, 0.82, 0.6, 0.55)}\n${shapedRow(n, 1, t.under, 0.62, 0.3, 0.7)}`;
}

/** Pure: a terrain's glyph at one cell of an edge-to-edge floor (the plan crew's). */
export function terrainGlyph(id: TerrainId, col: number, row: 0 | 1): string {
  const t = TERRAINS[id];
  const chars = row === 0 ? t.top : t.under;
  const n = asciiHash(col, row + 7);
  if (row === 0 && n > 0.85) return " ";
  const dense = row === 0 ? n / 0.85 : n;
  return chars[1 + Math.min(chars.length - 2, Math.floor(dense * (chars.length - 1)))] ?? " ";
}
