import { useSyncExternalStore } from "react";

// How many sessions each project lists in the sidebar: the newest few, more
// after each "Show more". Kept on this computer and shared by every window
// (localStorage, synced by the `storage` event), like the folds.

const DEPTH_KEY = "gg-sidebar-depth";
/** What a project lists before "Show more". */
export const SIDEBAR_SESSIONS = 3;
/** How many more each "Show more" lists. */
export const SHOW_MORE_STEP = 10;
/** The deepest a project's list goes; search reaches the rest. */
export const MAX_SIDEBAR_DEPTH = 100;

const norm = (p: string): string => p.replace(/[\\/]+$/, "");

function read(): ReadonlyMap<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(DEPTH_KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null) return new Map();
    return new Map(
      Object.entries(raw).filter(
        (e): e is [string, number] =>
          typeof e[1] === "number" && e[1] > SIDEBAR_SESSIONS && e[1] <= MAX_SIDEBAR_DEPTH,
      ),
    );
  } catch {
    return new Map();
  }
}

let depths: ReadonlyMap<string, number> | null = null;
const listeners = new Set<() => void>();
const current = (): ReadonlyMap<string, number> => (depths ??= read());

function write(next: Map<string, number>): void {
  depths = next;
  try {
    localStorage.setItem(DEPTH_KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    // Storage unavailable: keep it for this window only.
  }
  listeners.forEach((l) => l());
}

/** Pure: how many sessions a project lists. */
export function depthOf(depthMap: ReadonlyMap<string, number>, project: string): number {
  return depthMap.get(norm(project)) ?? SIDEBAR_SESSIONS;
}

/** List the next {@link SHOW_MORE_STEP} of a project's sessions. */
export function showMoreSessions(project: string): void {
  const next = new Map(read());
  next.set(norm(project), Math.min(MAX_SIDEBAR_DEPTH, depthOf(next, project) + SHOW_MORE_STEP));
  write(next);
}

/** Back to the newest few. */
export function showFewerSessions(project: string): void {
  const next = new Map(read());
  if (!next.delete(norm(project))) return;
  write(next);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== DEPTH_KEY) return;
    depths = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSidebarDepths(): ReadonlyMap<string, number> {
  return useSyncExternalStore(subscribe, current);
}
