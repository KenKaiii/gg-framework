import { useLayoutEffect, useMemo, useState } from "react";

type Fn = (...args: never[]) => unknown;

/**
 * Props whose callbacks keep one identity for the component's life (each calls
 * the latest one), returned as the same object until a non-callback prop
 * changes. A memoized child then re-renders only when its data changes, not on
 * every render of the parent (a working session re-renders the app many times a second).
 * The set of keys must not change between renders.
 */
export function useStableProps<T extends object>(props: T): T {
  // The wrappers read the latest props when called, never during render.
  const [latest] = useState(() => holder(props));
  useLayoutEffect(() => {
    latest.set(props);
  });
  const [wrappers] = useState(() => new Map<string, Fn>());
  const entries = Object.entries(props) as [string, unknown][];
  // One key for all the data props: objects by identity, the rest by value.
  const key = entries
    .map(([name, value]) => `${name}=${typeof value === "function" ? "fn" : identity(value)}`)
    .join("|");
  return useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [name, value] of entries) {
      if (typeof value !== "function") {
        out[name] = value;
        continue;
      }
      let wrapper = wrappers.get(name);
      if (!wrapper) {
        wrapper = (...args: never[]) => (latest.get() as Record<string, Fn>)[name]?.(...args);
        wrappers.set(name, wrapper);
      }
      out[name] = wrapper;
    }
    return out as T;
    // `key` stands for every data prop; callbacks are reached through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

const ids = new WeakMap<object, number>();
let nextIdentity = 0;

/** A value's identity as text: objects get a number of their own, the rest stand for themselves. */
function identity(value: unknown): string {
  if (value === null || (typeof value !== "object" && typeof value !== "function"))
    return `${typeof value}:${String(value)}`;
  let id = ids.get(value);
  if (id === undefined) {
    id = ++nextIdentity;
    ids.set(value, id);
  }
  return `#${id}`;
}

/** A value that can be swapped later, read through `get`. */
function holder<T>(initial: T): { get: () => T; set: (value: T) => void } {
  let current = initial;
  return {
    get: () => current,
    set: (value) => {
      current = value;
    },
  };
}
