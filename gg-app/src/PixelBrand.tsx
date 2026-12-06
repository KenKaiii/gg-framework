import { useMemo } from "react";
import { pixelRuns } from "./PixelIcon";

/** Capitals five pixels tall, in the icons' square pixels (# on, . off). */
const FONT: Readonly<Record<string, readonly string[]>> = {
  A: [".##.", "#..#", "####", "#..#", "#..#"],
  C: [".###", "#...", "#...", "#...", ".###"],
  D: ["###.", "#..#", "#..#", "#..#", "###."],
  E: ["####", "#...", "###.", "#...", "####"],
  G: [".###", "#...", "#.##", "#..#", ".###"],
  H: ["#..#", "#..#", "####", "#..#", "#..#"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  L: ["#...", "#...", "#...", "#...", "####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  O: [".##.", "#..#", "#..#", "#..#", ".##."],
  R: ["###.", "#..#", "###.", "#.#.", "#..#"],
  S: [".###", "#...", ".##.", "...#", "###."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  " ": ["..", "..", "..", "..", ".."],
};
/** One pixel, in CSS px: the icons' own 2, so the name sits on the sidebar toggle's grid. */
export const PX = 2;

/** Pure: a word laid out in the pixel font, a pixel apart, as # and . rows. */
export function pixelWord(text: string): string[] {
  const rows = ["", "", "", "", ""];
  [...text.toUpperCase()].forEach((ch, i) => {
    const glyph = FONT[ch] ?? FONT[" "]!;
    glyph.forEach((row, y) => {
      rows[y] += (i > 0 ? "." : "") + row;
    });
  });
  return rows;
}

/** The sidebar's product name in pixel capitals, coral sweeping through the ink. */
export function PixelBrand({
  name,
  reserve,
}: {
  readonly name: string;
  /** Other names this spot shows: it keeps the widest one's width, so what follows never moves. */
  readonly reserve?: readonly string[];
}): React.ReactElement {
  const minWidth = useMemo(
    () =>
      reserve ? Math.max(0, ...reserve.map((n) => (pixelWord(n)[0]?.length ?? 0) * PX)) : undefined,
    [reserve],
  );
  const { mask, width, height } = useMemo(() => {
    const rows = pixelWord(name);
    const w = rows[0]?.length ?? 0;
    const rects = pixelRuns(rows)
      .map(({ x, y, w: run }) => `<rect x="${x}" y="${y}" width="${run}" height="1"/>`)
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 5" shape-rendering="crispEdges">${rects}</svg>`;
    return {
      mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
      width: w * PX,
      height: 5 * PX,
    };
  }, [name]);
  return (
    <b className="pixel-brand" style={minWidth ? { minWidth } : undefined}>
      <span className="sr-only">{name}</span>
      <span
        className="pixel-brand-art"
        aria-hidden="true"
        style={
          { width, height, "--brand-mask": mask } as React.CSSProperties & Record<string, unknown>
        }
      />
    </b>
  );
}
