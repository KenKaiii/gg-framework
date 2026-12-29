import { describe, expect, it } from "vitest";
import { keepOrder, orderOf } from "./sidebar-steady";

const keep = (rows: string[], was: string[] | null, free?: string): readonly string[] =>
  keepOrder(
    rows,
    (r) => r,
    was && orderOf(was),
    (r) => r === free,
  );

describe("keepOrder", () => {
  it("keeps rows in the order they were listed, with new ones last", () => {
    expect(keep(["new", "c", "a", "b"], ["a", "b", "c"])).toEqual(["a", "b", "c", "new"]);
  });

  it("puts the session just opened here where it belongs", () => {
    expect(keep(["here", "b", "a"], ["a", "b"], "here")).toEqual(["here", "a", "b"]);
  });

  it("drops rows that are gone, and leaves the list alone when nothing is held", () => {
    expect(keep(["c", "a"], ["a", "b", "c"])).toEqual(["a", "c"]);
    const rows = ["b", "a"];
    expect(keep(rows, null)).toBe(rows);
  });
});
