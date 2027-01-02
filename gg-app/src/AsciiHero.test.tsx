// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AsciiHero, GOAL_WORDS, HERO_PHRASES, PLAY_PHRASES } from "./AsciiHero";
import { dissolve, dissolveIntro } from "./vendor/ascii-rest/dissolve";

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
    const [words, ground] = [...container.querySelectorAll("pre")];
    expect(words?.getAttribute("aria-hidden")).toBe("true");
    // The first phrase in shaded blocks, over a terrain's two rows of ground.
    expect(words?.textContent).toMatch(/[█▓▒]/);
    expect(ground?.getAttribute("data-terrain")).toBeTruthy();
    expect(ground?.textContent?.split("\n")).toHaveLength(2);
    expect(words?.textContent?.split("\n")).toHaveLength(9);
    // The phrase shrinks with the hero's width, never past its full size.
    expect(words?.getAttribute("style")).toMatch(/font-size: min\([\d.]+px, [\d.]+cqi\)/);
    expect(raf).not.toHaveBeenCalled();
  });
});

describe("AsciiHero heat", () => {
  it("paints the phrase with hot cells while it changes, in its terrain's colour", () => {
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
    const [words] = [...container.querySelectorAll("pre")];
    expect(words?.querySelector(".ah-hot, .ah-warm")).toBeTruthy();
    const hero = container.querySelector<HTMLElement>(".hero");
    expect(hero?.style.getPropertyValue("--hero-heat")).toMatch(/^var\(--play-\w+\)$/);
  });
});

describe("AsciiHero intro", () => {
  const motion = (reduce: boolean): void => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: reduce && media.includes("reduce"),
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  };
  const settledFirst = dissolve({ words: HERO_PHRASES, cols: 176, rows: 9 })(0);

  it.each([
    ["New goal", GOAL_WORDS],
    ["Let's play", PLAY_PHRASES],
  ] as const)("puts Yaa over %s and honours the motion setting", (heading, phrases) => {
    expect(phrases.length).toBeGreaterThanOrEqual(3);
    for (const phrase of phrases) expect(phrase.length).toBeLessThanOrEqual(22);
    motion(false);
    const { container, unmount } = render(<AsciiHero heading={heading} phrases={phrases} />);
    expect(container.querySelector(".hero > .yaa + .hero-text .hero-words")).toBeTruthy();
    expect(container.querySelector(".hero-words")?.textContent).not.toMatch(/█/);
    unmount();
    motion(true);
    const still = render(<AsciiHero heading={heading} phrases={phrases} />);
    expect(still.container.querySelector(".hero-words")?.textContent).toBe(
      dissolve({ words: phrases, cols: 176, rows: 9 })(0),
    );
  });

  it("condenses the first phrase from dust on mount, then rests on it", () => {
    motion(false);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(performance, "now").mockReturnValue(0);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { container } = render(<AsciiHero />);
    const words = container.querySelectorAll("pre")[0];
    // Unformed at first paint: no solid strokes yet.
    expect(words?.textContent).not.toMatch(/[█▓]/);
    const intro = dissolveIntro({ words: HERO_PHRASES, cols: 176, rows: 9 });
    const lead = (intro.end - intro.start) * 1000;
    for (let ms = 0; ms <= lead + 100; ms += 50) frames.shift()?.(ms);
    expect(words?.textContent).toBe(settledFirst);
  });

  it("shows the first phrase already formed with reduced motion", () => {
    motion(true);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<AsciiHero />);
    expect(container.querySelectorAll("pre")[0]?.textContent).toBe(settledFirst);
    expect(raf).not.toHaveBeenCalled();
  });
});
