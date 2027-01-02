import { useEffect, useRef, useSyncExternalStore } from "react";
import type { BackgroundSession, PlayChannelState, WindowSession } from "./agent";
import { atLatestFile, latestFile, useContinuations } from "./session-continuations";
import { sessionKey } from "./session-marks";
import { needsYou } from "./session-status";
import { isUnread } from "./sidebar-now";
import type { SidebarSession, SidebarView } from "./useWindowSessions";
import { useWindowFocused } from "./useWindowFocused";

// Sessions that finished while nobody was looking: listed bright until opened.
// Kept on this computer and shared by every window (localStorage, synced by
// the `storage` event), like the sidebar's pins.

const UNREAD_KEY = "gg-sidebar-unread";
// Which list each unread session sits in, so the rail can mark that mode.
const VIEWS_KEY = "gg-sidebar-unread-views";
// Play's channels are marked too, as `play:<id>`.
export type UnreadView = SidebarView | "play";
const VIEWS: readonly UnreadView[] = ["code", "chat", "goal", "motion", "play"];
// Only the newest marks are kept: old ones pile up on sessions no list reaches any more.
const MAX_MARKS = 100;
const PLAY_KEY = "play:";
const playKey = (channelId: string): string => `${PLAY_KEY}${channelId}`;

interface Unread {
  keys: Set<string>;
  views: Map<string, UnreadView>;
}

function read(): Unread {
  const keys = new Set<string>();
  const views = new Map<string, UnreadView>();
  try {
    const raw = JSON.parse(localStorage.getItem(UNREAD_KEY) ?? "[]") as unknown;
    if (Array.isArray(raw))
      raw.slice(-MAX_MARKS).forEach((p) => typeof p === "string" && keys.add(p));
    const rawViews = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "{}") as unknown;
    if (rawViews && typeof rawViews === "object") {
      for (const [key, view] of Object.entries(rawViews as Record<string, unknown>)) {
        if (keys.has(key) && VIEWS.includes(view as UnreadView)) views.set(key, view as UnreadView);
      }
    }
  } catch {
    // Unreadable: start clean.
  }
  return { keys, views };
}

export interface UnreadSnapshot {
  keys: ReadonlySet<string>;
  views: ReadonlySet<UnreadView>;
  viewOf: ReadonlyMap<string, UnreadView>;
}
type Snapshot = UnreadSnapshot;

const snapshotOf = (u: Unread): Snapshot => ({
  keys: u.keys,
  views: new Set(u.views.values()),
  viewOf: u.views,
});

let unread: Snapshot | null = null;
const listeners = new Set<() => void>();
const current = (): Snapshot => (unread ??= snapshotOf(read()));

function update(change: (u: Unread) => boolean): void {
  // Read afresh: another window may have written since this one last looked.
  const next = read();
  if (!change(next)) {
    unread = snapshotOf(next);
    return;
  }
  unread = snapshotOf(next);
  try {
    localStorage.setItem(UNREAD_KEY, JSON.stringify(Array.from(next.keys)));
    localStorage.setItem(VIEWS_KEY, JSON.stringify(Object.fromEntries(next.views)));
  } catch {
    // Storage unavailable: keep it for this window only.
  }
  listeners.forEach((l) => l());
}

/** `view`: the list it's in, which the rail marks until it's read. */
export function markUnread(path: string, view?: UnreadView): void {
  const key = sessionKey(path);
  update((u) => {
    if (u.keys.has(key) && (!view || u.views.get(key) === view)) return false;
    u.keys.add(key);
    if (view) u.views.set(key, view);
    return true;
  });
}

export function markRead(path: string): void {
  const key = sessionKey(path);
  if (!current().keys.has(key)) return;
  update((u) => {
    u.views.delete(key);
    return u.keys.delete(key);
  });
}

/** The sessions marked unread now. */
export const unreadKeys = (): ReadonlySet<string> => current().keys;

/**
 * A mode's list was read: drop its marks (of those in `marked`, set before the
 * read) on sessions it doesn't have, as no row is left to open and clear them.
 */
export function clearUnlisted(
  view: UnreadView,
  listed: readonly string[],
  marked: ReadonlySet<string>,
): void {
  if (listed.length === 0) return;
  const have = new Set(listed.map(sessionKey));
  const gone = [...marked].filter((key) => current().viewOf.get(key) === view && !have.has(key));
  gone.forEach(markRead);
}

/** Marks follow their conversations to the files a compaction moved them to. */
function moveMarks(continued: ReadonlyMap<string, string>): void {
  const moved = [...current().keys].filter((key) => continued.has(key));
  if (moved.length === 0) return;
  update((u) => {
    for (const key of moved) {
      const to = sessionKey(latestFile(key, continued));
      const view = u.views.get(key);
      if (!u.keys.delete(key)) continue;
      u.views.delete(key);
      u.keys.add(to);
      if (view) u.views.set(to, view);
    }
    return true;
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== UNREAD_KEY && e.key !== VIEWS_KEY) return;
    unread = snapshotOf(read());
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useUnreadSessions(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => current().keys);
}

/** The lists holding a session that finished unseen: the rail marks their modes. */
export function useUnreadViews(): ReadonlySet<UnreadView> {
  return useSyncExternalStore(subscribe, () => current().views);
}

export function useUnreadSnapshot(): UnreadSnapshot {
  return useSyncExternalStore(subscribe, current);
}

/**
 * Pure: the modes the rail dots. Code's dot follows the rows Code lists, as its
 * Now does: a mark on a session too old to be listed can't be opened to clear it.
 */
export function railUnread(
  u: UnreadSnapshot,
  codeRows: readonly SidebarSession[],
): ReadonlySet<UnreadView> {
  const modes = new Set(u.views);
  modes.delete("code");
  const listed = codeRows.some(
    (s) => isUnread(s, u.keys) && (u.viewOf.get(sessionKey(s.path!)) ?? "code") === "code",
  );
  if (listed) modes.add("code");
  return modes;
}

/** Pure: Play channels whose work just ended (working, now idle) where `watching` isn't. */
export function finishedChannels(
  prev: ReadonlyMap<string, PlayChannelState["status"]>,
  next: ReadonlyMap<string, PlayChannelState["status"]>,
  watching: string | null,
): string[] {
  const done: string[] = [];
  for (const [id, was] of prev) {
    if (was === "working" && next.get(id) === "idle" && id !== watching) done.push(id);
  }
  return done;
}

/**
 * Keeps Play's mark current from this window: a channel that finishes while
 * nobody watches its captain is unread until a focused window shows it.
 * `watching`: the channel this window shows with focus, or null.
 */
export function usePlayUnreadTracking(
  channels: readonly PlayChannelState[] | undefined,
  watching: string | null,
): void {
  const prev = useRef<ReadonlyMap<string, PlayChannelState["status"]> | null>(null);
  useEffect(() => {
    if (!channels) return;
    const next = new Map(channels.map((c) => [c.id, c.status] as const));
    if (prev.current) {
      for (const id of finishedChannels(prev.current, next, watching)) {
        markUnread(playKey(id), "play");
      }
    } else {
      // First list: drop marks of channels removed since.
      for (const key of current().keys) {
        if (key.startsWith(PLAY_KEY) && !next.has(key.slice(PLAY_KEY.length))) markRead(key);
      }
    }
    for (const id of prev.current?.keys() ?? []) if (!next.has(id)) markRead(playKey(id));
    prev.current = next;
    // Another window may have marked it as it finished: the one showing it clears it.
    if (watching) markRead(playKey(watching));
  }, [channels, watching]);
}

interface Presence {
  owner: string | null;
  working: boolean;
  view: SidebarView;
  /** A background session's live id, the same whichever file it's in. */
  liveId?: string;
}

/** Who has a session and whether it's working: a window's label, or null in the background. */
export type SessionPresence = ReadonlyMap<string, Presence>;

/**
 * Pure: every session open in a window or held in the background (working, or
 * waiting on you). `prev` keeps a goal a goal once its window lets it go: the
 * background reports its coordinator as plain code.
 */
export function sessionPresence(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
  prev?: SessionPresence,
): SessionPresence {
  const map = new Map<string, Presence>();
  for (const b of background) {
    if (!b.sessionPath) continue;
    const key = sessionKey(b.sessionPath);
    const view: SidebarView =
      prev?.get(key)?.view === "goal"
        ? "goal"
        : b.mode === "chat" || b.mode === "motion"
          ? b.mode
          : "code";
    map.set(key, {
      owner: null,
      working: !needsYou(b.status ?? "run"),
      view,
      liveId: b.sessionId,
    });
  }
  for (const w of windows) {
    // Play keeps its own unread counts; its sessions aren't any mode's rows.
    if (!w.sessionPath || w.mode === "play") continue;
    const key = sessionKey(w.sessionPath);
    // A window that only opened a background session still reports idle; it's working.
    const working = w.status === "run" || (w.status === "idle" && map.get(key)?.working === true);
    map.set(key, { owner: w.label, working, view: w.mode });
  }
  return map;
}

/** Pure: a background session missing from `next` only because a compaction moved it to a new file. */
export const movedFile = (was: Presence, next: SessionPresence): boolean =>
  was.liveId !== undefined && [...next.values()].some((p) => p.liveId === was.liveId);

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
    if (now?.working || (!now && movedFile(was, next))) continue;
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
  const continued = useContinuations();
  const prev = useRef<SessionPresence>(new Map());
  useEffect(() => {
    moveMarks(continued);
    const before: SessionPresence = new Map(
      [...prev.current].map(([key, p]) => [sessionKey(latestFile(key, continued)), p]),
    );
    const next = sessionPresence(
      windows.map((w) => atLatestFile(w, continued)),
      background.map((b) => atLatestFile(b, continued)),
      before,
    );
    const { read, unread } = finishedSessions(before, next, self, focused);
    unread.forEach((key) => markUnread(key, next.get(key)?.view ?? before.get(key)?.view));
    prev.current = next;
    read.forEach(markRead);
  }, [windows, background, self, focused, continued]);
  const reported = windows.find((w) => w.label === self)?.sessionPath ?? null;
  const own = reported && latestFile(reported, continued);
  useEffect(() => {
    if (focused && own) markRead(own);
  }, [focused, own]);
}
