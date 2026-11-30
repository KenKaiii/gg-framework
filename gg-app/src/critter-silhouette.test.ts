import { describe, expect, it } from "vitest";
import { CRITTERS } from "./critter-sprites";
import { SIL_CELLS, silhouetteFor, silhouetteOf } from "./critter-silhouette";

describe("critter silhouettes", () => {
  it("covers every critter with a trimmed shape inside 9×9", () => {
    expect(CRITTERS).toHaveLength(19);
    for (const critter of CRITTERS) {
      const pair = silhouetteOf(critter);
      expect(pair.width).toBeGreaterThan(3);
      expect(pair.height).toBeGreaterThan(3);
      expect(pair.width).toBeLessThanOrEqual(SIL_CELLS);
      expect(pair.height).toBeLessThanOrEqual(SIL_CELLS);
      for (const frame of pair.frames) {
        expect(frame.rows).toHaveLength(pair.height);
        for (const row of frame.rows) expect(row).toHaveLength(pair.width);
      }
      // Trimmed: each edge holds an on cell in one of the frames.
      const any = (pick: (f: (typeof pair.frames)[0]) => boolean[]) =>
        pair.frames.some((f) => pick(f).some(Boolean));
      expect(any((f) => [...(f.rows[0] ?? [])])).toBe(true);
      expect(any((f) => [...(f.rows[pair.height - 1] ?? [])])).toBe(true);
      expect(any((f) => f.rows.map((r) => r[0] ?? false))).toBe(true);
      expect(any((f) => f.rows.map((r) => r[pair.width - 1] ?? false))).toBe(true);
    }
  });

  it("trims short critters so they don't sit low in their box", () => {
    // The slime's sprite starts five rows down; trimmed, it fills its own height.
    const slime = silhouetteFor("slime");
    expect(slime.height).toBeLessThan(SIL_CELLS);
    expect(slime.frames[0].rows[0]?.some(Boolean)).toBe(true);
  });

  it("marks hoppers", () => {
    const hopper = CRITTERS.find((c) => c.move === "hop");
    if (hopper) expect(silhouetteOf(hopper).hops).toBe(true);
    expect(silhouetteFor("fox").hops).toBe(false);
  });
});
