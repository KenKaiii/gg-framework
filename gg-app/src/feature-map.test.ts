import { describe, expect, it } from "vitest";
import type { FeatureMapFeature, FeatureMapSnapshot } from "./agent";
import {
  needsALook,
  featureStatus,
  kindVerb,
  parseFeatureMapSnapshot,
  problemScore,
  severity,
  sizeLine,
} from "./feature-map";

function feature(over: Partial<FeatureMapFeature> = {}): FeatureMapFeature {
  return {
    id: "core",
    name: "Core",
    area: "Work",
    say: "Does the work",
    role: "feature",
    files: 3,
    lines: 1200,
    maxBranches: 120,
    tested: 1,
    testable: 2,
    oldestChange: "2026-10-01T00:00:00.000Z",
    paths: ["src/a.ts"],
    links: [],
    actions: [
      {
        id: "split:src/a.ts",
        kind: "split",
        weight: 60,
        subject: "a.ts",
        label: "Split a.ts",
        why: "700 lines",
        ask: "Split it",
        files: ["src/a.ts"],
        rule: null,
      },
    ],
    explain: "Explain Core",
    ...over,
  };
}
const snapshot = (over: Partial<FeatureMapSnapshot> = {}): FeatureMapSnapshot => ({
  state: "ready",
  reason: null,
  checkedAt: "2026-10-10T00:00:00.000Z",
  commit: "abc1234",
  scanned: 10,
  truncated: false,
  features: [feature()],
  rules: [],
  buildPrompt: "Build",
  ...over,
});

describe("parseFeatureMapSnapshot", () => {
  it("accepts a well-formed snapshot", () => {
    expect(parseFeatureMapSnapshot(snapshot())).toEqual(snapshot());
  });

  it("rejects bad shapes and duplicate ids", () => {
    expect(parseFeatureMapSnapshot(null)).toBeNull();
    expect(parseFeatureMapSnapshot({ ...snapshot(), state: "odd" })).toBeNull();
    expect(parseFeatureMapSnapshot(snapshot({ features: [feature(), feature()] }))).toBeNull();
    expect(
      parseFeatureMapSnapshot(snapshot({ features: [feature({ role: "x" as never })] })),
    ).toBeNull();
    const broken = feature();
    expect(
      parseFeatureMapSnapshot(
        snapshot({
          features: [{ ...broken, actions: [{ ...broken.actions[0], weight: "high" } as never] }],
        }),
      ),
    ).toBeNull();
  });
});

describe("words", () => {
  it("leads with the worst problem, in plain words", () => {
    expect(featureStatus(feature())).toBe("1 to fix: too big");
    expect(featureStatus(feature({ actions: [] }))).toBe("looks fine");
    expect(kindVerb(feature().actions[0]!)).toBe("Split");
  });

  it("scores a box by its worst finding, from 0 to 1", () => {
    const f = feature();
    expect(problemScore(f)).toBeCloseTo(60 / 90);
    expect(problemScore(feature({ actions: [] }))).toBe(0);
    expect(sizeLine(f)).toBe("1,200 lines in 3 files");
    expect(severity(0.7)).toBe(2);
    expect(severity(0.1)).toBe(0);
  });

  it("counts the boxes that need a look", () => {
    expect(needsALook([feature(), feature({ id: "b", actions: [] })])).toBe(1);
  });
});
