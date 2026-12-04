// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DECODE_GLYPHS, DecodeText, decodeMs, stirFrame } from "./AsciiDecode";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DecodeText", () => {
  it("types the text in behind a glyph, then settles on it", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    try {
      const { container, rerender } = render(<DecodeText text="Update ready" />);
      const span = container.querySelector("span")!;
      expect(DECODE_GLYPHS).toContain(span.textContent ?? "");
      act(() => vi.advanceTimersByTime(200));
      expect(span.textContent).not.toBe("Update ready");
      expect(span.textContent?.startsWith("Upd")).toBe(true);
      act(() => vi.advanceTimersByTime(decodeMs(12) + 50));
      expect(span.textContent).toBe("Update ready");
      rerender(<DecodeText text="Updating" />);
      act(() => vi.advanceTimersByTime(decodeMs(8) + 50));
      expect(span.textContent).toBe("Updating");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the text at once with reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    const { container } = render(<DecodeText text="v1.2.0" />);
    expect(container.querySelector("span")?.textContent).toBe("v1.2.0");
  });
});

describe("stirFrame", () => {
  it("scrambles only the unsettled letters and keeps the label's length", () => {
    expect(stirFrame("Enhancing…", 3, () => "#")).toBe("Enh######…");
    expect(stirFrame("Enhance", 7, () => "#")).toBe("Enhance");
    expect(stirFrame("a b", 0, () => "#")).toBe("# #");
  });
});
