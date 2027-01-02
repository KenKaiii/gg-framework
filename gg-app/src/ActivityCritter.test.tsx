// @vitest-environment jsdom
import { softieContext } from "./softie-test-context";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const motion = vi.hoisted(() => ({
  allowed: true,
  ticks: new Set<(t: number) => void>(),
}));
vi.mock("./studio-ticker", () => ({
  subscribeTick: (tick: (t: number) => void) => {
    motion.ticks.add(tick);
    return () => motion.ticks.delete(tick);
  },
  studioMotionAllowed: () => motion.allowed,
}));

import { ActivityCritter } from "./ActivityCritter";
import type { PlayCritter } from "./agent";

const ctx = {
  ...softieContext(),
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  translate: vi.fn(),
  scale: vi.fn(),
  beginPath: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  globalAlpha: 1,
  fillStyle: "",
};

const wren: PlayCritter = { body: "tall", ears: "antenna", eyes: "big", tint: "lilac" };
const tick = (t: number): void => motion.ticks.forEach((f) => f(t));

beforeEach(() => {
  motion.allowed = true;
  motion.ticks.clear();
  ctx.arc.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ActivityCritter", () => {
  it("is decoration, drawn with the shared Softie shell", () => {
    const { container } = render(<ActivityCritter critter={wren} size={28} activity="reading" />);
    const box = container.querySelector(".activity-critter")!;
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.getAttribute("data-activity")).toBe("reading");
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
    expect(motion.ticks.size).toBe(1);
  });

  it("keeps drawing through activity changes", () => {
    const { container, rerender } = render(
      <ActivityCritter critter={wren} size={28} activity="thinking" />,
    );
    tick(1);
    for (const a of ["editing", "running", "delegating", "done", "failed"] as const) {
      rerender(<ActivityCritter critter={wren} size={28} activity={a} fill />);
      ctx.arc.mockClear();
      tick(1.2);
      tick(1.5);
      expect(ctx.arc).toHaveBeenCalled();
    }
    expect(container.querySelector("[data-activity]")!.getAttribute("data-activity")).toBe(
      "failed",
    );
    expect(motion.ticks.size).toBe(1);
  });

  it("draws one still pose with reduced motion", () => {
    motion.allowed = false;
    const { rerender } = render(<ActivityCritter critter={wren} size={28} activity="reading" />);
    expect(motion.ticks.size).toBe(0);
    ctx.arc.mockClear();
    rerender(<ActivityCritter critter={wren} size={28} activity="needs" />);
    expect(ctx.arc).toHaveBeenCalled();
    expect(motion.ticks.size).toBe(0);
  });
});
