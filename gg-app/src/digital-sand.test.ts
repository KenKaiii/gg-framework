import { describe, expect, it } from "vitest";
import { digitalSand } from "./digital-sand";

describe("Digital Sand", () => {
  it("recreates a conversation's field independently of the sessions opened between visits", () => {
    const first = digitalSand("alpha");
    const fields = Array.from({ length: 64 }, (_, i) => digitalSand(`conversation-${i}`));
    expect(new Set(fields).size).toBe(fields.length);
    expect(digitalSand("alpha")).toBe(first);
  });

  it("keeps each field on one fixed grid of sparse ASCII grains", () => {
    for (const id of ["one", "two", "three", "four", "five", "six"]) {
      const field = digitalSand(id);
      const rows = field.split("\n");
      expect(rows).toHaveLength(20);
      for (const row of rows) expect(row).toMatch(/^[ ·:░▒]{50}$/);
      expect(field).toContain("▒");
      expect(field).toContain("   ");
    }
  });
});
