// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FoldGroup } from "./FoldGroup";
import { useSidebarGlide } from "./sidebar-glide";

interface Made {
  el: HTMLElement;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
}

let made: Made[] = [];
/** The closing group has reached no height (its rows go right after). */
let shut = false;
let zoom = 1;
const ROW = 30;

beforeEach(() => {
  made = [];
  shut = false;
  zoom = 1;
  HTMLElement.prototype.animate = function (this: HTMLElement, keyframes, options) {
    const a = {
      el: this,
      keyframes: keyframes as Keyframe[],
      options: (options ?? {}) as KeyframeAnimationOptions,
      onfinish: null as (() => void) | null,
      oncancel: null,
      cancel() {},
    };
    made.push(a);
    return a as unknown as Animation;
  };
  // Each glide item sits one row under the one before it; a shutting group's rows until it's shut,
  // and an opening one's not yet.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const all = [...document.querySelectorAll("[data-glide]:not([data-ghost])")].filter(
      (el) => !el.closest(shut ? "[data-folding]" : '[data-folding="opening"]'),
    );
    const i = all.indexOf(this);
    const top = this.dataset.glide ? i * ROW * zoom : 0;
    return new DOMRect(0, top, 200 * zoom, ROW * zoom);
  };
});
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});

function List({ rows, open = true }: { rows: string[]; open?: boolean }): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useSidebarGlide(ref, true);
  return (
    <div ref={ref} style={{ boxSizing: "border-box", width: 200 }}>
      <FoldGroup open={open} id="g">
        {rows
          .filter((r) => r.startsWith("in"))
          .map((r) => (
            <div key={r} data-glide={r} />
          ))}
      </FoldGroup>
      {rows
        .filter((r) => !r.startsWith("in"))
        .map((r) => (
          <div key={r} data-glide={r} />
        ))}
    </div>
  );
}

const glided = (): Made[] => made.filter((a) => a.el.dataset.glide);

describe("sidebar glide with folds and exits", () => {
  it("leaves a fold's rows to the fold: no row glides or fades", () => {
    const rows = ["in1", "in2", "a", "b"];
    const { rerender } = render(<List rows={rows} />);
    rerender(<List rows={rows} open={false} />);
    expect(glided()).toEqual([]);
    expect(made.filter((a) => a.el.hasAttribute("data-ghost"))).toEqual([]);
    // The fold ends: the list takes its new layout as is.
    shut = true;
    act(() => made.filter((a) => a.el.id === "g").forEach((a) => a.onfinish?.()));
    rerender(<List rows={[...rows]} open={false} />);
    expect(glided()).toEqual([]);
  });

  // Regression: a project folding shut as its last session moved to Recents dropped the list a row at once.
  it("still glides what else moved as a fold starts, and leaves the rest of the fold alone", () => {
    const { rerender } = render(<List rows={["in1", "a", "b"]} />);
    rerender(<List rows={["in1", "new", "a", "b"]} open={false} />);
    expect(glided().map((a) => [a.el.dataset.glide, a.keyframes[0].transform])).toEqual([
      ["a", `translateY(${-ROW}px)`],
      ["b", `translateY(${-ROW}px)`],
      ["new", undefined],
    ]);
    made = [];
    rerender(<List rows={["in1", "a", "b"]} open={false} />);
    expect(glided()).toEqual([]);
  });

  it("fades a row out first, then closes its gap", () => {
    const { rerender } = render(<List rows={["a", "b", "c"]} />);
    rerender(<List rows={["a", "c"]} />);
    const ghost = made.find((a) => a.el.hasAttribute("data-ghost"));
    expect(ghost?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(ghost?.options.duration).toBe(90);
    const move = glided().find((a) => a.el.dataset.glide === "c");
    expect(move?.keyframes[0]).toEqual({ transform: `translateY(${ROW}px)` });
    expect(move?.options).toMatchObject({ delay: 90, fill: "backwards" });
  });

  it("keeps glides and exits in layout pixels across a zoom change", () => {
    const rows = ["a", "b", "c"];
    const { rerender } = render(<List rows={rows} />);
    zoom = 1.5;
    rerender(<List rows={rows} />);
    expect(glided()).toEqual([]);
    rerender(<List rows={["a", "c"]} />);
    const ghost = made.find((a) => a.el.hasAttribute("data-ghost"))!.el;
    expect(ghost.style.top).toBe(`${ROW}px`);
    expect(ghost.style.width).toBe("200px");
    expect(glided()[0].keyframes[0].transform).toBe(`translateY(${ROW}px)`);
  });

  it("skips unchanged row boxes but measures a same-height reorder", () => {
    const { container, rerender } = render(<List rows={["a", "b"]} />);
    const first = container.querySelector('[data-glide="a"]')!;
    const read = vi.spyOn(first, "getBoundingClientRect");
    rerender(<List rows={["a", "b"]} />);
    expect(read).not.toHaveBeenCalled();
    rerender(<List rows={["b", "a"]} />);
    expect(read).toHaveBeenCalled();
    expect(glided().find(({ el }) => el === first)?.keyframes[0].transform).toBe(
      `translateY(${-ROW}px)`,
    );
  });

  it("glides at once when nothing left", () => {
    const { rerender } = render(<List rows={["a", "b"]} />);
    rerender(<List rows={["b", "a"]} />);
    expect(glided().map((a) => a.options.delay)).toEqual([undefined, undefined]);
  });
});

// Regression: draggable items (every project, once projects could be reordered) never glided.
describe("sidebar glide with draggable items", () => {
  function Pins({ rows, box }: { rows: string[]; box?: string }): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null);
    useSidebarGlide(ref, true);
    return (
      <div ref={ref}>
        <div {...(box ? { [box]: "" } : {})}>
          {rows.map((r) => (
            <div key={r} data-glide={r} data-pin-key={r} data-pin-group="g" />
          ))}
        </div>
      </div>
    );
  }

  // Sections are the scroll box's own children, so the box itself carries the drag's marks.
  function Sections({ rows, box }: { rows: string[]; box?: string }): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null);
    useSidebarGlide(ref, true);
    return (
      <div ref={ref} {...(box ? { [box]: "" } : {})}>
        {rows.map((r) => (
          <div key={r} data-glide={r} data-pin-key={r} data-pin-group="sections" />
        ))}
      </div>
    );
  }

  // Regression: a dropped section glided again from where it was picked up.
  it("leaves a dragged section and its drop alone", () => {
    const { rerender } = render(<Sections rows={["a", "b", "c"]} />);
    rerender(<Sections rows={["a", "b", "c"]} box="data-pin-sorting" />);
    rerender(<Sections rows={["b", "a", "c"]} box="data-pin-instant" />);
    rerender(<Sections rows={["b", "a", "c"]} />);
    expect(made).toEqual([]);
  });

  it("glides them when the list moves, but leaves a drag and its drop alone", () => {
    const { rerender } = render(<Pins rows={["a", "b", "c"]} />);
    rerender(<Pins rows={["new", "a", "b", "c"]} />);
    expect(glided().map((a) => a.el.dataset.glide)).toEqual(["a", "b", "c", "new"]);
    made = [];
    // Mid-drag and on the drop, the drag moves them; nothing glides or fades.
    rerender(<Pins rows={["new", "b", "a", "c"]} box="data-pin-sorting" />);
    rerender(<Pins rows={["new", "b", "a", "c"]} box="data-pin-instant" />);
    rerender(<Pins rows={["new", "b", "a", "c"]} />);
    expect(made).toEqual([]);
  });
});
