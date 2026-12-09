// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bridgeDips, PERCH_SIZE, PerchedCritters, perchRow } from "./PerchedCritters";

const motion = vi.hoisted(() => ({ on: false }));
vi.mock("./studio-ticker", () => ({ studioMotionAllowed: () => motion.on }));
vi.mock("./window-motion", () => ({
  readMotionLevel: () => (motion.on ? "full" : "still"),
  subscribeMotion: () => () => {},
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  motion.on = false;
});

function phrase(text: string, w = 100, h = 30): React.RefObject<HTMLPreElement | null> {
  const pre = document.createElement("pre");
  pre.textContent = text;
  Object.defineProperty(pre, "offsetWidth", { value: w });
  Object.defineProperty(pre, "offsetHeight", { value: h });
  const ref = createRef<HTMLPreElement>();
  (ref as { current: HTMLPreElement | null }).current = pre;
  return ref;
}
const yOf = (el: HTMLElement | undefined): number =>
  Number(/translate\([^,]+, (-?[\d.]+)px\)/.exec(el?.style.transform ?? "")?.[1]);

describe("perchRow", () => {
  const rows = ["   ▓▓  ", "  ███  ", "░ ███ ·", "███████"];

  it("finds the highest solid glyph under a critter's feet", () => {
    expect(perchRow(rows, 3, 4)).toBe(0);
    expect(perchRow(rows, 2, 2)).toBe(1);
    expect(perchRow(rows, 0, 1)).toBe(2);
  });

  it("lets dust and gaps give way, and reports no letter as the row count", () => {
    expect(perchRow(["  ", ".·"], 0, 1)).toBe(2);
    expect(perchRow(["  ", "░·"], 0, 1)).toBe(1);
    expect(perchRow(rows, 9, 12)).toBe(4);
  });
});

describe("PerchedCritters", () => {
  it("stands each critter on the letters, still when motion is held", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const pre = document.createElement("pre");
    pre.textContent = "          \n  ██████  \n  ██████  ";
    Object.defineProperty(pre, "offsetWidth", { value: 100 });
    Object.defineProperty(pre, "offsetHeight", { value: 30 });
    const ref = createRef<HTMLPreElement>();
    (ref as { current: HTMLPreElement | null }).current = pre;
    const { container } = render(
      <PerchedCritters critters={["fox", "owl"]} wordsRef={ref} cols={10} still />,
    );
    const perches = [...container.querySelectorAll<HTMLElement>(".perch")];
    expect(perches).toHaveLength(2);
    // Over the letters (row 1, 10px rows): feet on y = 10.
    expect(perches[0]?.style.transform).toContain(`, ${10 - PERCH_SIZE}px)`);
    expect(raf).not.toHaveBeenCalled();
  });
});

describe("bridgeDips", () => {
  it("bridges a dip no wider than the span at its lower rim, and leaves wide ones", () => {
    expect(bridgeDips([1, 4, 4, 2], 3)).toEqual([1, 2, 2, 2]);
    expect(bridgeDips([1, 4, 4, 4, 4, 1], 2)).toEqual([1, 4, 4, 4, 4, 1]);
    expect(bridgeDips([4, 4, 1], 3)).toEqual([4, 4, 1]);
  });
});

describe("PerchedCritters walking", () => {
  it("keeps its walkers when the parent re-renders with an equal list", () => {
    const ref = phrase("          \n  ██████  \n  ██████  ");
    const { container, rerender } = render(
      <PerchedCritters critters={["fox", "owl"]} wordsRef={ref} cols={10} still />,
    );
    const perch = container.querySelector<HTMLElement>(".perch");
    if (perch) perch.style.transform = "translate(42px, 7px)";
    rerender(<PerchedCritters critters={["fox", "owl"]} wordsRef={ref} cols={10} still />);
    expect(perch?.style.transform).toBe("translate(42px, 7px)");
  });

  it("drops to the ground in one fall when its letter wears away, not onto the debris", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    motion.on = true;
    let frame: FrameRequestCallback | null = null;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frame = cb;
      return 1;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const ref = phrase("██████████\n██████████\n          ");
    const { container } = render(
      <PerchedCritters critters={["fox"]} wordsRef={ref} cols={10} still={false} />,
    );
    const perch = container.querySelector<HTMLElement>(".perch") ?? undefined;
    const run = (from: number, to: number): number[] => {
      const ys: number[] = [];
      for (let ms = from; ms <= to; ms += 16) {
        (frame as FrameRequestCallback | null)?.(ms);
        ys.push(yOf(perch));
      }
      return ys;
    };
    run(0, 100);
    expect(yOf(perch)).toBe(0 - PERCH_SIZE);
    // The top row wears away; the row under it is still there for a moment.
    if (ref.current) ref.current.textContent = "          \n██████████\n          ";
    const ys = run(116, 500);
    expect(ys[ys.length - 1]).toBe(30 - PERCH_SIZE);
    expect(ys.slice(0, -1).filter((y) => y === 10 - PERCH_SIZE)).toEqual([]);
  });
});
