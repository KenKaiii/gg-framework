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
    expect(raf).not.toHaveBeenCalled();
  });
});
