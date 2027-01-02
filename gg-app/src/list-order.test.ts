// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { arrangeList, moveInList, useListOrder } from "./list-order";

beforeEach(() => localStorage.clear());

describe("arrangeList", () => {
  it("keeps your order, and puts one you never moved after the one it usually follows", () => {
    const known = ["now", "pinned", "sec:a", "list", "quiet"];
    expect(arrangeList(known, [])).toEqual(known);
    expect(arrangeList(known, ["list", "now", "pinned", "quiet"])).toEqual([
      "list",
      "now",
      "pinned",
      "sec:a",
      "quiet",
    ]);
    // A deleted section's key, or one listed twice, is skipped.
    expect(arrangeList(["now", "list"], ["sec:gone", "list", "list", "now"])).toEqual([
      "list",
      "now",
    ]);
  });
});

describe("moveInList", () => {
  it("saves each list's order apart, for every window", () => {
    const { result } = renderHook(() => useListOrder("home"));
    const modes = ["play", "code", "chat", "goal", "motion"];
    act(() => moveInList("home", modes, "play", "chat", true));
    expect(result.current).toEqual(["code", "chat", "play", "goal", "motion"]);
    expect(JSON.parse(localStorage.getItem("gg.sidebar.order.home")!)).toEqual(result.current);
    expect(localStorage.getItem("gg.sidebar.order.code")).toBeNull();
  });
});
