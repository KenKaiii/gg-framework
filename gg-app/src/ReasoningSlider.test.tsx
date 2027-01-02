// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReasoningSlider } from "./ReasoningSlider";

afterEach(cleanup);

const LEVELS = ["low", "medium", "high"];

function renderSlider(level: string | null, locked = false) {
  const onChange = vi.fn();
  render(<ReasoningSlider levels={LEVELS} level={level} locked={locked} onChange={onChange} />);
  return { onChange, slider: screen.getByRole("slider", { name: "Reasoning" }) };
}

describe("ReasoningSlider", () => {
  it("reads Off plus each level, with the current one as its value", () => {
    const { slider } = renderSlider("medium");
    expect(slider.getAttribute("aria-valuemin")).toBe("0");
    expect(slider.getAttribute("aria-valuemax")).toBe("3");
    expect(slider.getAttribute("aria-valuenow")).toBe("2");
    expect(slider.getAttribute("aria-valuetext")).toBe("Medium");
    expect(slider.closest(".rslider")?.getAttribute("data-think")).toBe("medium");
  });

  it("moves one level per arrow key, and to the ends on Home and End", () => {
    const { slider, onChange } = renderSlider("medium");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("high");
    // Steps from the level it shows (High, sent), not the last confirmed one.
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("medium");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(slider, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("high");
  });

  it("does nothing past either end", () => {
    const { slider, onChange } = renderSlider(null);
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("snaps a drag to the nearest notch and sends it on release", () => {
    const { slider, onChange } = renderSlider(null);
    // 0..3 across a track 24px + 3 × 100px wide.
    slider.getBoundingClientRect = () =>
      ({ left: 0, width: 324, top: 0, height: 24, right: 324, bottom: 24 }) as DOMRect;
    fireEvent.pointerDown(slider, { button: 0, clientX: 12 });
    fireEvent.pointerMove(slider, { clientX: 290 });
    expect(slider.getAttribute("aria-valuetext")).toBe("High");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerMove(slider, { clientX: 125 });
    fireEvent.pointerUp(slider, { clientX: 125 });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith("low");
  });

  it("jumps to a level clicked on the track", () => {
    const { slider, onChange } = renderSlider("low");
    slider.getBoundingClientRect = () =>
      ({ left: 0, width: 324, top: 0, height: 24, right: 324, bottom: 24 }) as DOMRect;
    fireEvent.pointerDown(slider, { button: 0, clientX: 310 });
    fireEvent.pointerUp(slider, { clientX: 310 });
    expect(onChange).toHaveBeenCalledWith("high");
  });

  it("is locked while the agent works, and says why", () => {
    const { slider, onChange } = renderSlider("low", true);
    expect(slider.getAttribute("aria-disabled")).toBe("true");
    expect(slider.title).toMatch(/while the agent is working/);
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.pointerDown(slider, { button: 0, clientX: 300 });
    fireEvent.pointerUp(slider, { clientX: 300 });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("ReasoningSlider — after a choice", () => {
  const rect = () =>
    ({ left: 0, width: 324, top: 0, height: 24, right: 324, bottom: 24 }) as DOMRect;

  it("holds the new level until it's confirmed, without snapping back", () => {
    const onChange = vi.fn(() => new Promise<void>(() => {}));
    const { rerender } = render(
      <ReasoningSlider levels={LEVELS} level="low" locked={false} onChange={onChange} />,
    );
    const slider = screen.getByRole("slider", { name: "Reasoning" });
    slider.getBoundingClientRect = rect;
    fireEvent.pointerDown(slider, { button: 0, clientX: 12 });
    fireEvent.pointerMove(slider, { clientX: 310 });
    fireEvent.pointerUp(slider, { clientX: 310 });
    // Released, but the agent hasn't confirmed yet: still High, not Low.
    expect(slider.getAttribute("aria-valuetext")).toBe("High");
    rerender(<ReasoningSlider levels={LEVELS} level="high" locked={false} onChange={onChange} />);
    expect(slider.getAttribute("aria-valuetext")).toBe("High");
  });

  it("goes back when the change fails", async () => {
    const onChange = vi.fn(() => Promise.reject(new Error("nope")));
    render(<ReasoningSlider levels={LEVELS} level="low" locked={false} onChange={onChange} />);
    const slider = screen.getByRole("slider", { name: "Reasoning" });
    fireEvent.keyDown(slider, { key: "End" });
    await vi.waitFor(() => expect(slider.getAttribute("aria-valuetext")).toBe("Low"));
  });

  it("never starts a text selection or native drag (read as a file drop)", () => {
    const { slider } = renderSlider("low");
    slider.getBoundingClientRect = rect;
    // fireEvent returns false when the default was prevented.
    expect(fireEvent.pointerDown(slider, { button: 0, clientX: 100 })).toBe(false);
    expect(document.activeElement).toBe(slider);
    expect(fireEvent.dragStart(slider)).toBe(false);
  });
});
