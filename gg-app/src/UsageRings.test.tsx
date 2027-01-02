// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionUsageProviderSnapshot } from "./agent";
import { useDeckEscape } from "./deck-escape";
import { CARD_CLOSE_MS, CARD_OPEN_MS, ContextRing, PlanRing } from "./UsageRings";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);

function snapshot(
  overrides: Partial<SubscriptionUsageProviderSnapshot> = {},
): SubscriptionUsageProviderSnapshot {
  return {
    provider: "anthropic",
    displayName: "Anthropic",
    connected: true,
    fetchedAt: NOW,
    windows: [
      { kind: "current", label: "5-hour", usedPercent: 40, resetsAt: NOW + 134 * 60_000 },
      { kind: "weekly", label: "Weekly", usedPercent: 12, resetsAt: NOW + 76 * 3_600_000 },
    ],
    ...overrides,
  };
}

const card = (): HTMLElement | null => document.querySelector(".uring-card");

describe("ContextRing", () => {
  it("stays hidden while the window size is unknown", () => {
    const { container } = render(<ContextRing tokens={42_000} window={0} />);
    expect(container.innerHTML).toBe("");
  });

  it("is a meter that speaks the whole readout, with no title for the tooltip layer", () => {
    render(<ContextRing tokens={42_000} window={200_000} />);
    const ring = screen.getByRole("meter", { name: "Context" });
    expect(ring.getAttribute("aria-valuenow")).toBe("21");
    expect(ring.getAttribute("aria-valuetext")).toBe(
      "21% used, 42,000 of 200,000 tokens, 158,000 left",
    );
    expect(ring.hasAttribute("title")).toBe(false);
    expect(ring.tabIndex).toBe(0);
    expect(ring.hasAttribute("data-tone")).toBe(false);
  });

  it("turns to warning from 75% and to error from 90%", () => {
    const { rerender } = render(<ContextRing tokens={150_000} window={200_000} />);
    const ring = screen.getByRole("meter", { name: "Context" });
    expect(ring.getAttribute("data-tone")).toBe("warn");
    rerender(<ContextRing tokens={180_000} window={200_000} />);
    expect(ring.getAttribute("data-tone")).toBe("full");
  });

  it("opens its card at once on focus and closes it on blur", () => {
    render(<ContextRing tokens={42_000} window={200_000} />);
    const ring = screen.getByRole("meter", { name: "Context" });
    expect(card()).toBeNull();
    fireEvent.focus(ring);
    expect(card()?.getAttribute("aria-hidden")).toBe("true");
    expect(card()?.textContent).toContain("42,000 / 200,000 tokens");
    expect(card()?.textContent).toContain("158,000 left");
    fireEvent.blur(ring);
    expect(card()).toBeNull();
  });

  it("opens on hover after a beat, and stays open while the pointer moves onto the card", () => {
    vi.useFakeTimers();
    render(<ContextRing tokens={42_000} window={200_000} />);
    const ring = screen.getByRole("meter", { name: "Context" });
    fireEvent.pointerEnter(ring);
    act(() => vi.advanceTimersByTime(CARD_OPEN_MS - 1));
    expect(card()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    const shown = card();
    expect(shown).not.toBeNull();
    fireEvent.pointerLeave(ring);
    fireEvent.pointerEnter(shown!);
    act(() => vi.advanceTimersByTime(CARD_CLOSE_MS * 2));
    expect(card()).not.toBeNull();
    fireEvent.pointerLeave(shown!);
    act(() => vi.advanceTimersByTime(CARD_CLOSE_MS));
    expect(card()).toBeNull();
  });

  it("closes on Escape without also closing the deck panel", () => {
    const closePanel = vi.fn();
    function Harness(): React.ReactElement {
      useDeckEscape(true, closePanel);
      return <ContextRing tokens={42_000} window={200_000} />;
    }
    render(<Harness />);
    const ring = screen.getByRole("meter", { name: "Context" });
    act(() => ring.focus());
    expect(card()).not.toBeNull();
    fireEvent.keyDown(ring, { key: "Escape" });
    expect(card()).toBeNull();
    expect(closePanel).not.toHaveBeenCalled();
    // With the card already closed, Escape is the deck's again.
    fireEvent.keyDown(ring, { key: "Escape" });
    expect(closePanel).toHaveBeenCalledOnce();
  });
});

describe("PlanRing", () => {
  it("stays hidden without a usable reading", () => {
    const { container, rerender } = render(<PlanRing snapshot={null} now={NOW} />);
    expect(container.innerHTML).toBe("");
    rerender(<PlanRing snapshot={snapshot({ windows: [] })} now={NOW} />);
    expect(container.innerHTML).toBe("");
  });

  it("fills to the most-used window and reads every window with its reset", () => {
    render(<PlanRing snapshot={snapshot()} now={NOW} />);
    const ring = screen.getByRole("meter", { name: "Anthropic plan" });
    expect(ring.getAttribute("aria-valuenow")).toBe("40");
    expect(ring.getAttribute("aria-valuetext")).toBe(
      "5-hour 40% used, resets in 2h 14m; Weekly 12% used, resets in 3d 4h",
    );
    fireEvent.focus(ring);
    const text = card()?.textContent ?? "";
    expect(text).toContain("Anthropic plan");
    expect(text).toContain("5-hour40%Resets in 2h 14m");
    expect(text).toContain("Weekly12%Resets in 3d 4h");
    expect(text).not.toContain("Last known");
  });

  it("warns from 80%, turns to error from 95%, and says when the numbers are last known", () => {
    const hot = (usedPercent: number): SubscriptionUsageProviderSnapshot =>
      snapshot({
        stale: true,
        windows: [{ kind: "weekly", label: "Weekly", usedPercent, resetsAt: NOW + 3_600_000 }],
      });
    const { rerender } = render(<PlanRing snapshot={hot(80)} now={NOW} />);
    const ring = screen.getByRole("meter", { name: "Anthropic plan" });
    expect(ring.getAttribute("data-tone")).toBe("warn");
    expect(ring.getAttribute("aria-valuetext")).toMatch(/; last known$/);
    rerender(<PlanRing snapshot={hot(95)} now={NOW} />);
    expect(ring.getAttribute("data-tone")).toBe("full");
    fireEvent.focus(ring);
    expect(card()?.textContent).toContain("Last known");
  });
});

it("marks elapsed time only inside a known current window", () => {
  const w = {
    kind: "current" as const,
    label: "Session",
    durationMs: 10000,
    resetsAt: NOW + 7000,
    usedPercent: 60,
  };
  const { rerender } = render(<PlanRing snapshot={snapshot({ windows: [w] })} now={NOW} />);
  const ring = screen.getByRole("meter");
  fireEvent.focus(ring);
  expect(ring.getAttribute("aria-valuetext")).toContain("60% used, 30% elapsed");
  expect(card()?.querySelector<HTMLElement>(".uring-tick")?.style.left).toBe("30%");
  for (const other of [
    snapshot({ windows: [w], stale: true }),
    snapshot({ windows: [{ ...w, resetsAt: NOW }] }),
    snapshot({ windows: [{ ...w, resetsAt: NOW + 12000 }] }),
    snapshot(),
  ]) {
    rerender(<PlanRing snapshot={other} now={NOW} />);
    expect(ring.getAttribute("aria-valuetext")).not.toContain("elapsed");
    expect(card()?.querySelector(".uring-tick")).toBeNull();
  }
});
