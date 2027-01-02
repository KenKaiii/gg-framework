// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TAIL_FIRST_ROWS, TAIL_STEP_ROWS, useTailFirst } from "./useTailFirst";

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
  it("mounts a long reloaded transcript's newest rows first, then a few more each frame", () => {
    const onExpand = vi.fn();
    const { result, rerender } = renderHook(
      ({ items, epoch }) => useTailFirst(items, epoch, onExpand),
      { initialProps: { items: [] as number[], epoch: 0 } },
    );
    rerender({ items: rows(100), epoch: 1 });
    expect(result.current).toEqual(rows(100).slice(-TAIL_FIRST_ROWS));
    onExpand.mockClear();
    flushFrame();
    expect(result.current).toHaveLength(TAIL_FIRST_ROWS + TAIL_STEP_ROWS);
    // Older rows landed above: the view goes back to the bottom.
    expect(onExpand).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 100 / TAIL_STEP_ROWS; i++) flushFrame();
    expect(result.current).toEqual(rows(100));
  });

  it("mounts more at once while the newest rows don't fill the view", () => {
    let mounted = 0;
    const { result, rerender } = renderHook(
      ({ items, epoch }) => {
        const shown = useTailFirst(
          items,
          epoch,
          () => {},
          () => mounted >= 3 * TAIL_STEP_ROWS,
        );
        mounted = shown.length;
        return shown;
      },
      { initialProps: { items: [] as number[], epoch: 0 } },
    );
    rerender({ items: rows(100), epoch: 1 });
    // Before any frame: grown in the same commit until the view is full.
    expect(result.current.length).toBeGreaterThanOrEqual(3 * TAIL_STEP_ROWS);
    expect(result.current.length).toBeLessThan(3 * TAIL_STEP_ROWS + TAIL_STEP_ROWS);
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

  it("shows live rows once a long load has finished mounting", () => {
    const { result, rerender } = renderHook(
      ({ items, epoch }) => useTailFirst(items, epoch, () => {}),
      { initialProps: { items: [] as number[], epoch: 0 } },
    );
    rerender({ items: rows(80), epoch: 1 });
    for (let i = 0; i < 10; i++) flushFrame();
    rerender({ items: rows(81), epoch: 1 });
    expect(result.current).toHaveLength(81);
  });
});

it("mounts the reader's whole page on the first render of a return", () => {
  const { result, rerender } = renderHook(
    ({ epoch }) =>
      useTailFirst(
        rows(100),
        epoch,
        () => {},
        () => true,
        true,
      ),
    { initialProps: { epoch: 1 } },
  );
  rerender({ epoch: 2 });
  expect(result.current).toEqual(rows(100));
  expect(frames).toHaveLength(0);
});
