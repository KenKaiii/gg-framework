import { useSyncExternalStore } from "react";

/**
 * A list's order as you dragged it: kept on this computer and shared by every
 * window (localStorage, synced by the `storage` event).
 */
export interface SavedOrder {
  readonly current: () => readonly string[];
  readonly write: (next: readonly string[]) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const NONE: readonly string[] = [];

function parse(raw: string | null): readonly string[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : NONE;
  } catch {
    return NONE;
  }
}

export function savedOrder(key: string): SavedOrder {
  // Re-read whenever the stored text changes, so the snapshot stays one array until it does.
  let stored: string | null | undefined;
  let order: readonly string[] = NONE;
  const listeners = new Set<() => void>();
  return {
    current: () => {
      let raw: string | null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        return order;
      }
      if (raw !== stored) {
        stored = raw;
        order = parse(raw);
      }
      return order;
    },
    write: (next) => {
      order = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
        stored = localStorage.getItem(key);
      } catch {
        // Storage unavailable: keep the order for this window only.
      }
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      const onStorage = (e: StorageEvent): void => {
        if (e.key === null || e.key === key) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}

export function useSavedOrder(order: SavedOrder): readonly string[] {
  return useSyncExternalStore(order.subscribe, order.current);
}
