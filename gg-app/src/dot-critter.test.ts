import { describe, expect, it } from "vitest";
import {
  GRID,
  PART,
  PLAIN_MOTION,
  REST_POSE,
  REACTIONS,
  REACT_S,
  bodyLift,
  bodyShift,
  eyesFor,
  motionFor,
  nextReaction,
  partsFor,
  pose,
  shine,
  spriteFor,
  type CritterMotion,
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

describe("dot critter sprites", () => {
  const BODIES = ["wide", "round", "tall", "diamond", "gem"] as const;
  const EARS = ["cat", "round", "horn", "antenna", "none"] as const;
  const EYES = ["normal", "close", "big", "wide"] as const;

  it("keeps every critter off the grid's edge, so a bob or hop is never clipped (regression)", () => {
    for (const body of BODIES)
      for (const ears of EARS) {
        const s = spriteFor({ body, ears });
        for (let i = 0; i < GRID; i++) {
          expect(s[i], `${body}/${ears} top row`).toBe(0);
          expect(s[i * GRID], `${body}/${ears} left column`).toBe(0);
          expect(s[i * GRID + GRID - 1], `${body}/${ears} right column`).toBe(0);
        }
      }
  });

  it("is symmetric, ears included, bar the leaning antenna", () => {
    for (const body of BODIES)
      for (const ears of EARS.filter((e) => e !== "antenna")) {
        const s = spriteFor({ body, ears });
        for (let y = 0; y < GRID; y++)
          for (let x = 0; x < GRID / 2; x++)
            expect(s[y * GRID + x], `${body}/${ears} at ${x},${y}`).toBe(
              s[y * GRID + GRID - 1 - x],
            );
      }
  });

  it("sets both eyes inside the body, a dot in from its edge", () => {
    for (const body of BODIES)
      for (const ears of EARS)
        for (const eyes of EYES) {
          const c = { body, ears, eyes, tint: "sky" } as const;
          const s = spriteFor(c);
          const e = eyesFor(c);
          for (let y = e.row; y < e.row + e.h; y++)
            for (const x0 of [e.left, e.left + e.w + e.gap])
              for (let x = x0 - 1; x <= x0 + e.w; x++)
                expect(s[y * GRID + x], `${body}/${ears}/${eyes} at ${x},${y}`).toBe(1);
        }
  });
});

describe("dot critter pose", () => {
  /** Every frame of `secs` at 60fps for one critter's motion. */
  const frames = (
    mood: Parameters<typeof pose>[0],
    m: Omit<CritterMotion, "react">,
    secs: number,
  ) =>
    Array.from({ length: Math.round(secs * 60) }, (_, i) =>
      pose(mood, i / 60, false, { ...m, react: -1 }),
    );
  const seeds = ["fern", "pip", "moss", "juno", "rook", "wren", "kit", "bo"].map(motionFor);

  it("marches while working: one foot up at a time, the body riding each step", () => {
    const march = seeds.find((m) => m.variant % 3 === 0)!;
    const all = frames("working", march, 9);
    expect(all.some((f) => f.footL < -1 && f.footR === 0 && f.lift < -0.5)).toBe(true);
    expect(all.some((f) => f.footR < -1 && f.footL === 0)).toBe(true);
    // Now and then it stops for a beat.
    expect(all.some((f) => f === REST_POSE)).toBe(true);
  });

  it("crouches before it hops when it needs you, then squashes as it lands", () => {
    for (const m of seeds.slice(0, 4)) {
      const all = frames("needs", m, 12);
      const top = all.reduce((best, f, i) => (f.lift < all[best]!.lift ? i : best), 0);
      expect(all[top]!.lift).toBeLessThan(-3);
      // Just before leaving the ground it is squat; it lands squashed; the ears trail.
      const before = all.slice(Math.max(0, top - 20), top);
      expect(before.some((f) => f.lift === 0 && f.sy < 0.95 && f.sx > 1)).toBe(true);
      expect(all.slice(top, top + 30).some((f) => f.sy < 0.92)).toBe(true);
      expect(all.some((f) => f.ears > 0.5)).toBe(true);
    }
  });

  it("never moves in step with another critter, nor repeats itself loop to loop (regression)", () => {
    const tops = (m: Omit<CritterMotion, "react">) =>
      frames("needs", m, 24.0)
        .map((f, i) => [f, i] as const)
        .filter(([f], i, a) => f.lift < -2 && (i === 0 || a[i - 1]![0].lift >= -2))
        .map(([, i]) => i);
    const a = tops(seeds[0]!);
    const b = tops(seeds[1]!);
    expect(a).not.toEqual(b);
    // Gaps between its own hops differ: not a metronome.
    const gaps = a.slice(1).map((x, i) => x - a[i]!);
    expect(new Set(gaps).size).toBeGreaterThan(1);
    // Gaits differ across critters while working.
    const gaits = new Set(seeds.map((m) => m.variant % 3));
    expect(gaits.size).toBeGreaterThan(1);
  });

  it("leaps higher when done than its hops when asking", () => {
    const m = seeds[0]!;
    const low = (mood: Parameters<typeof pose>[0]) =>
      Math.min(...frames(mood, m, 15).map((f) => f.lift));
    expect(low("done")).toBeLessThan(low("needs") - 1);
  });

  it("holds still under reduced motion and when failed", () => {
    expect(pose("done", 0.8, true)).toEqual(REST_POSE);
    expect(pose("failed", 0.8, false)).toEqual(REST_POSE);
  });

  it("splits a critter into feet, body and ears", () => {
    const p = spriteFor({ body: "round", ears: "cat" });
    const parts = partsFor({ body: "round", ears: "cat" });
    const of = (x: number, y: number) => parts[y * GRID + x];
    expect(p[2 * GRID + 3]).toBe(1);
    expect(of(3, 2)).toBe(PART.ears);
    expect(of(3, 14)).toBe(PART.footL);
    expect(of(12, 14)).toBe(PART.footR);
    expect(of(8, 8)).toBe(PART.body);
  });
});
