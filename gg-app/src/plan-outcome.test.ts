import { describe, expect, it } from "vitest";
import { planOutcomes } from "./plan-outcome";
import type { Item } from "./transcript-item";

describe("planOutcomes", () => {
  it("gives each plan row its latest decision, up to the next plan", () => {
    const items = [
      { kind: "plan", id: 1, reason: "" },
      { kind: "plan_decision", id: 2, decision: "feedback" },
      { kind: "plan_decision", id: 3, decision: "accepted" },
      { kind: "plan", id: 4, reason: "" },
      { kind: "plan", id: 5, reason: "" },
      { kind: "plan_decision", id: 6, decision: "rejected" },
    ] as Item[];
    const out = planOutcomes(items);
    expect(out.get(1)).toBe("accepted");
    expect(out.has(4)).toBe(false);
    expect(out.get(5)).toBe("rejected");
  });

  it("marks a retained plan as approved when Autopilot starts the build", () => {
    expect(
      planOutcomes([
        { kind: "plan", id: 1, reason: "" },
        { kind: "autopilot", id: 2, phase: "plan_approved" },
      ]).get(1),
    ).toBe("accepted");
  });
});
