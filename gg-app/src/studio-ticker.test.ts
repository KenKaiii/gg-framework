// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { subscribeTick } from "./studio-ticker";

let focused = true;

beforeEach(() => {
  focused = true;
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("asks for a display frame only when a tick is due", () => {
  const frames = vi.spyOn(globalThis, "requestAnimationFrame");
  const tick = vi.fn();
  const stop = subscribeTick(tick);
  vi.advanceTimersByTime(2000);
  expect(tick.mock.calls.length).toBeGreaterThanOrEqual(16);
  expect(frames.mock.calls.length).toBeLessThanOrEqual(tick.mock.calls.length + 1);
  stop();
});

it("rests while the window is behind, resumes in front, and stops with its last subscriber", () => {
  const tick = vi.fn();
  const stop = subscribeTick(tick);
  vi.advanceTimersByTime(500);
  focused = false;
  window.dispatchEvent(new Event("blur"));
  vi.advanceTimersByTime(200);
  const rested = tick.mock.calls.length;
  vi.advanceTimersByTime(1000);
  expect(tick).toHaveBeenCalledTimes(rested);
  focused = true;
  window.dispatchEvent(new Event("focus"));
  vi.advanceTimersByTime(500);
  expect(tick.mock.calls.length).toBeGreaterThan(rested);
  stop();
  const stopped = tick.mock.calls.length;
  vi.advanceTimersByTime(1000);
  expect(tick).toHaveBeenCalledTimes(stopped);
});
