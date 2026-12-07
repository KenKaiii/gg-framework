/** The 9×9 pixel cup (# on, . off), drawn in half blocks by the trophy unlock. */
export const PIXEL_MARKS = {
  trophy: [
    "#########",
    "#.#####.#",
    "#.#####.#",
    ".#######.",
    "..#####..",
    "...###...",
    "....#....",
    "...###...",
    "..#####..",
  ],
} as const;

/** Pure: a pixel mark as half blocks, two pixel rows per text row. */
export function pixelText(rows: readonly string[]): string {
  const width = rows[0]?.length ?? 0;
  const r = rows.length % 2 ? [...rows, ".".repeat(width)] : [...rows];
  const out: string[] = [];
  for (let y = 0; y < r.length; y += 2) {
    const top = r[y] ?? "";
    const bottom = r[y + 1] ?? "";
    out.push(
      [...top]
        .map((c, x) => ({ "##": "█", "#.": "▀", ".#": "▄" })[c + (bottom[x] ?? ".")] ?? " ")
        .join(""),
    );
  }
  return out.join("\n");
}
