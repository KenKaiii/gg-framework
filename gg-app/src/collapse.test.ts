import { describe, expect, it } from "vitest";
import { ROW_COLLAPSE_CHARS, codeLines, visibleBlockCount } from "./collapse";

describe("code lines", () => {
  it("ignores the trailing newline a fence leaves behind", () => {
    expect(codeLines("a\nb\n")).toEqual(["a", "b"]);
    expect(codeLines("a\n\nb")).toEqual(["a", "", "b"]);
  });
});

describe("oversized-row collapse", () => {
  it("renders every block when the content fits the budget", () => {
    const blocks = ["a".repeat(100), "b".repeat(100)];
    expect(visibleBlockCount(blocks)).toBe(2);
  });

  it("holds blocks back once the content exceeds the budget", () => {
    const blocks = Array.from({ length: 40 }, () => "x".repeat(1024));
    // 8 KB budget over 1 KB blocks: the ninth crosses it, so eight stay.
    expect(visibleBlockCount(blocks)).toBe(ROW_COLLAPSE_CHARS / 1024);
  });

  it("still renders one block when a single block blows the whole budget", () => {
    // A lone 200 KB block must not collapse to an empty row — its own fenced
    // collapse handles the size instead.
    expect(visibleBlockCount(["z".repeat(200_000)])).toBe(1);
  });

  it("never splits a block mid-way", () => {
    const blocks = ["short", "y".repeat(ROW_COLLAPSE_CHARS * 2), "tail"];
    const count = visibleBlockCount(blocks);
    expect(Number.isInteger(count)).toBe(true);
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThan(blocks.length);
  });
});
