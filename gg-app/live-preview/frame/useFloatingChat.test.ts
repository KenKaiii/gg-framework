// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { dragPosition, useFloatingChat } from "./useFloatingChat";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("moves by the pointer delta and clamps the entire chat at every edge", () => {
  const center = dragPosition({ x: 1, y: 1 }, -300, -200, 600, 400);
  expect(center).toEqual({ x: 0.5, y: 0.5 });
  expect(dragPosition(center, -600, 300, 600, 400)).toEqual({ x: 0, y: 1 });
  expect(dragPosition(center, 600, -300, 600, 400)).toEqual({ x: 1, y: 0 });
  expect(dragPosition(center, -600, -300, 0, 0)).toEqual(center);
});

it("updates the clickable area when an anchored popup moves without resizing", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const post = vi.fn();
  const bridge = { post, setOrigins: vi.fn(), onMessage: vi.fn() };
  function Chat() {
    const { rootRef } = useFloatingChat(bridge, true);
    return createElement("div", { ref: rootRef });
  }
  const surface = document.createElement("div");
  surface.className = "floating-surface";
  const popup = document.createElement("div");
  surface.append(popup);
  document.body.append(surface);
  Object.defineProperty(popup, "offsetLeft", { get: () => parseFloat(popup.style.left) });
  popup.style.left = "30px";
  try {
    render(createElement(Chat));
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ width: 46 }));
    popup.style.left = "100px";
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ width: 116 })),
    );
  } finally {
    surface.remove();
  }
});
