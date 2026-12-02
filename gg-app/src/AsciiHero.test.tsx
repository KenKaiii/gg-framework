// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AsciiHero } from "./AsciiHero";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AsciiHero", () => {
  it("shows a still first frame with reduced motion, and names itself in words", () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: media.includes("reduce"),
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<AsciiHero />);
    expect(screen.getByRole("heading", { name: "Let's have some fun" })).toBeTruthy();
    const [icosa, words] = [...container.querySelectorAll("pre")];
    expect(icosa?.getAttribute("aria-hidden")).toBe("true");
    // The icosahedron's wireframe and the first phrase in shaded blocks.
    expect(icosa?.textContent).toMatch(/[@o]/);
    expect(words?.textContent).toMatch(/[█▓▒]/);
    expect(words?.textContent?.split("\n")).toHaveLength(9);
    // The phrase shrinks with the hero's width, never past its full size.
    expect(words?.getAttribute("style")).toMatch(/font-size: min\([\d.]+px, [\d.]+cqi\)/);
    expect(raf).not.toHaveBeenCalled();
  });
});

describe("AsciiHero heat", () => {
  it("paints the phrase with coral cells while it changes, and the icosahedron plain", () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: false,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(performance, "now").mockReturnValue(0);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { container } = render(<AsciiHero />);
    // Run the clock into the first change between phrases.
    for (let ms = 0; ms <= 2600; ms += 50) frames.shift()?.(ms);
    const [icosa, words] = [...container.querySelectorAll("pre")];
    expect(words?.querySelector(".ah-hot, .ah-warm")).toBeTruthy();
    expect(icosa?.querySelector("span")).toBeNull();
  });
});
