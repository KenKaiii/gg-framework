import { describe, expect, it } from "vitest";
import { CRITTER_CELLS, CRITTERS, pickCritter } from "./critter-sprites";

describe("critter roster", () => {
  it("has 19 critters with unique ids", () => {
    expect(CRITTERS).toHaveLength(19);
    expect(new Set(CRITTERS.map((c) => c.id)).size).toBe(19);
  });

  it.each(CRITTERS.map((c) => [c.id, c] as const))(
    "%s is a full 18×18 grid in both frames",
    (_id, critter) => {
      expect(critter.rows).toHaveLength(CRITTER_CELLS);
      for (const row of [...critter.rows, ...Object.values(critter.alt)]) {
        expect(row).toHaveLength(CRITTER_CELLS);
      }
    },
  );
});

describe("pickCritter", () => {
  const none = new Set<string>();

  it("gives named agents their own critter", () => {
    expect(pickCritter("bee", "k1", none).id).toBe("bee");
    expect(pickCritter("researcher", "k1", none).id).toBe("wizard");
    expect(pickCritter("worker", "k1", none).id).toBe("builder");
  });

  it("keeps the same critter for the same agent id", () => {
    expect(pickCritter(undefined, "agent-42", none).id).toBe(
      pickCritter(undefined, "agent-42", none).id,
    );
  });

  it("avoids critters already on the floor until all 19 are out", () => {
    const taken = new Set<string>();
    for (let i = 0; i < CRITTERS.length; i++) {
      const critter = pickCritter("bee", `agent-${i}`, taken);
      expect(taken.has(critter.id)).toBe(false);
      taken.add(critter.id);
    }
    expect(taken.size).toBe(19);
    // Everyone is out: repeats are allowed, and a named agent keeps its own.
    expect(pickCritter("bee", "agent-99", taken).id).toBe("bee");
  });
});
