// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useThreadScroll } from "./useThreadScroll";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("follows a growing working line unless the reader has scrolled up", () => {
  const observed = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private resized: () => void) {}
      observe(el: Element) {
        observed.set(el, this.resized);
      }
      disconnect() {
        observed.clear();
      }
    },
  );
  function Thread() {
    const { threadRef, onScroll, onWheel } = useThreadScroll();
    return createElement(
      "div",
      { ref: threadRef, onScroll, onWheel },
      createElement("div", { className: "turn-lane" }),
    );
  }
  const view = render(createElement(Thread));
  const thread = view.container.firstElementChild as HTMLElement;
  const resize = observed.get(thread.firstElementChild!)!;
  let height = 800;
  let top = 400;
  Object.defineProperties(thread, {
    scrollHeight: { get: () => height },
    clientHeight: { value: 400 },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, height - 400);
      },
    },
  });
  height += 90;
  resize();
  expect(top).toBe(490);
  fireEvent.wheel(thread, { deltaY: -50 });
  thread.scrollTop = 440;
  fireEvent.scroll(thread);
  height += 70;
  resize();
  expect(top).toBe(440);
  thread.scrollTop = 560;
  fireEvent.scroll(thread);
  height += 10;
  resize();
  expect(top).toBe(570);
  view.unmount();
  expect(observed.size).toBe(0);
});
