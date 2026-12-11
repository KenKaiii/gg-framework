import { describe, expect, it } from "vitest";
import type { BackgroundTask } from "./agent";
import { planKey, runningHelpers, waitingItems } from "./waiting-items";
import type { Item } from "./transcript-item";

const task = (id: string, exitCode: number | null): BackgroundTask => ({
  id,
  pid: 1,
  command: `run ${id}`,
  startedAt: 0,
  exitCode,
});
const none = new Set<string>();

describe("waitingItems", () => {
  it("is empty when nothing is going", () => {
    const w = waitingItems({ plan: null, tasks: [], helpers: [], dismissed: none });
    expect(w.empty).toBe(true);
    expect(w.summary).toBe("");
  });

  it("marks plan steps done, current and upcoming, with plain titles", () => {
    const w = waitingItems({
      plan: { total: 3, done: new Set([1]), steps: ["**Engine** work", "`App` wiring"] },
      tasks: [],
      helpers: [],
      dismissed: none,
    });
    expect(w.plan?.steps).toEqual([
      { n: 1, title: "Engine work", state: "done" },
      { n: 2, title: "App wiring", state: "current" },
      { n: 3, title: "Step 3", state: "upcoming" },
    ]);
    expect(w.summary).toBe("Plan 2 of 3");
  });

  it("says all done, and hides that once dismissed for this plan only", () => {
    const plan = { total: 1, done: new Set([1]), steps: ["Ship"] };
    const shown = waitingItems({ plan, tasks: [], helpers: [], dismissed: none });
    expect(shown.plan?.complete).toBe(true);
    expect(shown.summary).toBe("Plan all done");
    const hidden = waitingItems({
      plan,
      tasks: [],
      helpers: [],
      dismissed: new Set([planKey(1, ["Ship"])]),
    });
    expect(hidden.plan).toBeNull();
    expect(hidden.empty).toBe(true);
  });

  it("counts running, finished, helpers and failed processes", () => {
    const w = waitingItems({
      plan: { total: 7, done: new Set([1, 2]), steps: [] },
      tasks: [task("a", null), task("b", null), task("c", 0), task("d", 1), task("e", 2)],
      helpers: [{ id: "h", name: "scout", step: "Reading app.ts" }],
      dismissed: new Set(["e"]),
    });
    expect(w.running.map((t) => t.id)).toEqual(["a", "b"]);
    expect(w.finished.map((t) => t.id)).toEqual(["c"]);
    expect(w.alerts.map((t) => t.id)).toEqual(["d"]);
    expect(w.summary).toBe("Plan 3 of 7 · 2 running · 1 helper · 1 stopped");
  });

  it("drops finished processes once nothing is running", () => {
    const w = waitingItems({ plan: null, tasks: [task("c", 0)], helpers: [], dismissed: none });
    expect(w.finished).toEqual([]);
    expect(w.empty).toBe(true);
  });
});

describe("runningHelpers", () => {
  it("lists only running helpers, with their latest step", () => {
    const items = [
      {
        kind: "subagent_group",
        id: 1,
        agents: [
          {
            toolCallId: "t1",
            agentName: "scout",
            status: "running",
            activities: ["Reading a.ts", "Searching"],
            toolUseCount: 2,
          },
          { toolCallId: "t2", status: "done", activities: [], toolUseCount: 0 },
          { toolCallId: "t3", status: "starting", activities: [], toolUseCount: 0 },
        ],
      },
      {
        kind: "subagent_group",
        id: 2,
        aborted: true,
        agents: [{ toolCallId: "t4", status: "running", activities: [], toolUseCount: 0 }],
      },
    ] as Item[];
    expect(runningHelpers(items)).toEqual([
      { id: "t1", name: "scout", step: "Searching" },
      { id: "t3", name: "Agent 3", step: null },
    ]);
  });
});
