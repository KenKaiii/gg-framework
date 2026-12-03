import { describe, expect, it } from "vitest";
import { HERO_PHRASES } from "../../AsciiHero";
import { dissolve, dissolveTiming } from "./dissolve";

describe("dissolve", () => {
  it("finishes forming each phrase before the next one takes over (regression: abrupt changes)", () => {
    const words = [...HERO_PHRASES];
    const frame = dissolve({ words, cols: 176, rows: 9 });
    const { hold, trans } = dissolveTiming(words);
    // The piece starts a second into the first phrase's rest.
    for (let n = 0; n < words.length; n++) {
      const end = (n + 1) * (hold + trans) - 1;
      // The last frame of the change already is the next phrase at rest.
      expect(frame(end - 0.02)).toBe(frame(end + hold / 2));
    }
  });

  it("keeps short words close to upstream's pace", () => {
    const { trans, stagger } = dissolveTiming(["hello", "hola"]);
    expect(stagger).toBe(0.2);
    expect(trans).toBeLessThan(3);
  });

  it("sets a word on the left edge with align start, and centres it by default", () => {
    const leading = (frame: string): number =>
      Math.min(
        ...frame
          .split("\n")
          .map((line) => line.search(/\S/))
          .filter((i) => i >= 0),
      );
    const start = dissolve({ words: ["PLAN MODE"], cols: 96, rows: 9, align: "start" })(-0.5);
    const centred = dissolve({ words: ["PLAN MODE"], cols: 96, rows: 9 })(-0.5);
    expect(leading(start)).toBe(0);
    expect(leading(centred)).toBeGreaterThan(2);
  });
});
