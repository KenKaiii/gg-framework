import { describe, expect, it } from "vitest";
import { TILE_HUES, projectHue } from "./project-tile";

describe("projectHue", () => {
  it("gives a folder the same hue every time, from the tile set", () => {
    const hue = projectHue("/Users/demo/projects/aurora-store");
    expect(projectHue("/Users/demo/projects/aurora-store")).toBe(hue);
    expect(TILE_HUES).toContain(hue);
  });

  it("spreads projects across the hues", () => {
    const hues = new Set(
      Array.from({ length: 24 }, (_, i) => projectHue(`/Users/demo/projects/app-${i}`)),
    );
    expect(hues.size).toBeGreaterThanOrEqual(6);
  });
});
