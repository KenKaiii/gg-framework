import { describe, expect, it } from "vitest";
import {
  ACTIVITY_FRAMES,
  ActivityPlayer,
  BLEND_S,
  CRITTER_ACTIVITIES,
  blend,
  stillFrame,
  type ActivityFrame,
} from "./critter-activity";

const NUMS = [
  "lift",
  "shift",
  "sx",
  "sy",
  "turn",
  "tilt",
  "scale",
  "ears",
  "footL",
  "footR",
  "eyeDx",
  "eyeDy",
  "grey",
] as const;

function finite(f: ActivityFrame): boolean {
  if (!NUMS.every((k) => Number.isFinite(f[k]))) return false;
  const parts = [...(f.behind ?? []), ...(f.front ?? [])];
  if (!parts.every((p) => [p.x, p.y, p.r, p.I, p.a].every(Number.isFinite))) return false;
  if (f.dot) return f.dot(3, 9, 7, 19).every(Number.isFinite);
  return true;
}

// How far two poses are apart, in the numbers that move the body.
function gap(a: ActivityFrame, b: ActivityFrame): number {
  const turn = Math.abs(Math.atan2(Math.sin(a.turn - b.turn), Math.cos(a.turn - b.turn)));
  return Math.max(
    turn,
    ...NUMS.filter((k) => k !== "turn" && k !== "eyeDx" && k !== "eyeDy").map((k) =>
      Math.abs(a[k] - b[k]),
    ),
  );
}

describe("critter activity", () => {
  it("gives finite frames for every activity over ten seconds", () => {
    for (const a of CRITTER_ACTIVITIES) {
      for (let t = 0; t <= 10; t += 0.037)
        expect(finite(ACTIVITY_FRAMES[a](t)), `${a} @${t}`).toBe(true);
    }
  });

  it("blends to exactly its inputs at either end", () => {
    const a = ACTIVITY_FRAMES.reading(1.3);
    const b = ACTIVITY_FRAMES.running(0.9);
    for (const k of NUMS) {
      expect(blend(a, b, 0)[k]).toBeCloseTo(a[k], 9);
      expect(blend(a, b, 1)[k]).toBeCloseTo(b[k], 9);
    }
    expect(blend(a, b, 0).eyes).toBe(a.eyes);
    expect(blend(a, b, 1).eyes).toBe(b.eyes);
  });

  it("turns the short way round", () => {
    const a = { ...ACTIVITY_FRAMES.idle(0), turn: 3 };
    const b = { ...ACTIVITY_FRAMES.idle(0), turn: -3 };
    // 3 to -3 the short way crosses π, never 0.
    const mid = blend(a, b, 0.5).turn;
    expect(Math.abs(Math.cos(mid) + 1)).toBeLessThan(0.01);
  });

  it("never jumps when the activity changes, even mid-blend", () => {
    const p = new ActivityPlayer("thinking");
    let t = 0;
    const switches: Array<[number, Parameters<ActivityPlayer["set"]>[0]]> = [
      [1.2, "reading"],
      [1.2 + BLEND_S * 0.4, "editing"],
      [2.5, "running"],
      [2.5 + BLEND_S * 0.2, "failed"],
      [2.5 + BLEND_S * 0.5, "done"],
    ];
    for (; t <= 4; t += 1 / 240) {
      // The same moment just before and just after a switch: the loops have snaps of
      // their own, but a switch must add none.
      const before = p.frame(t);
      for (const [at, a] of switches) if (Math.abs(t - at) < 1 / 480) p.set(a, t);
      expect(gap(before, p.frame(t)), `@${t.toFixed(3)}`).toBeLessThan(1e-9);
    }
    expect(p.activity).toBe("done");
  });

  it("ignores setting the same activity again", () => {
    const p = new ActivityPlayer("reading");
    p.set("reading", 2);
    expect(p.frame(2.1)).toEqual(ACTIVITY_FRAMES.reading(2.1));
  });

  it("has a still pose for every activity", () => {
    for (const a of CRITTER_ACTIVITIES) {
      const f = stillFrame(a);
      expect(finite(f)).toBe(true);
      expect(f.front).toEqual([]);
      expect(f.dot).toBeUndefined();
    }
    expect(stillFrame("failed").eyes).toBe("x");
    expect(stillFrame("done").eyes).toBe("happy");
  });
});
