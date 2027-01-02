// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FoldGroup } from "./FoldGroup";
import { FOLD_END, foldPlan, nextPhase } from "./sidebar-fold";

interface FakeAnimation {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
  cancel: () => void;
  cancelled: boolean;
}

function fakeAnimate(): FakeAnimation[] {
  const made: FakeAnimation[] = [];
  HTMLElement.prototype.animate = function (keyframes, options) {
    const a: FakeAnimation = {
      keyframes: keyframes as Keyframe[],
      options: options as KeyframeAnimationOptions,
      onfinish: null,
      cancelled: false,
      cancel() {
        a.cancelled = true;
      },
    };
    made.push(a);
    return a as unknown as Animation;
  };
  return made;
}

afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});

const finish = (all: FakeAnimation[]): void =>
  act(() => {
    for (const a of all.filter((x) => !x.cancelled)) a.onfinish?.();
  });

describe("fold timing", () => {
  it("fades rows out before the height closes, and opens the height before they fade in", () => {
    const close = foldPlan("close", { height: 120, opacity: 1 }, 120);
    expect(close.opacity).toEqual({ from: 1, to: 0, duration: 90, delay: 0 });
    expect(close.height).toEqual({ from: 120, to: 0, duration: 240, delay: 90 });
    const open = foldPlan("open", { height: 0, opacity: 0 }, 120);
    expect(open.height).toEqual({ from: 0, to: 120, duration: 260, delay: 0 });
    expect(open.opacity).toEqual({ from: 0, to: 1, duration: 180, delay: 140 });
  });

  it("reverses from what is shown, for the distance left", () => {
    const open = foldPlan("open", { height: 60, opacity: 0.5 }, 120);
    expect(open.height).toEqual({ from: 60, to: 120, duration: 130, delay: 0 });
    expect(open.opacity).toEqual({ from: 0.5, to: 1, duration: 90, delay: 0 });
  });

  it("folds at once without motion", () => {
    expect(nextPhase("open", false, false)).toBe("closed");
    expect(nextPhase("closed", true, false)).toBe("open");
    expect(nextPhase("closing", true, true)).toBe("opening");
  });
});

describe("FoldGroup", () => {
  it("shows or hides at once without Web Animations", () => {
    const { rerender } = render(
      <FoldGroup open id="g">
        <span>row</span>
      </FoldGroup>,
    );
    expect(screen.getByText("row")).toBeTruthy();
    rerender(
      <FoldGroup open={false} id="g">
        <span>row</span>
      </FoldGroup>,
    );
    expect(screen.queryByText("row")).toBeNull();
  });

  it("keeps shutting rows mounted and inert until the fold ends, then says so", () => {
    const made = fakeAnimate();
    const ends = vi.fn();
    document.addEventListener(FOLD_END, ends);
    const { rerender } = render(
      <FoldGroup open id="g">
        <span>row</span>
      </FoldGroup>,
    );
    rerender(
      <FoldGroup open={false} id="g">
        <span>row</span>
      </FoldGroup>,
    );
    const group = document.getElementById("g")!;
    expect(group.dataset.folding).toBe("closing");
    expect(group.hasAttribute("inert")).toBe(true);
    expect(made.map((a) => a.options.delay)).toEqual([90, 0]);
    finish(made);
    expect(ends).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("row")).toBeNull();
    document.removeEventListener(FOLD_END, ends);
  });

  it("mounts first when opening, then drops its motion once open", () => {
    const made = fakeAnimate();
    const ends = vi.fn();
    document.addEventListener(FOLD_END, ends);
    const { rerender } = render(
      <FoldGroup open={false} id="g">
        <span>row</span>
      </FoldGroup>,
    );
    rerender(
      <FoldGroup open id="g">
        <span>row</span>
      </FoldGroup>,
    );
    const group = document.getElementById("g")!;
    expect(group.dataset.folding).toBe("opening");
    expect(group.hasAttribute("inert")).toBe(false);
    finish(made);
    expect(group.dataset.folding).toBeUndefined();
    expect(made.every((a) => a.cancelled)).toBe(true);
    expect(ends).toHaveBeenCalledTimes(1);
    document.removeEventListener(FOLD_END, ends);
  });

  // Regression: rows under an opening project stopped short by its last row's gap, then dropped it.
  it("ends on the room the group takes at rest, gaps included", () => {
    const made = fakeAnimate();
    // 60px of rows, and 4px more when the box holds their last margin.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.style.display === "flow-root" ? 64 : 60;
    });
    const list = (open: boolean): React.ReactElement => (
      <div>
        <h2 style={{ marginBottom: 6 }}>Pinned</h2>
        <FoldGroup open={open} id="g">
          <span>row</span>
        </FoldGroup>
      </div>
    );
    const { rerender } = render(list(false));
    rerender(list(true));
    const shut = { height: "0px", marginTop: "-6px", marginBottom: "0px" };
    const open = { height: "60px", marginTop: "0px", marginBottom: "4px" };
    expect(made[0].keyframes).toMatchObject([shut, open]);
    expect(document.getElementById("g")?.style.display).toBe("");
    finish(made);
    made.length = 0;
    rerender(list(false));
    expect(made[0].keyframes).toMatchObject([open, shut]);
    vi.restoreAllMocks();
  });

  it("turns back mid-fold from where it is, without finishing the first", () => {
    const made = fakeAnimate();
    const props = { id: "g", children: <span>row</span> };
    const { rerender } = render(<FoldGroup open {...props} />);
    rerender(<FoldGroup open={false} {...props} />);
    const closing = [...made];
    rerender(<FoldGroup open {...props} />);
    expect(closing.every((a) => a.cancelled)).toBe(true);
    expect(document.getElementById("g")?.dataset.folding).toBe("opening");
    // The first fold's late finish changes nothing.
    act(() => closing.forEach((a) => a.onfinish?.()));
    expect(screen.getByText("row")).toBeTruthy();
  });
});
