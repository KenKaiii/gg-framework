import { describe, expect, it } from "vitest";
// The installer generator's sources: if one moves, the installer art breaks.
import {
  DARK_TOKENS,
  LIGHT_TOKENS,
  cascadiaBase64,
  figletText,
  groundText,
  asciiHash,
  silhouetteSvg,
  studioPalette,
} from "../installer/studio-art.mjs";

describe("installer art sources", () => {
  it("reads every palette token it draws with from App.css", () => {
    const p = studioPalette();
    expect(Object.keys(p.dark).sort()).toEqual([...DARK_TOKENS].sort());
    expect(Object.keys(p.light).sort()).toEqual([...LIGHT_TOKENS].sort());
    expect(p.light.glass).not.toBe(p.dark.glass);
    expect(p.sans).toContain("sans-serif");
  });

  it("fails loudly when a token is missing", () => {
    expect(() => studioPalette(":root { --glass: #000; --sans: x; }")).toThrow(/--bright/);
  });

  it("draws the ground, the dither and the critters", () => {
    expect(asciiHash(3, 7)).toBe(asciiHash(3, 7));
    expect(groundText(40)).toMatch(/[░▒▓]/);
    for (const id of ["frog", "bee", "robot", "fox", "ghost"]) {
      expect(decodeURIComponent(silhouetteSvg(id, 54, "#fff"))).toContain("<rect");
    }
    expect(cascadiaBase64().length).toBeGreaterThan(1000);
    const mark = figletText("GG Coder").split("\n");
    expect(mark).toHaveLength(9);
    expect(mark.join("")).toMatch(/█/);
    expect(mark.join("")).not.toMatch(/[$@]/);
  });
});
