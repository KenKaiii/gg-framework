// @vitest-environment jsdom
import { softieContext } from "./softie-test-context";
import { act, cleanup, render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ticks = vi.hoisted(() => ({ subscribe: vi.fn(() => () => {}), moving: true }));
vi.mock("./studio-ticker", () => ({
  subscribeTick: ticks.subscribe,
  studioMotionAllowed: () => ticks.moving,
}));

import { CritterMark, dotLookFor } from "./CritterMark";
import { StatusGlyph } from "./StatusGlyph";

const ctx = {
  ...softieContext(),
  setTransform: vi.fn(),
  scale: vi.fn(),
  translate: vi.fn(),
  fill: vi.fn(),
  globalAlpha: 1,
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
  ticks.moving = true;
  ticks.subscribe.mockClear();
  ctx.fillRect.mockClear();
  ctx.arc.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CritterMark", () => {
  it("gives each critter id one fixed dot creature", () => {
    expect(dotLookFor("fox")).toEqual(dotLookFor("fox"));
    const looks = new Set(
      ["fox", "owl", "crab", "cat", "bee", "frog", "snail", "moth"].map((id) =>
        JSON.stringify(dotLookFor(id)),
      ),
    );
    expect(looks.size).toBeGreaterThan(4);
  });

  it("never wears the colour, or a near one, it is told to avoid, and keeps the rest of its look", () => {
    for (const id of ["fox", "owl", "crab", "cat", "bee", "frog", "snail", "moth"]) {
      const own = dotLookFor(id);
      const other = dotLookFor(id, own.tint);
      expect(other.tint).not.toBe(own.tint);
      expect({ ...other, tint: own.tint }).toEqual(own);
      // An unrelated colour to avoid changes nothing.
      expect(dotLookFor(id, own.tint === "rose" ? "sky" : "rose").tint).toBe(own.tint);
    }
    // Blues pass for each other side by side, so a sky captain's coder wears none of them.
    for (const id of ["fox", "owl", "crab", "cat", "bee", "frog", "snail", "moth"])
      expect(["sky", "steel", "peri"]).not.toContain(dotLookFor(id, "sky").tint);
  });

  it("draws its Softie, standing still but glinting while its project is idle", () => {
    const { container } = render(<CritterMark critter="fox" size={18} walking={false} />);
    const cv = container.querySelector("canvas");
    expect(cv?.getAttribute("aria-hidden")).toBe("true");
    expect(cv?.hasAttribute("data-walk")).toBe(false);
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.scale).toHaveBeenCalledWith(18 / 32, 18 / 32);
    // It ticks for its glint; the body only moves while walking.
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
  });

  it("walks only while working, and stops when work ends", () => {
    const stop = vi.fn();
    ticks.subscribe.mockReturnValueOnce(stop);
    const { container, rerender } = render(<CritterMark critter="owl" size={18} walking />);
    expect(container.querySelector("canvas")?.hasAttribute("data-walk")).toBe(true);
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
    rerender(<CritterMark critter="owl" size={18} walking={false} />);
    expect(stop).toHaveBeenCalled();
    expect(container.querySelector("canvas")?.hasAttribute("data-walk")).toBe(false);
  });

  it("is an image when labelled", () => {
    const { getByRole } = render(
      <CritterMark critter="crab" size={18} walking={false} label="rusty-parser" />,
    );
    expect(getByRole("img").getAttribute("aria-label")).toBe("rusty-parser");
  });
});

describe("StatusGlyph", () => {
  it("reserves a blank cell when idle", () => {
    const { container } = render(<StatusGlyph status="idle" />);
    expect(container.querySelector(".g-mark")?.childNodes).toHaveLength(0);
    expect(ticks.subscribe).not.toHaveBeenCalled();
  });

  it.each([
    ["ask", "chat-dots"],
    ["plan", "list"],
    ["limited", "warn"],
    ["ok", "checked"],
    ["bad", "cross"],
    ["stop", "stop"],
  ] as const)("shows %s with the %s icon in the same cell", (status, icon) => {
    const { container } = render(<StatusGlyph status={status} size={10} />);
    const symbol = container.querySelector(`.g svg.ui-icon[data-icon="${icon}"]`);
    expect(symbol?.getAttribute("height")).toBe("10");
    expect(symbol?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".g")?.textContent).toBe("");
    expect(container.querySelector("canvas")).toBeNull();
    expect(ticks.subscribe).not.toHaveBeenCalled();
  });

  it.each([10, 12, 14])("turns one arc on a quiet track at %ipx", (size) => {
    const { container } = render(<StatusGlyph status="run" size={size} />);
    expect(container.querySelector("canvas.ring")).not.toBeNull();
    expect(ticks.subscribe).toHaveBeenCalledTimes(1);
    const [paint] = ticks.subscribe.mock.calls[0] as unknown as [(t: number) => void];
    const at = (seconds: number) => {
      ctx.arc.mockClear();
      paint(seconds);
      expect(ctx.arc.mock.calls[0]?.slice(3, 5)).toEqual([0, 2 * Math.PI]);
      return ctx.arc.mock.calls[2]?.[3];
    };
    expect(at(0.3) - at(0)).toBeCloseTo(Math.PI / 2);
  });

  it.each(["ring", "dots", "wave"] as const)(
    "settles the %s without a ticker under reduced motion",
    (activity) => {
      ticks.moving = false;
      const { container } = render(<StatusGlyph status="run" activity={activity} label />);
      expect(container.querySelector(`canvas.${activity}`)).toBeTruthy();
      expect(ctx.arc).toHaveBeenCalled();
      expect(ticks.subscribe).not.toHaveBeenCalled();
      expect(container.querySelector(".sr-only")?.textContent).toBe("Working");
    },
  );

  // Regression: after WebKit's graphics process restarted, working rows had no ring until their status changed.
  it("keeps its ring when the graphics process restarts", () => {
    // As WebKit does: a setting goes out with the next draw, and only if it differs from the last one sent.
    const page = { lineWidth: 1, fillStyle: "" };
    let sent = { ...page };
    let gpu = { ...page };
    let shown = 0;
    const draw = (visible: () => boolean) => (): void => {
      if (page.lineWidth !== sent.lineWidth) gpu.lineWidth = page.lineWidth;
      if (page.fillStyle !== sent.fillStyle) gpu.fillStyle = page.fillStyle;
      sent = { ...page };
      if (visible()) shown++;
    };
    const webkit = Object.assign(page, {
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      clearRect: draw(() => false),
      stroke: draw(() => gpu.lineWidth > 0),
      fill: draw(() => gpu.fillStyle !== ""),
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(webkit as never);
    render(<StatusGlyph status="run" size={10} />);
    const dashes = shown;
    expect(dashes).toBeGreaterThan(0);
    const [paint] = ticks.subscribe.mock.calls[0] as unknown as [(t: number) => void];
    gpu = { lineWidth: 0, fillStyle: "" };
    shown = 0;
    paint(1);
    expect(shown).toBe(dashes);
  });

  it("draws its ring before the row is first shown", () => {
    let dashes = 0;
    ctx.fill.mockClear();
    function Row(): React.ReactElement {
      useLayoutEffect(() => {
        dashes = ctx.fill.mock.calls.length;
      }, []);
      return <StatusGlyph status="run" />;
    }
    render(<Row />);
    expect(dashes).toBeGreaterThan(0);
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
      expect(container.querySelector('.g-out svg[data-icon="checked"]')).not.toBeNull();
      expect(container.querySelector('.g-in svg[data-icon="chat-dots"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(container.querySelector(".g-out")).toBeNull();
      expect(container.querySelector('.g svg[data-icon="chat-dots"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
