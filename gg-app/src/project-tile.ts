/** Twelve evenly spaced OKLCH hues; the tile's lightness and chroma are theme tokens. */
export const TILE_HUES: readonly number[] = [
  15, 45, 75, 105, 135, 165, 195, 225, 255, 285, 315, 345,
];

/** A project's tile hue, the same on every launch: a hash of its folder. */
export function projectHue(path: string): number {
  let n = 0;
  for (let i = 0; i < path.length; i++) n = (n * 31 + path.charCodeAt(i)) % 9973;
  return TILE_HUES[n % TILE_HUES.length]!;
}
