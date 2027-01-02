import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

// While the pointer is at work in the session list its rows keep their places,
// so one never slides away under a click. What changed meanwhile (a session
// started, finished or needs you) shows on its row at once, and the list
// settles once the pointer leaves or rests.

/** How long a resting pointer still holds the list. */
export const REST_MS = 4000;

/**
 * Pure: `rows` in the places they had in `order`. One not in it goes last,
 * unless it's `free` (the session just opened here), which goes where it belongs.
 */
export function keepOrder<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  order: ReadonlyMap<string, number> | null,
  free: (row: T) => boolean = () => false,
): readonly T[] {
  if (!order) return rows;
  const at = (row: T): number | undefined => order.get(keyOf(row));
  const known = rows.filter((r) => at(r) !== undefined).sort((a, b) => at(a)! - at(b)!);
  let next = 0;
  const placed = rows
    .filter((r) => at(r) !== undefined || free(r))
    .map((r) => (at(r) === undefined ? r : known[next++]!));
  return [...placed, ...rows.filter((r) => at(r) === undefined && !free(r))];
}

/** Each key's index. */
export const orderOf = (keys: readonly string[]): ReadonlyMap<string, number> =>
  new Map(keys.map((k, i) => [k, i]));

/**
 * What `read` said when the pointer began moving in `root`, until it leaves or
 * rests; else null. A change in `deps` (your own: a pin, a sort, a drag) drops it.
 */
export function useSteady<T>(
  root: RefObject<HTMLElement | null>,
  deps: readonly unknown[],
  read: () => T,
): T | null {
  const [held, setHeld] = useState<{ deps: readonly unknown[]; value: T } | null>(null);
  const same = held !== null && held.deps.every((d, i) => Object.is(d, deps[i]));
  const latest = useRef({ deps, read, same });
  useLayoutEffect(() => {
    latest.current = { deps, read, same };
  });
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    let timer: number | undefined;
    const release = (): void => {
      window.clearTimeout(timer);
      setHeld(null);
    };
    const hold = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(release, REST_MS);
      const now = latest.current;
      if (!now.same) setHeld({ deps: now.deps, value: now.read() });
    };
    const holds = ["pointermove", "pointerdown", "wheel"] as const;
    for (const type of holds) box.addEventListener(type, hold, { passive: true });
    box.addEventListener("pointerleave", release);
    return () => {
      window.clearTimeout(timer);
      for (const type of holds) box.removeEventListener(type, hold);
      box.removeEventListener("pointerleave", release);
    };
  }, [root]);
  return same ? held.value : null;
}
