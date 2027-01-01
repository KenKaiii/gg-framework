import { describe, it, expect } from "vitest";
import { shadeSoftie } from "./softie";
import { TINT_FALLBACK } from "./dot-critter";

describe("Softie artwork", () => {
  it("keeps all saved body and ear combinations distinct, rounded and clear of the edges", () => {
    const shapes = new Set<string>();
    for (const body of ["wide", "tall", "round", "gem", "diamond"] as const) {
      for (const ears of ["cat", "round", "horn", "none", "antenna"] as const) {
        const data = new Uint8ClampedArray(112 * 112 * 4);
        shadeSoftie({ body, ears, eyes: "normal", tint: "lilac" }, TINT_FALLBACK.lilac, data);
        const alpha = data.filter((_, i) => i % 4 === 3);
        expect(alpha[56 * 112 + 56]).toBe(255);
        expect(alpha.some((a) => a > 0 && a < 255)).toBe(true);
        expect(
          alpha.some(
            (a, i) => a > 0 && (i % 112 === 0 || i % 112 === 111 || i < 112 || i >= 111 * 112),
          ),
        ).toBe(false);
        // The antenna is drawn separately so it can follow the face.
        if (ears !== "antenna") shapes.add(alpha.join());
      }
    }
    expect(shapes.size).toBe(20);
  });
  it("reuses the geometry but not the ink when a critter beams in", () => {
    const look = { body: "round", ears: "cat", eyes: "wide", tint: "sky" } as const;
    const own = new Uint8ClampedArray(112 * 112 * 4),
      heat = new Uint8ClampedArray(own.length);
    shadeSoftie(look, TINT_FALLBACK.sky, own);
    shadeSoftie(look, "255,122,89", heat);
    const center = (56 * 112 + 56) * 4;
    expect(own[center + 2]).toBeGreaterThan(own[center]);
    expect(heat[center]).toBeGreaterThan(heat[center + 2]);
    expect(own.every((v, i) => i % 4 !== 3 || v === heat[i])).toBe(true);
  });
});
