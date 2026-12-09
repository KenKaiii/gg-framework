// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const getChecklist = vi.fn(async () => ({ items: [] }));
vi.mock("./agent", () => ({
  getChecklist: () => getChecklist(),
  subscribe: () => () => {},
}));

const { useChecklist } = await import("./useChecklist");

describe("useChecklist", () => {
  // Regression: the sidebar's checklist key showed the panel without loading
  // it, so it sat on its skeleton until opened again from the menu.
  it("loads the checklist however its panel opens", async () => {
    const inputRef = { current: null };
    const { result, rerender } = renderHook(
      ({ show }) => useChecklist({ showChecklist: show, setShowChecklist: vi.fn(), inputRef }),
      { initialProps: { show: false } },
    );
    expect(getChecklist).not.toHaveBeenCalled();
    rerender({ show: true });
    await waitFor(() => expect(result.current.checklistLoad.kind).toBe("ready"));
    expect(getChecklist).toHaveBeenCalledTimes(1);
  });
});
