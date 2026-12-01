import { describe, expect, it } from "vitest";
import { planGlides, type GlideSpot } from "./sidebar-glide";

const spots = (entries: [string, string, number][]): Map<string, GlideSpot> =>
  new Map(entries.map(([key, scope, top]) => [key, { scope, top }]));

describe("planGlides", () => {
  it("glides rows that swapped places from where they were", () => {
    const prev = spots([
      ["a", "p", 0],
      ["b", "p", 30],
    ]);
    const next = spots([
      ["b", "p", 0],
      ["a", "p", 30],
    ]);
    expect(planGlides(prev, next)).toEqual({
      moves: [
        { key: "b", dy: 30 },
        { key: "a", dy: -30 },
      ],
      enters: [],
    });
  });

  it("starts a retargeted glide from where it is seen, and leaves unmoved rows alone", () => {
    const prev = spots([
      ["a", "p", 0],
      ["b", "p", 30],
    ]);
    const next = spots([
      ["a", "p", 0],
      ["b", "p", 60],
    ]);
    expect(planGlides(prev, next, new Map([["b", 10]]))).toEqual({
      moves: [{ key: "b", dy: -20 }],
      enters: [],
    });
  });

  it("dissolves a new row in, or one that changed scope, but not a whole new list", () => {
    const prev = spots([["a", "p", 0]]);
    expect(
      planGlides(
        prev,
        spots([
          ["a", "q", 0],
          ["n", "p", 30],
        ]),
      ).enters,
    ).toEqual(["a", "n"]);
    expect(planGlides(new Map(), spots([["a", "p", 0]])).enters).toEqual([]);
    const many = spots([
      ...Array.from({ length: 8 }, (_, i) => [`k${i}`, "p", i * 30] as [string, string, number]),
    ]);
    expect(planGlides(prev, many).enters).toEqual([]);
  });
});
