// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installResizeQuiet } from "./resize-quiet";

afterEach(() => vi.useRealTimers());

describe("installResizeQuiet", () => {
  it("marks the page while a resize is going and clears it once it settles", () => {
    vi.useFakeTimers();
    const uninstall = installResizeQuiet();
    window.dispatchEvent(new Event("resize"));
    expect(document.documentElement.hasAttribute("data-resizing")).toBe(true);
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(100);
    expect(document.documentElement.hasAttribute("data-resizing")).toBe(true);
    vi.advanceTimersByTime(100);
    expect(document.documentElement.hasAttribute("data-resizing")).toBe(false);
    uninstall();
  });
});
