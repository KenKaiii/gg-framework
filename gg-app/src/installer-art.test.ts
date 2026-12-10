import { describe, expect, it } from "vitest";
// The installer generator's sources: if one moves, the installer art breaks.
import {
  DARK_TOKENS,
  LIGHT_TOKENS,
  beadGradient,
  dotCritterSvg,
  studioPalette,
  tintRgb,
} from "../installer/studio-art.mjs";

describe("installer art sources", () => {
  it("reads every palette token it draws with from App.css", () => {
    const p = studioPalette();
    expect(Object.keys(p.dark).sort()).toEqual([...DARK_TOKENS].sort());
    expect(Object.keys(p.light).sort()).toEqual([...LIGHT_TOKENS].sort());
    expect(p.light.glass).not.toBe(p.dark.glass);
  });

  it("fails loudly when a token is missing", () => {
    expect(() => studioPalette(":root { --glass: #000; }")).toThrow(/--bright/);
  });

  it("draws the app icon's critter as beads with two eyes", () => {
    const svg = dotCritterSvg(
      { body: "round", ears: "cat", eyes: "normal", tint: "sky" },
      80,
      100,
      64,
      { bead: "sky", eye: "#000", catchlight: "#fff" },
    );
    expect(svg.match(/fill="url\(#sky\)"/g)?.length).toBeGreaterThan(100);
    expect(svg.match(/fill="#fff"/g)).toHaveLength(2);
    expect(beadGradient("sky", tintRgb("sky"))).toContain('id="sky"');
    expect(() => tintRgb("plaid")).toThrow(/plaid/);
  });
});
