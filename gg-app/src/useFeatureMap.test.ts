// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  getFeatureMap: vi.fn(() => new Promise(() => {})),
  markFeatureMapAction: vi.fn(),
  subscribe: () => () => {},
}));

import { useFeatureMap } from "./useFeatureMap";

describe("useFeatureMap", () => {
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
