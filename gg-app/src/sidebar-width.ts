import { useSyncExternalStore } from "react";

// The session list's width, dragged on its edge: kept on this computer and
// shared by every window (localStorage, synced by the `storage` event).

const KEY = "gg-sidebar-width";
export const SIDE_MIN = 242;
export const SIDE_MAX = 400;
/** `--side-w` in App.css. */
export const SIDE_DEFAULT = 248;
/** One arrow key press on the divider. */
export const SIDE_STEP = 8;

export const clampSideWidth = (w: number): number =>
  Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));

function read(): number {
  try {
    const raw = Number(localStorage.getItem(KEY));
    return raw ? clampSideWidth(raw) : SIDE_DEFAULT;
  } catch {
    return SIDE_DEFAULT;
  }
}

let width: number | null = null;
const listeners = new Set<() => void>();
const current = (): number => (width ??= read());

export function setSidebarWidth(next: number | null): void {
  width = next === null ? SIDE_DEFAULT : clampSideWidth(next);
  try {
    if (next === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(width));
  } catch {
    // Storage unavailable: this window keeps the width.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== KEY) return;
    width = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSidebarWidth(): number {
  return useSyncExternalStore(subscribe, current);
}
