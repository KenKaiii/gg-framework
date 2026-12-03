// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ticks = vi.hoisted(() => ({ subscribe: vi.fn(() => () => {}) }));
vi.mock("./studio-ticker", () => ({
  subscribeTick: ticks.subscribe,
  studioMotionAllowed: () => true,
}));

import { CritterMark } from "./CritterMark";
import { StatusGlyph } from "./StatusGlyph";

const ctx = {
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  beginPath: vi.fn(),
  arc: vi.fn(),
  stroke: vi.fn(),
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 1,
  lineCap: "butt",
};

beforeEach(() => {
  ticks.subscribe.mockClear();
  ctx.fillRect.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CritterMark", () => {
  it("draws the silhouette and stands still while its project is idle", () => {
    const { container } = render(<CritterMark critter="fox" size={18} walking={false} />);
    const cv = container.querySelector("canvas");
    expect(cv?.getAttribute("aria-hidden")).toBe("true");
    expect(cv?.hasAttribute("data-walk")).toBe(false);
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ticks.subscribe).not.toHaveBeenCalled();
  });

  it("walks only while working, and stops when work ends", () => {
    const stop = vi.fn();
    ticks.subscribe.mockReturnValueOnce(stop);
    const { container, rerender } = render(<CritterMark critter="owl" size={18} walking />);
    expect(container.querySelector("canvas")?.hasAttribute("data-walk")).toBe(true);
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
    rerender(<CritterMark critter="owl" size={18} walking={false} />);
    expect(stop).toHaveBeenCalled();
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
  });

  it("is an image when labelled", () => {
    const { getByRole } = render(
      <CritterMark critter="crab" size={18} walking={false} label="rusty-parser" />,
    );
    expect(getByRole("img").getAttribute("aria-label")).toBe("rusty-parser");
  });
});

describe("StatusGlyph", () => {
  it.each([
    ["ask", "?"],
    ["idle", ""],
  ] as const)("shows %s as %s", (status, ch) => {
    const { container } = render(<StatusGlyph status={status} />);
    expect(container.querySelector(".g")?.textContent).toBe(ch);
    expect(container.querySelector("canvas")).toBeNull();
    expect(ticks.subscribe).not.toHaveBeenCalled();
  });

  it("draws done as a wide pixel check, not the tall ✓ glyph", () => {
    const { container } = render(<StatusGlyph status="ok" />);
    const check = container.querySelector(".g svg.pixel-check");
    expect(check).not.toBeNull();
    expect(Number(check?.getAttribute("width"))).toBeGreaterThan(
      Number(check?.getAttribute("height")),
    );
    expect(container.querySelector(".g")?.textContent).toBe("");
  });

  // Regression: × was a text glyph, off the check's line and size.
  it.each(["bad", "stop"] as const)("draws %s as a pixel × as tall as the check", (status) => {
    const { container } = render(<StatusGlyph status={status} />);
    const cross = container.querySelector(".g svg.pixel-cross");
    expect(cross?.getAttribute("height")).toBe(
      render(<StatusGlyph status="ok" />)
        .container.querySelector("svg.pixel-check")
        ?.getAttribute("height"),
    );
    expect(container.querySelector(".g")?.textContent).toBe("");
  });

  it("turns a dashed ring while working", () => {
    const { container } = render(<StatusGlyph status="run" />);
    expect(container.querySelector("canvas.ring")).not.toBeNull();
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
  });

  it("speaks the state when labelled", () => {
    const { container } = render(<StatusGlyph status="ask" label />);
    expect(container.querySelector(".sr-only")?.textContent).toBe("Needs you");
  });
});

describe("StatusGlyph changes", () => {
  it("crossfades a change: the old mark fades out beside the new one, then goes", () => {
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(<StatusGlyph status="ok" />);
      expect(container.querySelector(".g-out")).toBeNull();
      rerender(<StatusGlyph status="ask" />);
      expect(container.querySelector(".g-out svg.pixel-check")).not.toBeNull();
      expect(container.querySelector(".g-in")?.textContent).toBe("?");
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(container.querySelector(".g-out")).toBeNull();
      expect(container.querySelector(".g")?.textContent).toBe("?");
    } finally {
      vi.useRealTimers();
    }
  });
});
