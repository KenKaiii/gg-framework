import { asciiStyle } from "./ascii-metrics";

/** 9×9 pixel marks for Home's suggestion cards (# on, . off). */
export const PIXEL_MARKS = {
  shield: [
    ".#######.",
    "#########",
    "##.###.##",
    "###.#.###",
    "####.####",
    "###.#.###",
    ".#.###.#.",
    "..#####..",
    "...###...",
  ],
  diff: [
    ".#######.",
    "####.####",
    "####.####",
    "##.....##",
    "####.####",
    "####.####",
    "##.....##",
    "#########",
    ".#######.",
  ],
  issue: [
    "...###...",
    ".##...##.",
    ".#.....#.",
    "#...#...#",
    "#..###..#",
    "#...#...#",
    ".#.....#.",
    ".##...##.",
    "...###...",
  ],
  folder: [
    ".........",
    "####.....",
    "#..#####.",
    "#.......#",
    "#########",
    "#.......#",
    "#.......#",
    "#.......#",
    "#########",
  ],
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
  play: [
    "#########",
    "#.......#",
    "#..#....#",
    "#..##...#",
    "#..###..#",
    "#..##...#",
    "#..#....#",
    "#.......#",
    "#########",
  ],
  key: [
    "..###....",
    ".#...#...",
    ".#...#...",
    ".#...#...",
    "..###....",
    "...#.....",
    "...###...",
    "...#.....",
    "...##....",
  ],
} as const;

export type PixelMarkName = keyof typeof PIXEL_MARKS;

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

export function PixelMark({
  name,
  cw = 3,
  className = "",
}: {
  readonly name: PixelMarkName;
  /** Character width in px (the mark is 9 characters wide). */
  readonly cw?: number;
  readonly className?: string;
}): React.ReactElement {
  return (
    <pre
      className={`ascii pix${className ? ` ${className}` : ""}`}
      aria-hidden="true"
      style={asciiStyle(cw)}
    >
      {pixelText(PIXEL_MARKS[name])}
    </pre>
  );
}
