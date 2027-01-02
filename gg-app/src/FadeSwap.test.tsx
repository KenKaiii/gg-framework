// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FadeSwap } from "./FadeSwap";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("FadeSwap", () => {
  it("lays the old copy over the new one, hidden from readers, then drops it", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<FadeSwap swapKey="5m">5m</FadeSwap>);
    expect(container.textContent).toBe("5m");
    rerender(<FadeSwap swapKey="run">Working</FadeSwap>);
    const old = container.querySelector(".xfade-out");
    expect(old?.textContent).toBe("5m");
    expect(old?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".xfade-in")?.textContent).toBe("Working");
    act(() => vi.advanceTimersByTime(180));
    expect(container.querySelector(".xfade-out")).toBeNull();
    expect(container.textContent).toBe("Working");
  });

  // Regression: a session's working ring was drawn again when its fade ended.
  it("keeps each copy's element through the swap", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <FadeSwap swapKey="when">
        <i />
      </FadeSwap>,
    );
    const when = container.querySelector("i");
    rerender(
      <FadeSwap swapKey="run">
        <b />
      </FadeSwap>,
    );
    const ring = container.querySelector("b");
    expect(container.querySelector(".xfade-out > i")).toBe(when);
    act(() => vi.advanceTimersByTime(180));
    expect(container.querySelector("b")).toBe(ring);
  });

  it("changes nothing for the same key, and swaps at once under reduced motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    const { container, rerender } = render(<FadeSwap swapKey="a">One</FadeSwap>);
    rerender(<FadeSwap swapKey="a">One</FadeSwap>);
    expect(container.querySelector(".xfade-out")).toBeNull();
    rerender(<FadeSwap swapKey="b">Two</FadeSwap>);
    expect(container.querySelector(".xfade-out")).toBeNull();
    expect(container.textContent).toBe("Two");
  });
});
