// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TAIL_FIRST_ROWS, useTailFirst } from "./useTailFirst";

let frames: FrameRequestCallback[] = [];
const flushFrame = () =>
  act(() => {
    const now = frames;
    frames = [];
    for (const cb of now) cb(0);
  });

beforeEach(() => {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("useTailFirst", () => {
  it("mounts a long reloaded transcript's newest rows first, the rest two frames on", () => {
    const onExpand = vi.fn();
    const { result, rerender } = renderHook(
      ({ items, epoch }) => useTailFirst(items, epoch, onExpand),
      { initialProps: { items: [] as number[], epoch: 0 } },
    );
    rerender({ items: rows(100), epoch: 1 });
    expect(result.current).toEqual(rows(100).slice(-TAIL_FIRST_ROWS));
    flushFrame();
    expect(result.current).toHaveLength(TAIL_FIRST_ROWS);
    onExpand.mockClear();
    flushFrame();
    expect(result.current).toEqual(rows(100));
    // Older rows landed above: the view goes back to the bottom.
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("mounts a short transcript whole, and live rows as they come", () => {
    const { result, rerender } = renderHook(
      ({ items, epoch }) => useTailFirst(items, epoch, () => {}),
      { initialProps: { items: [] as number[], epoch: 0 } },
    );
    rerender({ items: rows(30), epoch: 1 });
    expect(result.current).toHaveLength(30);
    // Rows arriving live (no reload) never hold back.
    rerender({ items: rows(200), epoch: 1 });
    expect(result.current).toHaveLength(200);
  });
});
