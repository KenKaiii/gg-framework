import { sessionKey } from "./session-marks";

/**
 * The last few transcripts this window showed, by session file, so switching
 * back to one paints it at once while the fresh copy loads behind it. Memory
 * only: it lasts as long as the window.
 */
export interface TranscriptCache<T> {
  remember: (sessionPath: string, items: readonly T[]) => void;
  recall: (sessionPath: string) => readonly T[] | undefined;
}

export function createTranscriptCache<T>(limit: number): TranscriptCache<T> {
  const entries = new Map<string, readonly T[]>();
  return {
    remember(sessionPath, items) {
      const key = sessionKey(sessionPath);
      entries.delete(key);
      if (items.length === 0) return;
      entries.set(key, items);
      // Oldest first in a Map: drop from the front past the limit.
      while (entries.size > limit) entries.delete(entries.keys().next().value!);
    },
    recall(sessionPath) {
      const key = sessionKey(sessionPath);
      const items = entries.get(key);
      if (items === undefined) return undefined;
      entries.delete(key);
      entries.set(key, items);
      return items;
    },
  };
}
