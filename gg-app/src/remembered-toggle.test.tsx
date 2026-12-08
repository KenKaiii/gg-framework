// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { forgetChoices, useRememberedToggle } from "./remembered-toggle";

afterEach(() => forgetChoices());

describe("useRememberedToggle", () => {
  it("keeps the user's choice when the component remounts", () => {
    const first = renderHook(() => useRememberedToggle("tool-row:a", false));
    act(() => first.result.current[1]((o) => !o));
    expect(first.result.current[0]).toBe(true);
    first.unmount();
    expect(renderHook(() => useRememberedToggle("tool-row:a", false)).result.current[0]).toBe(true);
    // Another key, and a null key, start from their default.
    expect(renderHook(() => useRememberedToggle("tool-row:b", false)).result.current[0]).toBe(
      false,
    );
    expect(renderHook(() => useRememberedToggle(null, true)).result.current[0]).toBe(true);
  });

  it("remembers a closed choice over an open default", () => {
    const first = renderHook(() => useRememberedToggle("play-requests-tray", true));
    act(() => first.result.current[1](false));
    first.unmount();
    expect(
      renderHook(() => useRememberedToggle("play-requests-tray", true)).result.current[0],
    ).toBe(false);
  });
});
