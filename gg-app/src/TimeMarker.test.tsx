// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TimeMarker } from "./TimeMarker";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function motion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: reduce && media.includes("reduce"),
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
}

// What the marker shows: its rules and live words, not the hidden settled copy.
function art(root: ParentNode): string {
  const clone = root.querySelector(".time-marker")!.cloneNode(true) as HTMLElement;
  clone.querySelector(".time-words-ghost")?.remove();
  return clone.textContent ?? "";
}

const label = { long: "3 hours later · 11:18 AM", short: "11:18 AM" };
const wide = (): void => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
};

describe("TimeMarker", () => {
  it("is a separator named by its words, with the art hidden from screen readers", () => {
    motion(true);
    const { container } = render(<TimeMarker {...label} />);
    const sep = container.querySelector("[role='separator']");
    expect(sep?.getAttribute("aria-label")).toBe(label.long);
    expect(container.querySelector(".time-marker")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws a history row settled, without playing", () => {
    motion(false);
    wide();
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<TimeMarker {...label} />);
    expect(raf).not.toHaveBeenCalled();
    const pre = container.querySelector<HTMLElement>(".time-marker")!;
    expect(art(container)).toContain(label.long);
    expect(art(container)).toMatch(/^╶─+ {2}3 hours/);
    expect(pre.querySelector(".lbl")?.textContent).toBe(label.long);
    expect(pre.querySelector(".ah-hot, .ah-warm")).toBeNull();
  });

  it("keeps the settled label on a repeated measurement and updates it when space changes", () => {
    motion(true);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    const view = render(<TimeMarker {...label} />);
    const words = view.container.querySelector(".lbl");
    expect(words?.textContent).toBe(label.long);
    view.rerender(<TimeMarker {...label} short="11:18" />);
    expect(view.container.querySelector(".lbl")).toBe(words);
    width.mockReturnValue(40);
    view.rerender(<TimeMarker {...label} />);
    expect(art(view.container).trim()).toBe(label.short);
  });

  it("shows just the time when the column is narrow", () => {
    motion(true);
    const { container } = render(<TimeMarker {...label} />);
    expect(art(container).trim()).toContain("11:18 AM");
    expect(art(container)).not.toContain("later");
  });

  it("decodes in once when fresh, then rests settled", () => {
    motion(false);
    wide();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(performance, "now").mockReturnValue(0);
    const { container } = render(<TimeMarker {...label} animateIn />);
    const pre = container.querySelector<HTMLElement>(".time-marker")!;
    expect(art(container)).not.toContain(label.long);
    frames.shift()?.(400);
    expect(pre.querySelector(".ah-hot")).toBeTruthy();
    for (let ms = 450; ms <= 3000 && frames.length > 0; ms += 50) frames.shift()?.(ms);
    expect(frames).toHaveLength(0);
    expect(art(container)).toContain(label.long);
    expect(pre.querySelector(".ah-hot, .ah-warm")).toBeNull();
  });

  it("draws a fresh row settled under reduced motion", () => {
    motion(true);
    wide();
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<TimeMarker {...label} animateIn />);
    expect(raf).not.toHaveBeenCalled();
    expect(art(container)).toContain(label.long);
  });
});
