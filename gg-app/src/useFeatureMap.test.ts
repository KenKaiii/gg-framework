// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  getFeatureMap: vi.fn(() => new Promise(() => {})),
  markFeatureMapAction: vi.fn(),
  subscribe: () => () => {},
}));

import { getFeatureMap, type FeatureMapSnapshot } from "./agent";
import { useFeatureMap } from "./useFeatureMap";

describe("useFeatureMap", () => {
  it("clears the outgoing map and ignores a late reload from another session", async () => {
    localStorage.clear();
    const first: FeatureMapSnapshot = {
      state: "ready",
      checkedAt: "today",
      reason: null,
      commit: "a",
      scanned: 1,
      truncated: false,
      features: [],
      rules: [],
      buildPrompt: "Build",
    };
    let finish!: (value: FeatureMapSnapshot) => void;
    vi.mocked(getFeatureMap)
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    const { result, rerender } = renderHook(
      (session: string) =>
        useFeatureMap({
          enabled: true,
          cwd: "/work/shop",
          running: false,
          session,
          onSend: () => true,
        }),
      { initialProps: "a" },
    );
    await act(async () => result.current.setOpen(true));
    expect(result.current.snapshot).toEqual(first);
    act(() => result.current.reload());
    rerender("b");
    expect(result.current.snapshot).toBeNull();
    await act(async () => finish(first));
    expect(result.current.snapshot).toBeNull();
  });

  // Regression: two windows on one project showed different panels until one switched project.
  it("follows another window opening or closing the same project's map", () => {
    localStorage.clear();
    const { result } = renderHook(() =>
      useFeatureMap({ enabled: true, cwd: "/work/shop", running: false, onSend: () => true }),
    );
    const store = (key: string, newValue: string) =>
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
      });
    store("gg-feature-map-open:/work/shop", "1");
    expect(result.current.open).toBe(true);
    store("gg-feature-map-open:/work/shop", "0");
    expect(result.current.open).toBe(false);
  });
});
