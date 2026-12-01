import { useEffect, useRef, useSyncExternalStore } from "react";
import type { BackgroundSession, WindowSession } from "./agent";
import { sessionKey } from "./session-marks";
import { useWindowFocused } from "./useWindowFocused";

// Sessions that finished while nobody was looking: listed bright until opened.
// Kept on this computer and shared by every window (localStorage, synced by
// the `storage` event), like the sidebar's pins.

const UNREAD_KEY = "gg-sidebar-unread";

function read(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(UNREAD_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : []);
  } catch {
    return new Set();
  }
}

let unread: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();
const current = (): ReadonlySet<string> => (unread ??= read());

function update(change: (set: Set<string>) => boolean): void {
  // Read afresh: another window may have written since this one last looked.
  const next = read();
  if (!change(next)) {
    unread = next;
    return;
  }
  unread = next;
  try {
    localStorage.setItem(UNREAD_KEY, JSON.stringify(Array.from(next)));
  } catch {
    // Storage unavailable: keep it for this window only.
  }
  listeners.forEach((l) => l());
}

export function markUnread(path: string): void {
  const key = sessionKey(path);
  update((set) => {
    if (set.has(key)) return false;
    set.add(key);
    return true;
  });
}

export function markRead(path: string): void {
  const key = sessionKey(path);
  if (!current().has(key)) return;
  update((set) => set.delete(key));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== UNREAD_KEY) return;
    unread = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useUnreadSessions(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, current);
}

/** Who has a session and whether it's working: a window's label, or null in the background. */
export type SessionPresence = ReadonlyMap<string, { owner: string | null; working: boolean }>;

/** Pure: every session open in a window or held in the background (working, or waiting on you). */
export function sessionPresence(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
): SessionPresence {
  const map = new Map<string, { owner: string | null; working: boolean }>();
  for (const b of background) {
    if (b.sessionPath)
      map.set(sessionKey(b.sessionPath), { owner: null, working: b.status !== "ask" });
  }
  for (const w of windows) {
    if (!w.sessionPath) continue;
    const key = sessionKey(w.sessionPath);
    // A window that only opened a background session still reports idle; it's working.
    const working = w.status === "run" || (w.status === "idle" && map.get(key)?.working === true);
    map.set(key, { owner: w.label, working });
  }
  return map;
}

/**
 * Pure: which sessions just stopped working, and whether each is now unread.
 * A window decides for its own sessions (read if it's focused); a session that
 * finished in the background is unread. Another window's sessions are its own.
 */
export function finishedSessions(
  prev: SessionPresence,
  next: SessionPresence,
  self: string,
  focused: boolean,
): { read: string[]; unread: string[] } {
  const read: string[] = [];
  const unread: string[] = [];
  for (const [key, was] of prev) {
    if (!was.working) continue;
    const now = next.get(key);
    if (now?.working) continue;
    const owner = now ? now.owner : was.owner;
    if (owner === self) (focused ? read : unread).push(key);
    else if (owner === null) unread.push(key);
  }
  return { read, unread };
}

/**
 * Keeps the unread marks current from this window: a session that stops
 * working where nobody is looking turns unread, and the session this window
 * shows is read whenever the window has focus.
 */
export function useUnreadTracking(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
  self: string,
): void {
  const focused = useWindowFocused();
  const prev = useRef<SessionPresence>(new Map());
  useEffect(() => {
    const next = sessionPresence(windows, background);
    const { read, unread } = finishedSessions(prev.current, next, self, focused);
    prev.current = next;
    unread.forEach(markUnread);
    read.forEach(markRead);
  }, [windows, background, self, focused]);
  const own = windows.find((w) => w.label === self)?.sessionPath ?? null;
  useEffect(() => {
    if (focused && own) markRead(own);
  }, [focused, own]);
}
