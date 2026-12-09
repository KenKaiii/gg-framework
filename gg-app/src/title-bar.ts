import { invoke } from "@tauri-apps/api/core";
import { error as logError } from "@tauri-apps/plugin-log";

// macOS title-bar mouse handling, run before Tauri's own (its drag regions
// call AppKit's window drag, which macOS 27 ignores). A press on a drag region
// starts a drag the app runs itself (window_drag.rs); a double-click zooms
// with an animation the page redraws through (window_zoom.rs).

const ATTR = "data-tauri-drag-region";
const CLICKABLE = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL", "SUMMARY"]);
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "tab",
  "checkbox",
  "radio",
  "switch",
  "option",
]);

function clickable(el: HTMLElement): boolean {
  const editable = el.getAttribute("contenteditable");
  const tabindex = el.getAttribute("tabindex");
  return (
    CLICKABLE.has(el.tagName) ||
    (editable !== null && editable !== "false") ||
    (tabindex !== null && tabindex !== "-1") ||
    INTERACTIVE_ROLES.has(el.getAttribute("role") ?? "")
  );
}

/** Tauri's rule (drag.js): a bare/"true" attribute drags only on direct
 *  clicks, "deep" for its whole subtree, and controls without it block. */
export function isDragRegion(path: readonly EventTarget[]): boolean {
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    const attr = node.getAttribute(ATTR);
    if (attr === null) {
      if (clickable(node)) return false;
      continue;
    }
    if (attr === "false") return false;
    if (attr === "deep") return true;
    if (attr === "" || attr === "true") return node === path[0];
  }
  return false;
}

function call(command: string): void {
  void invoke(command).catch((e: unknown) => logError(`${command} failed: ${String(e)}`));
}

export function installTitleBar(target: Window = window): () => void {
  // macOS zooms on the second click's release, and only if the mouse stayed put.
  let pressed: { x: number; y: number } | null = null;
  const down = (e: MouseEvent): void => {
    if (e.button !== 0 || !isDragRegion(e.composedPath())) return;
    if (e.detail === 1) {
      e.preventDefault();
      e.stopImmediatePropagation();
      call("begin_window_drag");
    } else if (e.detail === 2) {
      e.stopImmediatePropagation();
      pressed = { x: e.clientX, y: e.clientY };
    }
  };
  const up = (e: MouseEvent): void => {
    if (e.button !== 0 || e.detail !== 2 || !pressed) return;
    const still = e.clientX === pressed.x && e.clientY === pressed.y;
    pressed = null;
    if (!still || !isDragRegion(e.composedPath())) return;
    e.stopImmediatePropagation();
    call("zoom_window");
  };
  target.addEventListener("mousedown", down, true);
  target.addEventListener("mouseup", up, true);
  return () => {
    target.removeEventListener("mousedown", down, true);
    target.removeEventListener("mouseup", up, true);
  };
}
