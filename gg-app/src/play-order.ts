import { useSyncExternalStore } from "react";
import { placed } from "./session-marks";

// The order you dragged Play's channels into: kept on this computer and shared
// by every window (localStorage, synced by the `storage` event), as Code's pins are.

const ORDER_KEY = "gg.play.order";
const NONE: readonly string[] = [];

function parse(raw: string | null): readonly string[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : NONE;
  } catch {
    return NONE;
  }
}

// Re-read whenever the stored text changes, so the snapshot stays one array until it does.
let stored: string | null | undefined;
let order: readonly string[] = NONE;
const listeners = new Set<() => void>();

function current(): readonly string[] {
  let raw: string | null;
  try {
    raw = localStorage.getItem(ORDER_KEY);
  } catch {
    return order;
  }
  if (raw !== stored) {
    stored = raw;
    order = parse(raw);
  }
  return order;
}

function write(next: readonly string[]): void {
  order = next;
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(next));
    stored = localStorage.getItem(ORDER_KEY);
  } catch {
    // Storage unavailable: keep the order for this window only.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key === null || e.key === ORDER_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePlayOrder(): readonly string[] {
  return useSyncExternalStore(subscribe, current);
}

/** Pure: channels in the order you put them; ones you never moved follow, as they came. */
export function inPlayOrder<T extends { readonly id: string }>(
  channels: readonly T[],
  saved: readonly string[],
): T[] {
  const rank = (c: T): number => {
    const i = saved.indexOf(c.id);
    return i < 0 ? saved.length : i;
  };
  return channels
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .map(({ c }) => c);
}

/** Move channel `id` next to `target` in the order shown (`shown`: every channel's id). */
export function movePlayChannel(
  shown: readonly string[],
  id: string,
  target: string,
  after: boolean,
): void {
  write(placed(shown, id, target, after));
}
