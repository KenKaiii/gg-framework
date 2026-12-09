// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getSubscriptionUsage } from "./agent";
import { TitleUsageMeter } from "./TitleUsageMeter";
import { compactResetLabel } from "./usage-display";

vi.mock("./agent", () => ({ getSubscriptionUsage: vi.fn() }));

const getUsageMock = vi.mocked(getSubscriptionUsage);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TitleUsageMeter", () => {
  it("shows no meter for ChatGPT, whose usage lives in ChatGPT settings", async () => {
    const { container } = render(<TitleUsageMeter currentProvider="openai" />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
    expect(getUsageMock).not.toHaveBeenCalled();
  });

  it("shows the active provider's current window and toggles to weekly", async () => {
    getUsageMock.mockResolvedValue({
      provider: "moonshot",
      displayName: "Kimi",
      connected: true,
      windows: [
        { kind: "current", label: "5-hour", usedPercent: 22 },
        { kind: "weekly", label: "Weekly", usedPercent: 48 },
      ],
      fetchedAt: Date.now(),
    });

    render(<TitleUsageMeter currentProvider="moonshot" />);

    const meter = await screen.findByRole("button", { name: /5-hour usage · 22% used\s+Kimi/ });
    expect(screen.getByText("5h")).toBeDefined();
    expect(meter.querySelector<HTMLElement>(".title-usage-fill")?.style.width).toBe("22%");
    fireEvent.click(meter);
    await waitFor(() => expect(screen.getByText("week")).toBeDefined());
    expect(meter.querySelector<HTMLElement>(".title-usage-fill")?.style.width).toBe("48%");
    expect(meter.getAttribute("aria-pressed")).toBe("true");
    expect(meter.getAttribute("aria-disabled")).toBe("false");
    expect(getUsageMock).toHaveBeenCalledWith("moonshot");
  });

  it("refreshes a partial Anthropic snapshot when the window regains focus", async () => {
    const baseSnapshot = {
      provider: "anthropic" as const,
      displayName: "Anthropic",
      connected: true,
      fetchedAt: Date.now(),
    };
    getUsageMock
      .mockResolvedValueOnce({
        ...baseSnapshot,
        windows: [
          { kind: "current", label: "5-hour", usedPercent: 18 },
          { kind: "weekly", label: "Weekly", usedPercent: 37 },
        ],
      })
      .mockResolvedValue({
        ...baseSnapshot,
        windows: [
          {
            kind: "current",
            label: "5-hour",
            usedPercent: 18,
            resetsAt: Date.now() + 90 * 60_000,
          },
          {
            kind: "weekly",
            label: "Weekly",
            usedPercent: 37,
            resetsAt: Date.now() + 72 * 60 * 60_000,
          },
        ],
      });

    render(<TitleUsageMeter currentProvider="anthropic" />);

    await waitFor(() => expect(screen.getByText("—")).toBeDefined());
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.getByText("1h 30m")).toBeDefined());
    expect(getUsageMock).toHaveBeenCalledTimes(2);
  });

  it("renders a weekly-only provider window without a bogus 168h label", async () => {
    getUsageMock.mockResolvedValue({
      provider: "moonshot",
      displayName: "Kimi",
      connected: true,
      windows: [
        {
          kind: "weekly",
          label: "Weekly",
          usedPercent: 11,
          resetsAt: Date.now() + 6 * 24 * 60 * 60_000,
        },
      ],
      fetchedAt: Date.now(),
    });

    render(<TitleUsageMeter currentProvider="moonshot" />);

    const meter = await screen.findByRole("button", { name: /Weekly usage · 11% used\s+Kimi/ });
    expect(screen.getByText("week")).toBeDefined();
    expect(screen.queryByText("168h")).toBeNull();
    expect(meter.querySelector<HTMLElement>(".title-usage-fill")?.style.width).toBe("11%");
  });

  // A provider may report weekly-only. The toggle is inert then, and the
  // global click-sound listener in App keys off `aria-disabled` — without it the
  // meter cued a press that did nothing.
  it("marks a single-window meter as non-interactive and ignores clicks", async () => {
    getUsageMock.mockResolvedValue({
      provider: "moonshot",
      displayName: "Kimi",
      connected: true,
      windows: [{ kind: "weekly", label: "Weekly", usedPercent: 11 }],
      fetchedAt: Date.now(),
    });

    render(<TitleUsageMeter currentProvider="moonshot" />);

    const meter = await screen.findByRole("button", { name: /Weekly usage · 11% used\s+Kimi/ });
    expect(meter.getAttribute("aria-disabled")).toBe("true");
    // Nothing to switch to, so the label must not advertise a toggle.
    expect(meter.getAttribute("title")).not.toContain("Click for");

    fireEvent.click(meter);
    await waitFor(() => expect(screen.getByText("week")).toBeDefined());
    expect(meter.querySelector<HTMLElement>(".title-usage-fill")?.style.width).toBe("11%");
  });

  it("keeps the last good snapshot when a refresh comes back unavailable", async () => {
    getUsageMock
      .mockResolvedValueOnce({
        provider: "moonshot",
        displayName: "Kimi",
        connected: true,
        windows: [{ kind: "current", label: "5-hour", usedPercent: 22 }],
        fetchedAt: Date.now(),
      })
      .mockResolvedValue({
        provider: "moonshot",
        displayName: "Kimi",
        connected: true,
        windows: [],
        fetchedAt: Date.now(),
        error: "Usage is temporarily unavailable.",
      });

    render(<TitleUsageMeter currentProvider="moonshot" />);

    await screen.findByRole("button", { name: /5-hour usage · 22% used\s+Kimi/ });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(getUsageMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: /5-hour usage · 22% used\s+Kimi/ })).toBeDefined();
  });

  it("marks a replayed snapshot as last-known rather than live", async () => {
    getUsageMock.mockResolvedValue({
      provider: "moonshot",
      displayName: "Kimi",
      connected: true,
      windows: [{ kind: "current", label: "5-hour", usedPercent: 22 }],
      fetchedAt: Date.now(),
      stale: true,
    });

    render(<TitleUsageMeter currentProvider="moonshot" />);

    const meter = await screen.findByRole("button", { name: /Last known/ });
    expect(meter.className).toContain("is-stale");
  });

  it("hides when the provider is no longer connected", async () => {
    getUsageMock
      .mockResolvedValueOnce({
        provider: "moonshot",
        displayName: "Kimi",
        connected: true,
        windows: [{ kind: "current", label: "5-hour", usedPercent: 22 }],
        fetchedAt: Date.now(),
      })
      .mockResolvedValue({
        provider: "moonshot",
        displayName: "Kimi",
        connected: false,
        windows: [],
        fetchedAt: Date.now(),
      });

    const { container } = render(<TitleUsageMeter currentProvider="moonshot" />);
    await screen.findByRole("button", { name: /5-hour usage · 22% used\s+Kimi/ });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(container.firstChild).toBeNull());
  });

  it("polls only while its window is focused", async () => {
    vi.useFakeTimers();
    try {
      getUsageMock.mockResolvedValue({
        provider: "moonshot",
        displayName: "Kimi",
        connected: true,
        windows: [{ kind: "current", label: "5-hour", usedPercent: 22 }],
        fetchedAt: Date.now(),
      });
      let focused = false;
      const hasFocus = vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
      onTestFinished(() => hasFocus.mockRestore());

      render(<TitleUsageMeter currentProvider="moonshot" />);
      expect(getUsageMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(getUsageMock).toHaveBeenCalledTimes(1);

      focused = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(getUsageMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays hidden for providers without subscription quota support", () => {
    const { container } = render(<TitleUsageMeter currentProvider="gemini" />);
    expect(container.firstChild).toBeNull();
    expect(getUsageMock).not.toHaveBeenCalled();
  });
});

describe("compactResetLabel", () => {
  it("formats current and weekly countdowns", () => {
    const now = Date.parse("2030-01-01T00:00:00Z");
    expect(compactResetLabel(now + 95 * 60_000, now)).toBe("1h 35m");
    expect(compactResetLabel(now + (2 * 24 + 3) * 60 * 60_000, now)).toBe("2d 3h");
  });
});

describe("useSubscriptionUsage", () => {
  it("keeps the meter up while a session switch blanks the provider", async () => {
    getUsageMock.mockResolvedValue({
      provider: "anthropic",
      displayName: "Anthropic",
      connected: true,
      windows: [{ kind: "current", label: "5-hour", usedPercent: 10 }],
      fetchedAt: Date.now(),
    });
    const { rerender } = render(<TitleUsageMeter currentProvider="anthropic" />);
    await screen.findByRole("button", { name: /5-hour usage · 10% used/ });
    rerender(<TitleUsageMeter currentProvider="" />);
    expect(screen.getByRole("button", { name: /5-hour usage · 10% used/ })).toBeDefined();
    rerender(<TitleUsageMeter currentProvider="anthropic" />);
    expect(screen.getByRole("button", { name: /5-hour usage · 10% used/ })).toBeDefined();
  });
});
