import { describe, expect, it } from "vitest";
import { TERRAIN_IDS, TERRAINS, pickTerrain, terrainGlyph, terrainText } from "./terrain";

describe("terrains", () => {
  it("offers five, each in two Play colours", () => {
    expect(TERRAIN_IDS).toHaveLength(5);
    for (const id of TERRAIN_IDS) {
      const t = TERRAINS[id];
      expect(t.top[0]).toBe(" ");
      expect(t.under[0]).toBe(" ");
      expect(t.topInk).not.toBe(t.underInk);
    }
  });

  it("picks each terrain across the random range", () => {
    const seen = new Set([0, 0.21, 0.41, 0.61, 0.81, 0.999].map((r) => pickTerrain(() => r)));
    expect([...seen].sort()).toEqual([...TERRAIN_IDS].sort());
  });

  it.each(TERRAIN_IDS)("lays %s as two steady rows, densest in the middle", (id) => {
    const g = terrainText(88, id);
    const [top, under] = g.split("\n");
    expect(top).toHaveLength(88);
    expect(under).toHaveLength(88);
    expect(terrainText(88, id)).toBe(g);
    const filled = (s: string) => [...s].filter((c) => c !== " ").length;
    expect(filled(top!.slice(30, 58))).toBeGreaterThan(filled(top!.slice(0, 6)));
    const glyphs = new Set(TERRAINS[id].top + TERRAINS[id].under);
    expect([...g.replace("\n", "")].every((c) => glyphs.has(c))).toBe(true);
  });

  it("fills an edge-to-edge floor with its own glyphs", () => {
    for (const id of TERRAIN_IDS) {
      const under = Array.from({ length: 120 }, (_, c) => terrainGlyph(id, c, 1));
      expect(under.every((c) => TERRAINS[id].under.includes(c) && c !== " ")).toBe(true);
      const top = Array.from({ length: 120 }, (_, c) => terrainGlyph(id, c, 0));
      expect(top.some((c) => c === " ")).toBe(true);
      expect(top.filter((c) => c !== " ").every((c) => TERRAINS[id].top.includes(c))).toBe(true);
    }
  });
});
