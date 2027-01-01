import type { ReadingBookmark } from "./transcript-window";
import { continuesSession } from "./session-continuations";
import { sessionKey } from "./session-marks";

/**
 * The last few transcripts this window showed, by session file, so switching
 * back to one paints it at once while the fresh copy loads behind it. Memory
 * only: it lasts as long as the window.
 */
interface ParkedView {
  key: number;
  nodes: number;
}
interface Entry<T> {
  items: readonly T[];
  bytes: number;
  at: number;
  view?: ParkedView;
}

export function createTranscriptCache<T>(
  limit: number,
  maxBytes = 12 * 1024 * 1024,
  maxNodes = 12000,
) {
  const entries = new Map<string, Entry<T>>();
  const current = (key: string, activeMs?: number) => {
    const entry = entries.get(key);
    return entry && activeMs && activeMs > entry.at ? undefined : entry;
  };
  return {
    has: (path: string, activeMs?: number) => current(sessionKey(path), activeMs) !== undefined,
    remember(sessionPath: string, items: readonly T[], view?: ParkedView) {
      const key = sessionKey(sessionPath);
      entries.delete(key);
      if (!items.length || (view && view.nodes > maxNodes)) return;
      let bytes = 0;
      for (const item of items) {
        bytes += JSON.stringify(item).length * 2;
        if (bytes > maxBytes) return;
      }
      entries.set(key, { items, bytes, at: Date.now(), view });
      const newest = Array.from(entries).reverse();
      let nodes = 0,
        total = 0,
        views = 0;
      newest.forEach(([file, entry], i) => {
        total += entry.bytes;
        if (i >= limit || total > maxBytes) entries.delete(file);
        else if (entry.view) {
          nodes += entry.view.nodes;
          if (++views > 4 || nodes > maxNodes) entry.view = undefined;
        }
      });
    },
    recall(sessionPath: string, activeMs?: number) {
      const key = sessionKey(sessionPath);
      const entry = current(key, activeMs);
      if (!entry) return undefined;
      entries.delete(key);
      entries.set(key, entry);
      return entry.items;
    },
    takeView(sessionPath: string, items: readonly T[] | undefined) {
      const key = sessionKey(sessionPath);
      const entry = entries.get(key);
      entries.delete(key);
      return entry && entry.items[0] === items?.[0] ? entry.view?.key : undefined;
    },
    parked: () =>
      Array.from(entries.values()).flatMap((entry) => (entry.view ? [entry.view.key] : [])),
  };
}

export interface Conversation {
  path: string;
  conversationId?: string;
}

export function sameConversation(a: Conversation, b: Conversation): boolean {
  return a.conversationId && b.conversationId
    ? a.conversationId === b.conversationId
    : sessionKey(a.path) === sessionKey(b.path) ||
        continuesSession(a.path, b.path) ||
        continuesSession(b.path, a.path);
}

export function createBookmarks(limit = 64) {
  const saved = new Map<Conversation, ReadingBookmark>();
  const key = (session: Conversation) =>
    Array.from(saved.keys()).find((s) => sameConversation(s, session));
  return {
    save(session: Conversation, place: ReadingBookmark | null) {
      const previous = key(session);
      if (previous) saved.delete(previous);
      if (place) saved.set(session, place);
      if (saved.size > limit) saved.delete(saved.keys().next().value!);
    },
    get(session: Conversation) {
      const found = key(session);
      return found && saved.get(found);
    },
  };
}
