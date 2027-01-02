// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePinDrag, type PinMove } from "./usePinDrag";

const played = vi.hoisted(() => vi.fn());
vi.mock("./sounds", () => ({ playSound: played }));

const ROW = 30;

function List({ onMove }: { onMove: PinMove }): React.ReactElement {
  const { item, handle } = usePinDrag(onMove);
  return (
    <div>
      {["a", "b", "c"].map((key) => (
        <div key={key} {...item("g", key)}>
          <button type="button" {...handle("g", key)}>
            {key}
          </button>
        </div>
      ))}
    </div>
  );
}

beforeEach(() => {
  played.mockClear();
  vi.useFakeTimers();
  // Each item sits one row under the one before it.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const all = [...document.querySelectorAll("[data-pin-key]")];
    const top = Math.max(0, all.indexOf(this)) * ROW;
    return { top, left: 0, width: 200, height: ROW, right: 200, bottom: top + ROW } as DOMRect;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("drag to reorder sounds", () => {
  it("plays the pick-up, a tick for each slot it passes, then the set-down as it lands", () => {
    const onMove = vi.fn();
    render(<List onMove={onMove} />);
    const a = screen.getByRole("button", { name: "a" });
    fireEvent.pointerDown(a, { button: 0, clientY: 15, pointerId: 1 });
    fireEvent.pointerMove(a, { clientY: 17, pointerId: 1 });
    // A press that hasn't moved far enough is still a click: no sound yet.
    expect(played).not.toHaveBeenCalled();
    fireEvent.pointerMove(a, { clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(a, { clientY: 62, pointerId: 1 });
    fireEvent.pointerMove(a, { clientY: 90, pointerId: 1 });
    fireEvent.pointerUp(a, { clientY: 90, pointerId: 1 });
    expect(played.mock.calls).toEqual([["lift"], ["slot"], ["slot"], ["drop", 0.09]]);
    vi.runAllTimers();
    expect(onMove).toHaveBeenCalledWith("g", "a", "c", true);
  });

  it("stays quiet for a plain click", () => {
    render(<List onMove={vi.fn()} />);
    const a = screen.getByRole("button", { name: "a" });
    fireEvent.pointerDown(a, { button: 0, clientY: 15, pointerId: 1 });
    fireEvent.pointerUp(a, { clientY: 15, pointerId: 1 });
    expect(played).not.toHaveBeenCalled();
  });
});
