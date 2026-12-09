// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(() => Promise.resolve());
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...(a as [])) }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn() }));

import { installTitleBar, isDragRegion } from "./title-bar";

let off: () => void;
let strip: HTMLElement;
let title: HTMLElement;
let key: HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML = `
    <div id="strip" data-tauri-drag-region="true">
      <span id="title">gg-coder</span>
      <button id="key">+</button>
    </div>`;
  strip = document.getElementById("strip")!;
  title = document.getElementById("title")!;
  key = document.getElementById("key") as HTMLButtonElement;
  invoke.mockClear();
  off = installTitleBar(window);
});
afterEach(() => off());

const press = (el: Element, type: string, detail: number, x = 5, y = 5): MouseEvent => {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    detail,
    clientX: x,
    clientY: y,
  });
  el.dispatchEvent(e);
  return e;
};

describe("title bar", () => {
  it("follows Tauri's drag-region rule", () => {
    expect(isDragRegion([strip, document.body])).toBe(true);
    // A bare attribute drags only on direct clicks, and controls block.
    expect(isDragRegion([title, strip])).toBe(false);
    expect(isDragRegion([key, strip])).toBe(false);
    strip.setAttribute("data-tauri-drag-region", "deep");
    expect(isDragRegion([title, strip])).toBe(true);
    expect(isDragRegion([key, strip])).toBe(false);
  });

  it("starts the app's own drag on a press, and keeps Tauri's handler out of it", () => {
    const tauri = vi.fn();
    document.addEventListener("mousedown", tauri);
    const e = press(strip, "mousedown", 1);
    expect(invoke).toHaveBeenCalledWith("begin_window_drag");
    expect(e.defaultPrevented).toBe(true);
    expect(tauri).not.toHaveBeenCalled();
    document.removeEventListener("mousedown", tauri);
  });

  it("leaves presses on controls and text alone", () => {
    press(key, "mousedown", 1);
    press(title, "mousedown", 1);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("zooms on a double-click's release when the mouse stayed put", () => {
    press(strip, "mousedown", 2);
    press(strip, "mouseup", 2);
    expect(invoke).toHaveBeenCalledWith("zoom_window");
    invoke.mockClear();
    press(strip, "mousedown", 2, 5, 5);
    press(strip, "mouseup", 2, 40, 5);
    expect(invoke).not.toHaveBeenCalled();
  });
});
