// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useStableProps } from "./stable-props";

describe("useStableProps", () => {
  it("keeps the same props while only callbacks change, and calls the latest", () => {
    const calls: string[] = [];
    const { result, rerender } = renderHook(
      ({ label, tag }: { label: string; tag: string }) =>
        useStableProps({ label, onPick: () => calls.push(tag) }),
      { initialProps: { label: "a", tag: "first" } },
    );
    const first = result.current;
    rerender({ label: "a", tag: "second" });
    expect(result.current).toBe(first);
    result.current.onPick();
    expect(calls).toEqual(["second"]);
    rerender({ label: "b", tag: "third" });
    expect(result.current).not.toBe(first);
    expect(result.current.onPick).toBe(first.onPick);
  });
});
