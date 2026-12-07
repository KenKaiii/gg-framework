import { describe, expect, it } from "vitest";
import {
  PLAIN_MOTION,
  REACTIONS,
  REACT_S,
  bodyLift,
  bodyShift,
  motionFor,
  nextReaction,
  shine,
} from "./dot-critter";

describe("dot critter motion", () => {
  it("gives each seed its own habit, speed and place in the cycle", () => {
    const a = motionFor("fern");
    expect(motionFor("fern")).toEqual(a);
    const all = ["fern", "pip", "moss", "juno", "rook", "wren", "ci-watcher", "pr-watcher"].map(
      motionFor,
    );
    expect(new Set(all.map((m) => m.variant)).size).toBeGreaterThan(1);
    expect(new Set(all.map((m) => m.phase.toFixed(3))).size).toBe(all.length);
    for (const m of all) {
      expect(m.speed).toBeGreaterThanOrEqual(0.82);
      expect(m.speed).toBeLessThanOrEqual(1.18);
    }
  });

  it("hops when hovered, then settles", () => {
    const m = { ...PLAIN_MOTION, react: REACT_S * 0.18 };
    expect(bodyLift("idle", 3, false, m)).toBeLessThan(-3);
    expect(bodyLift("idle", 3, false, { ...m, react: REACT_S })).toBe(0);
    // Asleep or still: no hop.
    expect(bodyLift("asleep", 3, false, m)).toBe(0);
    expect(bodyLift("idle", 3, true, m)).toBe(0);
  });

  it("picks a different hover reaction each time, never the same twice in a row (regression)", () => {
    let last = -1;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const next = nextReaction(last);
      expect(next).not.toBe(last);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(REACTIONS);
      seen.add(next);
      last = next;
    }
    expect(seen.size).toBe(REACTIONS);
    // Each reaction moves differently: the wiggle sways, the stretch rises and holds.
    const at = (reactKind: number, p: number) => ({
      ...PLAIN_MOTION,
      reactKind,
      react: REACT_S * p,
    });
    expect(bodyShift("idle", false, at(1, 0.12))).not.toBe(0);
    expect(bodyShift("idle", false, at(0, 0.12))).toBe(0);
    expect(bodyLift("idle", 0, false, at(4, 0.5))).toBeLessThan(-1);
    expect(bodyLift("idle", 0, false, at(5, 0.5))).toBeGreaterThan(0);
  });
});

describe("dot critter shine", () => {
  const MOODS = ["idle", "working", "needs", "done", "failed", "asleep"] as const;
  const frame = (mood: (typeof MOODS)[number], tm: number): number[] => {
    const out: number[] = [];
    for (let gy = 0; gy < 14; gy++)
      for (let gx = 0; gx < 14; gx++) out.push(shine(mood, gx, gy, 14, tm, false));
    return out;
  };

  it("glosses every critter from the top left, even holding still", () => {
    for (const mood of MOODS)
      expect(shine(mood, 0, 0, 14, 0, true)).toBeGreaterThan(shine(mood, 13, 13, 14, 0, true));
  });

  it("moves its light over time in every mood, each its own way", () => {
    const shapes = new Set<string>();
    for (const mood of MOODS) {
      const times = [0, 0.7, 1.4, 2.1, 2.8, 3.5].map((tm) =>
        frame(mood, tm)
          .map((v) => v.toFixed(2))
          .join(),
      );
      expect(new Set(times).size).toBeGreaterThan(1);
      shapes.add(times[2]!);
    }
    expect(shapes.size).toBe(MOODS.length);
  });
});
