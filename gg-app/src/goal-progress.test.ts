import { describe, expect, it } from "vitest";
import {
  EMPTY_TALLY,
  coordinatorAtWork,
  describeTally,
  tallyParts,
  floorPhase,
  goalWorkerPhases,
  tallyGoal,
  type WorkerPhase,
} from "./goal-progress";

const seen = (...phases: Array<[string, WorkerPhase]>) =>
  phases.map(([key, phase]) => ({ key, phase }));

describe("tallyGoal", () => {
  it("counts who's working now, and every task as it finishes or fails", () => {
    let tally = tallyGoal(EMPTY_TALLY, seen(["a", "working"], ["b", "working"], ["c", "working"]));
    expect([tally.working, tally.done, tally.failed]).toEqual([3, 0, 0]);
    tally = tallyGoal(tally, seen(["a", "done"], ["b", "working"], ["c", "failed"]));
    expect([tally.working, tally.done, tally.failed]).toEqual([1, 1, 1]);
    expect(describeTally(tally, "running")).toBe("1 working · 1 done · 1 failed");
  });

  it("keeps a finished task counted when its worker takes a follow-up, and counts that one too", () => {
    let tally = tallyGoal(EMPTY_TALLY, seen(["a", "working"]));
    tally = tallyGoal(tally, seen(["a", "done"]));
    tally = tallyGoal(tally, seen(["a", "working"]));
    expect([tally.working, tally.done]).toEqual([1, 1]);
    tally = tallyGoal(tally, seen(["a", "done"]));
    expect([tally.working, tally.done]).toEqual([0, 2]);
  });

  it("counts workers already finished when first seen (a resumed window)", () => {
    const tally = tallyGoal(EMPTY_TALLY, seen(["a", "done"], ["b", "done"], ["c", "working"]));
    expect([tally.working, tally.done]).toEqual([1, 2]);
  });

  it("counts unloaded tasks once even after a page and a live worker update", () => {
    const earlier = seen(["a", "done"], ["b", "failed"], ["c", "working"]);
    const initial = tallyGoal(EMPTY_TALLY, goalWorkerPhases([], earlier));
    expect(initial).toMatchObject({ working: 1, done: 1, failed: 1 });
    const agents = ["a", "c"].map((toolCallId) => ({
      toolCallId,
      status: "done" as const,
      activities: [],
      toolUseCount: 0,
    }));
    const loaded = goalWorkerPhases([{ id: -2, agents }], earlier);
    expect(tallyGoal(initial, loaded)).toMatchObject({ working: 0, done: 2, failed: 1 });
  });

  it("returns the same tally when nothing changed", () => {
    const tally = tallyGoal(EMPTY_TALLY, seen(["a", "working"]));
    expect(tallyGoal(tally, seen(["a", "working"]))).toBe(tally);
  });

  it("counts GG Goals as working only while it does hands-on work itself", () => {
    // Hybrid: GG Goals edits and runs commands itself; the header shouldn't
    // read "0 working" while it does.
    expect(coordinatorAtWork([{ name: "edit", status: "running" }])).toBe(true);
    expect(coordinatorAtWork([{ name: "bash", status: "running" }])).toBe(true);
    expect(coordinatorAtWork([{ name: "edit", status: "done" }])).toBe(false);
    expect(coordinatorAtWork([{ name: "wait_agent", status: "running" }])).toBe(false);
    expect(coordinatorAtWork([{ name: "read", status: "running" }])).toBe(false);
  });

  it("reads a floor worker's status: idle is a finished task, interrupted a failed one", () => {
    expect(floorPhase("running")).toBe("working");
    expect(floorPhase("idle")).toBe("done");
    expect(floorPhase("done")).toBe("done");
    expect(floorPhase("error")).toBe("failed");
    expect(floorPhase("interrupted")).toBe("failed");
  });
});

describe("tally readout", () => {
  it("leaves out counts at zero, and names the state when the counts don't", () => {
    const done = tallyGoal(EMPTY_TALLY, seen(["a", "done"], ["b", "done"]));
    expect(describeTally(done, "stopped")).toBe("2 done");
    expect(describeTally(done, "running")).toBe("Working · 2 done");
    expect(describeTally(done, "paused")).toBe("Paused · 2 done");
    expect(describeTally(EMPTY_TALLY, "stopped")).toBe("Ready");
    const busy = tallyGoal(EMPTY_TALLY, seen(["a", "working"]));
    expect(tallyParts(busy, "running")).toEqual({ lead: null, counts: [[1, "working"]] });
  });
});
