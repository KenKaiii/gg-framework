// @vitest-environment jsdom
import { softieContext } from "./softie-test-context";
import { useLayoutEffect } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const motion = vi.hoisted(() => ({
  allowed: true,
  smooth: vi.fn(),
  subscribe: vi.fn((_tick: (t: number) => void) => () => {}),
}));
vi.mock("./studio-ticker", () => ({
  subscribeTick: motion.subscribe,
  requestSmoothTick: motion.smooth,
  studioMotionAllowed: () => motion.allowed,
}));

import { DotCritter, moodFor } from "./DotCritter";
import type { PlayCritter } from "./agent";

const fills: string[] = [];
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
  getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
    // Every pixel covered, so the whole grid lights up.
    data: new Uint8ClampedArray(w * h * 4).fill(255),
  })),
  globalAlpha: 1,
  lineJoin: "round",
  lineWidth: 1,
  strokeStyle: "",
  set fillStyle(v: string) {
    fills.push(v);
  },
  get fillStyle() {
    return fills[fills.length - 1] ?? "";
  },
};

/** A fill that is the tint deepened into shade (each channel scaled alike), as the body's dots are. */
const shadeOf =
  (tint: string) =>
  (fill: string): boolean => {
    const t = tint.split(",").map(Number);
    const f = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(fill)?.slice(1).map(Number);
    if (!f) return false;
    const k = f[2]! / t[2]!;
    return k > 0.4 && k <= 1 && f.every((v, i) => Math.abs(v - t[i]! * k) <= 1.5);
  };

const fern: PlayCritter = { body: "round", ears: "round", eyes: "close", tint: "sky" };

beforeEach(() => {
  motion.allowed = true;
  motion.subscribe.mockClear();
  fills.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  (globalThis as { Path2D?: unknown }).Path2D = class {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DotCritter", () => {
  it("has already drawn the project icon when its parent is ready to paint", () => {
    let painted = false;
    function Title() {
      useLayoutEffect(() => {
        painted = fills.length > 0;
      }, []);
      return <DotCritter critter={fern} size={20} fill />;
    }
    render(<Title />);
    expect(painted).toBe(true);
  });

  it("paints a shaded shell in its own tint", () => {
    const { container, rerender } = render(<DotCritter critter={fern} size={46} />);
    expect(container.querySelector(".dot-critter")?.getAttribute("data-tint")).toBe("sky");
    expect(ctx.drawImage).toHaveBeenCalled();
    const shell = ctx.drawImage.mock.lastCall![0];
    expect(fills.some(shadeOf("90,169,255"))).toBe(true);
    fills.length = 0;
    rerender(<DotCritter critter={{ ...fern, tint: "butter" }} size={46} />);
    expect(ctx.drawImage.mock.lastCall![0]).not.toBe(shell);
    expect(fills.some(shadeOf("255,201,64"))).toBe(true);
    expect(fills.some(shadeOf("90,169,255"))).toBe(false);
  });

  it("animates on the shared clock, and stays still under reduced motion", () => {
    render(<DotCritter critter={fern} size={46} mood="working" />);
    expect(motion.subscribe).toHaveBeenCalledTimes(1);
    cleanup();
    motion.subscribe.mockClear();
    motion.allowed = false;
    render(<DotCritter critter={fern} size={46} mood="working" />);
    expect(motion.subscribe).not.toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
  });

  it("eases from the painted face on entry, exit and interrupted re-entry", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    vi.spyOn(Math, "random").mockReturnValue(0.23);
    const { getByRole } = render(
      <button>
        <DotCritter critter={fern} size={46} seed="fern" />
      </button>,
    );
    const row = getByRole("button");
    const tick = motion.subscribe.mock.lastCall![0];
    const sample = (ms: number) => {
      ctx.translate.mockClear();
      ctx.ellipse.mockClear();
      tick(1 + ms / 1000);
      const eye = ctx.ellipse.mock.calls.find(([x, y]) => x > 0 && y === 0);
      return { x: ctx.translate.mock.lastCall![0], height: eye?.[3] ?? 0 };
    };
    const rest = sample(0);
    const point = (x: number) => fireEvent(row, new MouseEvent("pointerenter", { clientX: x }));
    point(200);
    expect(motion.smooth).toHaveBeenCalledWith(tick);
    const first = sample(16);
    expect(first.height).toBeGreaterThan(12);
    expect(Math.abs(first.x - rest.x)).toBeLessThan(2);
    for (let ms = 32; ms < 304; ms += 16) sample(ms);
    const held = sample(304);
    expect(held.height).toBe(0);
    expect(held.x).toBeGreaterThan(9);
    fireEvent.pointerLeave(row);
    const exit = sample(320);
    expect(exit.height).toBeLessThan(4);
    expect(exit.x).toBeGreaterThan(8);
    const midway = sample(336);
    point(-200);
    expect(Math.abs(sample(352).x - midway.x)).toBeLessThan(3);
    for (let ms = 368; ms < 752; ms += 16) sample(ms);
    expect(sample(752).x).toBeLessThan(-9);
    fireEvent.pointerCancel(row);
    for (let ms = 768; ms < 1232; ms += 16) sample(ms);
    expect(sample(1232).height).toBeGreaterThan(12);
  });

  it("is decoration unless labelled", () => {
    const { container, rerender } = render(<DotCritter critter={fern} size={20} />);
    expect(container.querySelector(".dot-critter")?.getAttribute("aria-hidden")).toBe("true");
    rerender(<DotCritter critter={fern} size={20} label="Fern" />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Fern");
  });

  it("maps a captain's or coder's status to a mood", () => {
    expect(moodFor("working")).toBe("working");
    expect(moodFor("asking")).toBe("needs");
    expect(moodFor("queued")).toBe("asleep");
    expect(moodFor("idle")).toBe("idle");
  });
});

describe("DotCritter fill", () => {
  it("keeps its box but draws the art across it", () => {
    const { container } = render(<DotCritter critter={fern} size={32} fill />);
    const span = container.querySelector(".dot-critter") as HTMLElement;
    const canvas = span.querySelector("canvas") as HTMLCanvasElement;
    expect(span.style.width).toBe("32px");
    expect(parseFloat(canvas.style.width)).toBeCloseTo(45 * 1.4);
    expect(parseFloat(canvas.style.left)).toBeCloseTo((32 - 45 * 1.4) / 2);
  });
});

describe("DotCritter re-renders", () => {
  it("keeps its animation running when its parent re-renders with an equal look", () => {
    const { rerender } = render(<DotCritter critter={{ ...fern }} size={20} />);
    expect(motion.subscribe).toHaveBeenCalledTimes(1);
    // Typing re-renders the sidebar, which builds a fresh but identical look each time.
    rerender(<DotCritter critter={{ ...fern }} size={20} />);
    rerender(<DotCritter critter={{ ...fern }} size={20} />);
    expect(motion.subscribe).toHaveBeenCalledTimes(1);
  });
});
