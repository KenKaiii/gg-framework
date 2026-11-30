// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_STAKES,
  PAYOFF_MS,
  PlanCrew,
  crewPx,
  groundGlyph,
  stakeXs,
  stepItemsIn,
} from "./PlanCrew";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PlanCrew", () => {
  it("puts one stake per step evenly over the floor, up to a cap", () => {
    const xs = stakeXs(4, 840);
    expect(xs).toHaveLength(4);
    expect(xs[0]).toBeGreaterThan(0);
    expect(xs[3]).toBeLessThan(840);
    expect(xs[1]! - xs[0]!).toBe(xs[2]! - xs[1]!);
    expect(stakeXs(0, 840)).toEqual([]);
    expect(stakeXs(40, 840)).toHaveLength(MAX_STAKES);
  });

  // Regression: the plan review's crew stayed small however wide the window was.
  it("grows its critters with the floor's width", () => {
    expect(crewPx(400)).toBe(2);
    expect(crewPx(1400)).toBe(3);
  });

  it("draws ground densest on the bottom row", () => {
    const bottom = Array.from({ length: 200 }, (_, c) => groundGlyph(c, 1));
    expect(bottom.every((ch) => ch === "▒" || ch === "▓")).toBe(true);
    expect(Array.from({ length: 200 }, (_, c) => groundGlyph(c, 0))).toContain(" ");
  });

  it("finds the plan's steps as the first list under its steps heading", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<h2>Goal</h2><ol><li>not a step</li></ol><h2>Steps</h2><p>Do these.</p><ol><li>one</li><li>two</li></ol><h2>Risks</h2><ol><li>x</li></ol>";
    expect(stepItemsIn(root).map((li) => li.textContent)).toEqual(["one", "two"]);
    expect(stepItemsIn(document.createElement("div"))).toEqual([]);
  });

  it("gives accepting the longest payoff", () => {
    expect(PAYOFF_MS.accept).toBeGreaterThan(PAYOFF_MS.reject);
  });

  it("is a hidden decoration, and survives a missing canvas", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { container } = render(
      <PlanCrew
        critters={["fox", "owl"]}
        steps={3}
        hotStep={-1}
        hover={null}
        outcome={null}
        scrollRef={createRef()}
      />,
    );
    expect(container.querySelector("canvas.plan-crew")?.getAttribute("aria-hidden")).toBe("true");
  });
});
