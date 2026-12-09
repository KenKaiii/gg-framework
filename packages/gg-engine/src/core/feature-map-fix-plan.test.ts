import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type {
  FeatureMapAction,
  FeatureMapFeature,
  FeatureMapKind,
  FeatureMapSnapshot,
} from "@kenkaiiii/gg-protocol";
import { describe, expect, it } from "vitest";
import {
  FIX_GROUP_MAX,
  FIX_PHASE,
  FIX_PROMPT_MAX,
  fixCommitMessage,
  fixGroupPrompt,
  fixPhaseCounts,
  fixRetryPrompt,
  fixStepCap,
  nextFixGroup,
  parseSetAside,
  planFixQueue,
} from "./feature-map-fix-plan.js";

function act(
  kind: FeatureMapKind,
  id: string,
  weight = 50,
  files: string[] = [`src/${id}.ts`],
): FeatureMapAction {
  return {
    id: `${kind}:${id}`,
    kind,
    weight,
    subject: `${id}.ts`,
    label: `Fix ${kind} in ${id}`,
    why: "because",
    ask: `Please fix ${kind} in ${id}.`,
    files,
    rule: null,
  };
}

function feature(
  id: string,
  actions: FeatureMapAction[],
  role: FeatureMapFeature["role"] = "feature",
  paths: string[] = [],
): FeatureMapFeature {
  return {
    id,
    name: id,
    area: "Work",
    say: "",
    role,
    files: 1,
    lines: 1,
    maxBranches: 1,
    tested: 0,
    testable: 1,
    oldestChange: null,
    paths,
    links: [],
    actions,
    explain: "",
  };
}

function snap(features: FeatureMapFeature[]): FeatureMapSnapshot {
  return {
    state: "ready",
    reason: null,
    checkedAt: "2026-01-01T00:00:00.000Z",
    commit: null,
    scanned: 1,
    truncated: false,
    features,
    rules: [],
    buildPrompt: "",
  };
}

const ids = (s: FeatureMapSnapshot, settled = new Set<string>()): string[][] =>
  planFixQueue(s, settled).groups.map((g) => g.findings.map((f) => f.actionId));

describe("FIX_PHASE", () => {
  it("maps every kind in the protocol union", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../../../gg-protocol/src/feature-map.ts", import.meta.url)),
      "utf8",
    );
    const union = /export type FeatureMapKind =([^;]+);/.exec(src)?.[1] ?? "";
    const kinds = [...union.matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]).sort();
    expect(kinds.length).toBeGreaterThan(20);
    expect(Object.keys(FIX_PHASE).sort()).toEqual(kinds);
  });
});

describe("planFixQueue", () => {
  it("leaves findings no check runs on for the user, and the gate waits on what's left", () => {
    const s = snap([
      feature("a", [
        act("errors", "swift", 90, ["Sources/App.swift"]),
        act("errors", "ts", 50, ["src/a.ts"]),
        act("split", "big", 40, ["Sources/Big.swift"]),
        act("todo", "t", 10, ["src/a.ts"]),
      ]),
    ]);
    const checked = (f: { files: readonly string[] }): boolean =>
      f.files.every((x) => x.endsWith(".ts"));
    const plan = planFixQueue(s, new Set(), checked);
    expect(plan.groups.map((g) => g.id)).toEqual(["errors:ts"]);
    expect(plan.needsYou.map((f) => f.actionId)).toEqual(["errors:swift", "split:big", "todo:t"]);
    // Uncovered restructuring never reaches the gate: the run just ends.
    expect(nextFixGroup(s, new Set(["errors:ts"]), false, checked)).toEqual({ kind: "done" });
    expect(nextFixGroup(s, new Set(["errors:ts", "errors:swift"]), false).kind).toBe("gate");
  });

  it("runs phase by phase", () => {
    const s = snap([
      feature("a", [
        act("split", "s", 90),
        act("copied", "c", 90),
        act("errors", "e", 10),
        act("untested", "t", 10),
        act("unused", "u", 1),
      ]),
    ]);
    expect(planFixQueue(s).groups.map((g) => g.phase)).toEqual([
      "clear",
      "safety",
      "correct",
      "consolidate",
      "restructure",
    ]);
  });

  it("orders by weight, puts shared files last and breaks ties on id", () => {
    const s = snap([
      feature("a", [act("errors", "b", 50), act("errors", "a", 50), act("errors", "heavy", 90)]),
      feature("hub", [act("errors", "hubby", 99, ["src/App.tsx"])], "hub", ["src/App.tsx"]),
      feature("c", [act("race", "onhub", 99, ["src/App.tsx"])]),
    ]);
    expect(ids(s).flat()).toEqual([
      "errors:heavy",
      "errors:a",
      "errors:b",
      "errors:hubby",
      "race:onhub",
    ]);
  });

  it("deduplicates by action id, keeping the feature's copy over the hub's", () => {
    const shared = act("copied", "x", 60, ["src/x.ts"]);
    const s = snap([
      feature("hub", [shared], "hub", ["src/App.tsx"]),
      feature("a", [shared]),
      feature("b", [shared]),
    ]);
    const plan = planFixQueue(s);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]?.findings[0]?.featureId).toBe("a");
  });

  it("batches small kinds that share a feature or files, up to the cap", () => {
    const many = Array.from({ length: 7 }, (_, i) => act("unused", `u${i}`, 10));
    const s = snap([
      feature("a", many),
      feature("b", [act("inline", "i", 10, ["src/u0.ts"]), act("unused", "lone", 10)]),
    ]);
    const groups = planFixQueue(s).groups;
    expect(groups.every((g) => g.findings.length <= FIX_GROUP_MAX)).toBe(true);
    expect(groups.map((g) => g.findings.map((f) => f.actionId))).toEqual([
      ["unused:lone"],
      ["unused:u0", "unused:u1", "unused:u2", "unused:u3", "unused:u4"],
      ["unused:u5", "unused:u6"],
      ["inline:i"],
    ]);
    // `inline` (consolidate) never joins the clear-out batch.
    expect(groups.find((g) => g.findings.some((f) => f.kind === "inline"))?.findings).toHaveLength(
      1,
    );
    expect(groups.flatMap((g) => g.findings).length).toBe(9);
    for (const g of groups) expect(new Set(g.findings.map((f) => FIX_PHASE[f.kind])).size).toBe(1);
  });

  it("runs big kinds alone", () => {
    const s = snap([feature("a", [act("copied", "a", 50), act("copied", "b", 50, ["src/a.ts"])])]);
    expect(ids(s)).toEqual([["copied:a"], ["copied:b"]]);
    expect(planFixQueue(s).groups[0]?.title).toBe("Fix copied in a");
  });

  it("adds tests first for files later phases will change", () => {
    const s = snap([
      feature("a", [
        act("untested", "plain", 90),
        act("untested", "guarded", 10, ["src/target.ts"]),
        act("complex", "c", 50, ["src/target.ts"]),
      ]),
    ]);
    expect(ids(s).flat().slice(0, 2)).toEqual(["untested:guarded", "untested:plain"]);
  });

  it("lists needs-you kinds instead of queueing them", () => {
    const s = snap([
      feature("a", [act("todo", "t", 10), act("prompt", "p", 40), act("heavydep", "h", 30)]),
    ]);
    const plan = planFixQueue(s);
    expect(plan.groups).toEqual([]);
    expect(plan.needsYou.map((f) => f.actionId)).toEqual(["prompt:p", "heavydep:h", "todo:t"]);
    expect(nextFixGroup(s, new Set(), true)).toEqual({ kind: "done" });
  });

  it("is empty on an empty or unready map", () => {
    expect(planFixQueue(snap([])).groups).toEqual([]);
    expect(planFixQueue({ ...snap([feature("a", [act("errors", "e")])]), state: "none" })).toEqual({
      groups: [],
      needsYou: [],
    });
  });

  it("re-plans from each fresh map: fixed ones drop, new ones join their phase, set-asides stay out", () => {
    const before = snap([
      feature("a", [act("unused", "u"), act("errors", "e"), act("split", "s")]),
    ]);
    expect(ids(before).flat()).toEqual(["unused:u", "errors:e", "split:s"]);
    const after = snap([
      feature("a", [act("errors", "e"), act("race", "new", 99), act("split", "s")]),
    ]);
    expect(ids(after).flat()).toEqual(["race:new", "errors:e", "split:s"]);
    expect(ids(after, new Set(["race:new"])).flat()).toEqual(["errors:e", "split:s"]);
  });

  it("counts findings per phase", () => {
    const s = snap([feature("a", [act("unused", "a"), act("unused", "b"), act("split", "s")])]);
    expect(fixPhaseCounts(planFixQueue(s))).toEqual({
      clear: 2,
      safety: 0,
      correct: 0,
      consolidate: 0,
      restructure: 1,
    });
  });
});

describe("nextFixGroup", () => {
  it("waits at the restructure gate until confirmed", () => {
    const s = snap([feature("a", [act("split", "s")])]);
    expect(nextFixGroup(s, new Set(), false).kind).toBe("gate");
    expect(nextFixGroup(s, new Set(), true).kind).toBe("fix");
    expect(nextFixGroup(s, new Set(["split:s"]), false).kind).toBe("done");
  });
});

describe("fixStepCap", () => {
  it("is three steps per starting finding", () => {
    expect(fixStepCap(41)).toBe(123);
    expect(fixStepCap(0)).toBe(3);
  });
});

describe("fixGroupPrompt", () => {
  it("holds every ask and the rules", () => {
    const s = snap([feature("a", [act("unused", "a"), act("unused", "b")])]);
    const group = planFixQueue(s).groups[0]!;
    const p = fixGroupPrompt(group);
    expect(p).toContain("Please fix unused in a.");
    expect(p).toContain("Please fix unused in b.");
    expect(p).toMatch(/Don't commit, don't create or switch branches, and don't push/);
    expect(p).toMatch(/SET_ASIDE: <the reason, in one short sentence/);
  });

  it("caps its length but keeps the rules", () => {
    const huge = { ...act("errors", "big"), ask: "x".repeat(50_000) };
    const many = Array.from({ length: 5 }, (_, i) => ({
      ...act("unused", `u${i}`),
      ask: "y".repeat(9_000),
    }));
    for (const s of [snap([feature("a", [huge])]), snap([feature("a", many)])]) {
      const p = fixGroupPrompt(planFixQueue(s).groups[0]!);
      expect(p.length).toBeLessThanOrEqual(FIX_PROMPT_MAX);
      expect(p).toMatch(/SET_ASIDE/);
    }
  });

  it("the retry prompt carries the failing output", () => {
    expect(fixRetryPrompt("pnpm test", "1 failed")).toMatch(/`pnpm test`[\s\S]*1 failed/);
  });
});

describe("parseSetAside", () => {
  it("reads the reason", () => {
    expect(parseSetAside("SET_ASIDE: needs a product call")).toBe("needs a product call");
    expect(parseSetAside("I looked.\n\n**SET_ASIDE: much bigger than described**\nBye")).toBe(
      "much bigger than described",
    );
    expect(parseSetAside("SET_ASIDE:")).toMatch(/without saying why/);
    expect(parseSetAside("All fixed, checks pass.")).toBeNull();
    expect(parseSetAside("I won't reply SET_ASIDE: here")).toBeNull();
  });

  it("cuts a long reason at a word break", () => {
    const reason = parseSetAside(`SET_ASIDE: ${"removing it cascades, ".repeat(30)}`) ?? "";
    expect(reason.length).toBeLessThanOrEqual(300);
    expect(reason).toMatch(/cascades, removing it…$/);
  });
});

describe("fixCommitMessage", () => {
  it("has a single deterministic subject line of at most 72 characters", () => {
    const long = { ...act("errors", "e"), label: `Handle the error\nin ${"z".repeat(100)}` };
    const group = planFixQueue(snap([feature("a", [long])])).groups[0]!;
    const msg = fixCommitMessage(group);
    const [subject, blank] = msg.split("\n");
    expect(subject!.length).toBeLessThanOrEqual(72);
    expect(subject).not.toMatch(/\n/);
    expect(blank).toBe("");
    expect(fixCommitMessage(group)).toBe(msg);
    expect(msg).toMatch(/Fix all, correctness:/);
  });
});
