import { describe, expect, it } from "vitest";
import { levelPosition, miniField, reasoningField, thinkingKey } from "./reasoning-field";

const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];

function inked(rows: readonly string[]): number {
  return rows.join("").replace(/ /g, "").length;
}

describe("levelPosition", () => {
  it("runs from 0 at off to 1 at the top level", () => {
    expect(levelPosition(LEVELS, null)).toBe(0);
    expect(levelPosition(LEVELS, "minimal")).toBeCloseTo(1 / 6);
    expect(levelPosition(LEVELS, "max")).toBe(1);
    expect(levelPosition(LEVELS, "unknown")).toBe(0);
    expect(levelPosition([], "high")).toBe(0);
  });
});

describe("reasoningField", () => {
  it("gives two rows of the asked width, only ░▒▓ and spaces", () => {
    const rows = reasoningField(40, 0.5);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveLength(40);
      expect(row).toMatch(/^[░▒▓ ]*$/);
    }
  });

  it("is the same frame for the same input, and moves with drift", () => {
    expect(reasoningField(30, 0.6, 3)).toEqual(reasoningField(30, 0.6, 3));
    expect(reasoningField(30, 0.6, 4)).not.toEqual(reasoningField(30, 0.6, 3));
  });

  it("is empty when off", () => {
    expect(inked(reasoningField(30, 0))).toBe(0);
  });

  it("thickens as the level rises", () => {
    const low = inked(reasoningField(200, 1 / 6));
    const mid = inked(reasoningField(200, 0.5));
    const max = inked(reasoningField(200, 1));
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(max);
  });

  it("is denser toward the knob", () => {
    const rows = reasoningField(200, 0.8);
    const start = inked(rows.map((row) => row.slice(0, 100)));
    const end = inked(rows.map((row) => row.slice(100)));
    expect(end).toBeGreaterThan(start);
  });

  it("handles no width", () => {
    expect(reasoningField(0, 1)).toEqual(["", ""]);
  });
});

describe("miniField", () => {
  it("fills three characters with the level", () => {
    expect(miniField(0)).toBe("···");
    expect(miniField(1 / 6)).toBe("▒··");
    expect(miniField(0.5)).toBe("▓▒·");
    expect(miniField(1)).toBe("▓▓▓");
  });
});

describe("thinkingKey", () => {
  it("names the level's colour token", () => {
    expect(thinkingKey(null)).toBe("off");
    expect(thinkingKey("xhigh")).toBe("xhigh");
    expect(thinkingKey("turbo")).toBe("medium");
  });
});
