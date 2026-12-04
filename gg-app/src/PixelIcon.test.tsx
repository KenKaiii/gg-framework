import { describe, expect, it } from "vitest";
import { PIXEL_ICONS, pixelRuns } from "./PixelIcon";

describe("PIXEL_ICONS", () => {
  it.each(Object.entries(PIXEL_ICONS))("%s is an even grid of # and .", (_, rows) => {
    const width = rows[0]!.length;
    expect(rows.length).toBeLessThanOrEqual(9);
    expect(width).toBeLessThanOrEqual(9);
    for (const row of rows) expect(row).toMatch(new RegExp(`^[#.]{${width}}$`));
  });
});

describe("pixelRuns", () => {
  it("merges each row's lit pixels into runs", () => {
    expect(pixelRuns(["#.##", "...#"])).toEqual([
      { x: 0, y: 0, w: 1 },
      { x: 2, y: 0, w: 2 },
      { x: 3, y: 1, w: 1 },
    ]);
  });
});
