// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanModeLogo, bannerTimeline } from "./PlanModeLogo";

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

const banner = (c: HTMLElement): HTMLElement | null => c.querySelector("pre.plan-logo-banner");

describe("PlanModeLogo", () => {
  // Regression: a ▸ glyph sat before the title and indented the reason.
  it("says Plan mode in words, with no glyph before it, and the reason under it", () => {
    motion(true);
    const { container } = render(<PlanModeLogo reason="It touches billing" />);
    expect(container.textContent).not.toContain("▸");
    expect(container.querySelector(".sr-only")?.textContent).toBe("Plan mode");
    expect(banner(container)?.getAttribute("aria-hidden")).toBe("true");
    expect(banner(container)?.textContent).toMatch(/[█▓▒]/);
    expect(container.querySelector(".plan-logo-reason")?.textContent).toBe("It touches billing");
  });

  it("shows a row from history settled, without playing", () => {
    motion(false);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<PlanModeLogo reason="" outcome="accepted" />);
    expect(raf).not.toHaveBeenCalled();
    expect(banner(container)?.textContent?.split("\n")).toHaveLength(9);
  });

  it("condenses in when the row is fresh, painting the new cells coral", () => {
    motion(false);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(performance, "now").mockReturnValue(0);
    const { container } = render(<PlanModeLogo reason="" fresh />);
    for (let ms = 16; ms <= 900; ms += 16) frames.shift()?.(ms);
    expect(banner(container)?.querySelector(".ah-hot, .ah-warm")).toBeTruthy();
  });

  it("skips the blank lead-in when condensing from nothing", () => {
    const fromBlank = bannerTimeline(" ", "PLAN MODE");
    const between = bannerTimeline("PLAN MODE", "APPROVED");
    expect(fromBlank.start).toBeGreaterThan(between.start);
    expect(fromBlank.end).toBeGreaterThan(fromBlank.start);
  });
});
