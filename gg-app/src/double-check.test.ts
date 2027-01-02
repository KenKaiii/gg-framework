// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DOUBLE_CHECK_PROMPT,
  doubleCheckPrompt,
  hasConversation,
  isDoubleCheckOn,
  setDoubleCheck,
  useDoubleCheck,
} from "./double-check";

afterEach(() => setDoubleCheck(false));

describe("Double-check", () => {
  const ready = { on: true, code: true, started: true, idle: true, empty: true };

  it("offers its prompt only to an empty, idle message box in a Code session", () => {
    expect(doubleCheckPrompt(ready)).toBe(DOUBLE_CHECK_PROMPT);
    expect(doubleCheckPrompt({ ...ready, on: false })).toBeNull();
    expect(doubleCheckPrompt({ ...ready, code: false })).toBeNull();
    expect(doubleCheckPrompt({ ...ready, started: false })).toBeNull();
    expect(doubleCheckPrompt({ ...ready, idle: false })).toBeNull();
    expect(doubleCheckPrompt({ ...ready, empty: false })).toBeNull();
  });

  it("counts a session as started by its messages, not its notices", () => {
    expect(hasConversation([])).toBe(false);
    expect(hasConversation([{ kind: "info", id: 1, text: "Heads up" }])).toBe(false);
    expect(
      hasConversation([
        { kind: "info", id: 1, text: "Heads up" },
        { kind: "user", id: 2, text: "Fix the login bug" },
      ]),
    ).toBe(true);
    expect(hasConversation([{ kind: "compaction", id: 1, status: "done" }])).toBe(true);
  });

  it("is off until turned on, and kept in storage for every window", () => {
    expect(isDoubleCheckOn()).toBe(false);
    setDoubleCheck(true);
    expect(isDoubleCheckOn()).toBe(true);
    expect(localStorage.getItem("gg.double-check")).toBe("1");
    setDoubleCheck(false);
    expect(localStorage.getItem("gg.double-check")).toBe("0");
  });

  it("follows another window's switch", () => {
    const hook = renderHook(() => useDoubleCheck());
    expect(hook.result.current).toBe(false);
    act(() => {
      localStorage.setItem("gg.double-check", "1");
      window.dispatchEvent(new StorageEvent("storage", { key: "gg.double-check" }));
    });
    expect(hook.result.current).toBe(true);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "gg.zoom" }));
    });
    expect(hook.result.current).toBe(true);
  });
});
