import { useSyncExternalStore } from "react";

// Pinned and archived sessions, and pinned projects: how the sidebar orders and
// hides its rows, kept
// on this computer and shared by every window (localStorage, synced by the
// `storage` event). The session files themselves are untouched.

const PINNED_KEY = "gg-sidebar-pinned";
const ARCHIVED_KEY = "gg-sidebar-archived";
const SHOW_ARCHIVED_KEY = "gg-sidebar-show-archived";
const PINNED_PROJECTS_KEY = "gg-sidebar-pinned-projects";

export interface SessionMarks {
  readonly pinned: ReadonlySet<string>;
  readonly archived: ReadonlySet<string>;
  /** Archived rows are listed (dimmed) instead of hidden. */
  readonly showArchived: boolean;
  /** Project folders listed under Pinned, in the order the user put them. */
  readonly pinnedProjects: readonly string[];
}

/** One session whatever its storage: an archive (`.jsonl.gz`) opens as its plain `.jsonl`. */
export const sessionKey = (p: string): string =>
  p.replace(/[\\/]+$/, "").replace(/\.jsonl\.gz$/, ".jsonl");

export const NO_MARKS: SessionMarks = {
  pinned: new Set(),
  archived: new Set(),
  showArchived: false,
  pinnedProjects: [],
};

function readSet(key: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : []);
  } catch {
    return new Set();
  }
}

function read(): SessionMarks {
  try {
    return {
      pinned: readSet(PINNED_KEY),
      archived: readSet(ARCHIVED_KEY),
      showArchived: localStorage.getItem(SHOW_ARCHIVED_KEY) === "1",
      pinnedProjects: [...readSet(PINNED_PROJECTS_KEY)],
    };
  } catch {
    return NO_MARKS;
  }
}

let marks: SessionMarks | null = null;
const listeners = new Set<() => void>();
const current = (): SessionMarks => (marks ??= read());

function write(next: SessionMarks): void {
  marks = next;
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(Array.from(next.pinned)));
    localStorage.setItem(ARCHIVED_KEY, JSON.stringify(Array.from(next.archived)));
    localStorage.setItem(SHOW_ARCHIVED_KEY, next.showArchived ? "1" : "0");
    localStorage.setItem(PINNED_PROJECTS_KEY, JSON.stringify(next.pinnedProjects));
  } catch {
    // Storage unavailable: keep the marks for this window only.
  }
  listeners.forEach((l) => l());
}

function toggled(set: ReadonlySet<string>, key: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

export function setPinned(path: string, on: boolean): void {
  const m = current();
  write({ ...m, pinned: toggled(m.pinned, sessionKey(path), on) });
}

export function setArchived(path: string, on: boolean): void {
  const m = current();
  const key = sessionKey(path);
  // Archiving unpins: a hidden row has no place at the top.
  write({
    ...m,
    archived: toggled(m.archived, key, on),
    pinned: on ? toggled(m.pinned, key, false) : m.pinned,
  });
}

export function setProjectPinned(path: string, on: boolean): void {
  const m = current();
  const rest = m.pinnedProjects.filter((p) => p !== path);
  write({ ...m, pinnedProjects: on ? [...rest, path] : rest });
}

/** Pure: `list` with `key` moved next to `target`, before it or after it. */
export function placed(
  list: readonly string[],
  key: string,
  target: string,
  after: boolean,
): string[] {
  if (key === target || !list.includes(key) || !list.includes(target)) return [...list];
  const rest = list.filter((k) => k !== key);
  const at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

/** Reorder a pinned session or goal: the pins keep their order. */
export function movePinned(path: string, target: string, after: boolean): void {
  const m = current();
  const order = placed([...m.pinned], sessionKey(path), sessionKey(target), after);
  write({ ...m, pinned: new Set(order) });
}

export function moveProjectPinned(path: string, target: string, after: boolean): void {
  const m = current();
  write({ ...m, pinnedProjects: placed(m.pinnedProjects, path, target, after) });
}

export function setShowArchived(on: boolean): void {
  write({ ...current(), showArchived: on });
}

/** A goal's pin, kept with the sessions' (goals have no file of their own). */
export const goalPinKey = (id: string): string => `goal:${id}`;

/** A deleted goal leaves no pin behind. */
export function forgetGoal(id: string): void {
  const m = current();
  write({ ...m, pinned: toggled(m.pinned, goalPinKey(id), false) });
}

/** A deleted session leaves no marks behind. */
export function forgetSession(path: string): void {
  const m = current();
  const key = sessionKey(path);
  write({ ...m, pinned: toggled(m.pinned, key, false), archived: toggled(m.archived, key, false) });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    const keys = [PINNED_KEY, ARCHIVED_KEY, SHOW_ARCHIVED_KEY, PINNED_PROJECTS_KEY];
    if (e.key !== null && !keys.includes(e.key)) return;
    marks = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSessionMarks(): SessionMarks {
  return useSyncExternalStore(subscribe, current);
}

/**
 * Pure: a list in the sidebar's order: archived rows dropped (unless shown),
 * pinned rows first, each group keeping its recency order.
 */
export function arrangeByMarks<T>(
  rows: readonly T[],
  pathOf: (row: T) => string | null | undefined,
  m: SessionMarks,
): T[] {
  const keyOf = (row: T): string | null => {
    const p = pathOf(row);
    return p ? sessionKey(p) : null;
  };
  const kept = rows.filter((r) => {
    const k = keyOf(r);
    return m.showArchived || !k || !m.archived.has(k);
  });
  const pinned = kept.filter((r) => {
    const k = keyOf(r);
    return k !== null && m.pinned.has(k);
  });
  return [...pinned, ...kept.filter((r) => !pinned.includes(r))];
}
