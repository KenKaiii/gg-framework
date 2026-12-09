import { describe, expect, it } from "vitest";
import { BEAM_FRAMES, beamFrame, groundText, risingGround } from "./ascii-ground";

describe("ascii ground", () => {
  it("is two rows of the asked width, densest in the middle", () => {
    const g = groundText(88);
    const [top, bottom] = g.split("\n");
    expect(top).toHaveLength(88);
    expect(bottom).toHaveLength(88);
    const dense = (s: string) => [...s].filter((c) => "▒▓".includes(c)).length;
    expect(dense(top!.slice(30, 58))).toBeGreaterThan(dense(top!.slice(0, 14)));
    expect(groundText(88)).toBe(g);
  });

  it("rises from nothing to the finished ground", () => {
    const g = groundText(40);
    expect(risingGround(g, 0).trim()).toBe("");
    expect(risingGround(g, 40)).toBe(g);
  });

  it("beams in and thins away", () => {
    expect(beamFrame(4)).toMatch(/[▒▓█]/);
    expect(beamFrame(BEAM_FRAMES).replace(/[\s·]/g, "").length).toBeLessThan(
      beamFrame(6).replace(/[\s·]/g, "").length,
    );
  });
});
