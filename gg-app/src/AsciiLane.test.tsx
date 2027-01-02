// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AsciiLane,
  LANE_FRAME_MS,
  laneSize,
  stepWalkers,
  syncWalkers,
  walkerHeat,
} from "./AsciiLane";
import type { CritterGroup, FloorAgent } from "./floor-agents";
import type { SubAgentLine } from "./SubAgentFeed";

const line = (id: string, status: SubAgentLine["status"]): SubAgentLine =>
  ({
    toolCallId: id,
    agentName: "owl",
    description: "Read the cart",
    status,
    activities: ["Reading src/checkout/Cart.tsx"],
    tokenUsage: { input: 12400, output: 1600 },
    toolUseCount: 3,
  }) as unknown as SubAgentLine;
const group = (status: SubAgentLine["status"]): CritterGroup[] => [
  { id: 1, agents: [line("a", status)] },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("AsciiLane", () => {
  it("opens, beams a working critter in with its tag, and closes after it crumbles out", () => {
    const { container, rerender } = render(<AsciiLane groups={[]} />);
    const lane = container.querySelector(".lane");
    expect(lane?.classList.contains("closed")).toBe(true);
    expect(lane?.getAttribute("aria-hidden")).toBe("true");

    rerender(<AsciiLane groups={group("running")} />);
    expect(lane?.classList.contains("closed")).toBe(false);
    const walker = container.querySelector(".walker");
    expect(walker?.getAttribute("data-phase")).toBe("in");
    expect(walker?.classList.contains("away")).toBe(true);
    expect(container.querySelector(".beam")).not.toBeNull();
    expect(walker?.querySelector(".tag")?.textContent).toContain("Reading src/checkout/Cart.tsx");

    act(() => vi.advanceTimersByTime(LANE_FRAME_MS * 20));
    expect(container.querySelector(".walker")?.getAttribute("data-phase")).toBe("on");
    expect(container.querySelector(".walker")?.classList.contains("away")).toBe(false);
    expect(container.querySelector(".beam")).toBeNull();

    rerender(<AsciiLane groups={group("done")} />);
    expect(container.querySelector(".walker")?.getAttribute("data-phase")).toBe("out");
    act(() => vi.advanceTimersByTime(LANE_FRAME_MS * 20));
    expect(container.querySelector(".walker")).toBeNull();
    expect(lane?.classList.contains("closed")).toBe(true);
  });

  it("brings critters already out back without a beam (a reopened chat)", () => {
    const { container } = render(<AsciiLane groups={group("running")} />);
    expect(container.querySelector(".walker")?.getAttribute("data-phase")).toBe("on");
    expect(container.querySelector(".beam")).toBeNull();
  });
});

describe("syncWalkers", () => {
  const agent = (key: string, status: FloorAgent["status"]): FloorAgent => ({
    key,
    agentName: undefined,
    label: key,
    status,
    activity: undefined,
    tokens: null,
    durationMs: undefined,
    toolUseCount: 0,
  });

  it("staggers arrivals and gives each its own critter", () => {
    const out = syncWalkers([], [agent("a", "running"), agent("b", "running")], false);
    expect(out.map((w) => w.frame)).toEqual([0, -13]);
    expect(new Set(out.map((w) => w.critter)).size).toBe(2);
  });

  it("lets a finished critter leave, and drops it once its beam is done", () => {
    let walkers = syncWalkers([], [agent("a", "running")], true);
    walkers = syncWalkers(walkers, [agent("a", "done")], false);
    expect(walkers[0]?.phase).toBe("out");
    for (let i = 0; i < 20; i++) walkers = stepWalkers(walkers);
    expect(walkers).toEqual([]);
  });

  it("sends a critter home once its work is done, and back out on a follow-up", () => {
    let walkers = syncWalkers([], [agent("a", "running")], true);
    walkers = syncWalkers(walkers, [agent("a", "idle")], false);
    expect(walkers[0]?.phase).toBe("out");
    for (let i = 0; i < 20; i++) walkers = stepWalkers(walkers);
    expect(walkers).toEqual([]);
    expect(syncWalkers(walkers, [agent("a", "idle")], true)).toEqual([]);
    expect(syncWalkers(walkers, [agent("a", "running")], false)[0]?.phase).toBe("in");
  });

  it("with reduced motion, finished critters just go", () => {
    const walkers = syncWalkers(
      syncWalkers([], [agent("a", "running")], true),
      [agent("a", "error")],
      true,
    );
    expect(walkers).toEqual([]);
  });
});

describe("laneSize", () => {
  it("grows the critters with the lane, within a narrow tile's and a wide window's sizes", () => {
    expect(laneSize(300)).toBe(18);
    expect(laneSize(1100)).toBeGreaterThan(18);
    expect(laneSize(4000)).toBe(28);
  });
});

describe("walkerHeat", () => {
  it("lands a critter hot, cools it as the beam goes, and warms it leaving", () => {
    expect(walkerHeat({ phase: "in", frame: 0 })).toBe(1);
    const mid = walkerHeat({ phase: "in", frame: 12 });
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(walkerHeat({ phase: "in", frame: 18 })).toBe(0);
    expect(walkerHeat({ phase: "on", frame: 0 })).toBe(0);
    expect(walkerHeat({ phase: "out", frame: 0 })).toBe(0);
    expect(walkerHeat({ phase: "out", frame: 6 })).toBe(1);
  });
});
