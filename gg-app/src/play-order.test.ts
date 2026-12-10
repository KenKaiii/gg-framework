// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { inPlayOrder, movePlayChannel, usePlayOrder } from "./play-order";

const ch = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((c) => c.id);

beforeEach(() => localStorage.clear());

describe("inPlayOrder", () => {
  it("lists channels as you put them, ones never moved after, as they came", () => {
    expect(ids(inPlayOrder(ch("a", "b", "c", "d"), ["c", "a"]))).toEqual(["c", "a", "b", "d"]);
    expect(ids(inPlayOrder(ch("a", "b"), []))).toEqual(["a", "b"]);
    // A removed channel's id is just skipped.
    expect(ids(inPlayOrder(ch("a", "b"), ["gone", "b"]))).toEqual(["b", "a"]);
  });
});

describe("movePlayChannel", () => {
  it("saves the new order for every window, and survives a reload", () => {
    const { result } = renderHook(() => usePlayOrder());
    expect(result.current).toEqual([]);
    act(() => movePlayChannel(["a", "b", "c"], "a", "c", true));
    expect(result.current).toEqual(["b", "c", "a"]);
    expect(JSON.parse(localStorage.getItem("gg.play.order")!)).toEqual(["b", "c", "a"]);
    act(() => movePlayChannel(["b", "c", "a"], "a", "b", false));
    expect(result.current).toEqual(["a", "b", "c"]);
  });
});
