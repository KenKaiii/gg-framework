import { describe, expect, it } from "vitest";
import { planExits, planGlides, type GlideSpot } from "./sidebar-glide";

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

  it("glides a row to another scope across the list, less its new parent's own glide", () => {
    const prev = new Map<string, GlideSpot>([
      ["p:a", { scope: "root", top: 0, abs: 0 }],
      ["s:x", { scope: "a", top: 30, abs: 30, parent: "p:a" }],
    ]);
    const next = new Map<string, GlideSpot>([
      ["s:x", { scope: "now", top: 0, abs: 0 }],
      ["p:a", { scope: "root", top: 60, abs: 60 }],
    ]);
    expect(planGlides(prev, next).moves).toEqual([
      { key: "s:x", dy: 30 },
      { key: "p:a", dy: -60 },
    ]);
    const back = new Map<string, GlideSpot>([
      ["p:a", { scope: "root", top: 0, abs: 0 }],
      ["s:x", { scope: "a", top: 30, abs: 30, parent: "p:a" }],
    ]);
    // The project glides up 60 and carries the row with it, so the row adds only the rest.
    expect(planGlides(next, back).moves).toEqual([
      { key: "p:a", dy: 60 },
      { key: "s:x", dy: -90 },
    ]);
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

describe("planExits", () => {
  const spot = (top: number, parent?: string) => ({
    scope: "root",
    top,
    ...(parent ? { parent } : {}),
  });
  it("fades out an item that left, once, and not one whose parent left with it", () => {
    const prev = new Map([
      ["p:a", spot(0)],
      ["s:1", spot(10, "p:a")],
      ["s:2", spot(20)],
      ["s:3", spot(30)],
    ]);
    expect(planExits(prev, new Map([["s:3", spot(0)]]))).toEqual(["p:a", "s:2"]);
  });
  it("leaves a whole list replaced alone", () => {
    const prev = new Map(Array.from({ length: 8 }, (_, i) => [`s:${i}`, spot(i * 10)] as const));
    expect(planExits(prev, new Map())).toEqual([]);
  });
});
