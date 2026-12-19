import { previewHistory, type HistoryPreview } from "./agent";
import { sessionKey } from "./session-marks";

// Sessions' transcripts fetched ahead of a click (the pointer resting on a
// sidebar row), so the click shows the chat at once while the session opens.

/** How long a preview stays current: a finished session's never changes, a working one's does. */
export const PREVIEW_FRESH_MS = { done: 60_000, working: 2_500 } as const;
/** The most previews kept; the oldest go first. */
const MAX_PREVIEWS = 16;

interface Entry {
  at: number;
  /** Set once the fetch lands. */
  value?: HistoryPreview | null;
  pending: Promise<HistoryPreview | null>;
}

const previews = new Map<string, Entry>();

const fresh = (entry: Entry | undefined, working: boolean, now: number): entry is Entry =>
  entry !== undefined &&
  now - entry.at <
    (working || entry.value?.progress ? PREVIEW_FRESH_MS.working : PREVIEW_FRESH_MS.done);

/** Fetch a session's preview unless a current one is in hand or on its way. */
export function prefetchPreview(
  sessionPath: string,
  cwd: string,
  working: boolean,
  now: number = Date.now(),
  fetch: typeof previewHistory = previewHistory,
): Promise<HistoryPreview | null> {
  const key = sessionKey(sessionPath);
  const hit = previews.get(key);
  if (fresh(hit, working, now)) return hit.pending;
  const entry: Entry = { at: now, pending: Promise.resolve(null) };
  entry.pending = fetch(sessionPath, cwd).then(
    (value) => {
      entry.value = value;
      return value;
    },
    () => {
      entry.value = null;
      return null;
    },
  );
  previews.delete(key);
  previews.set(key, entry);
  while (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value!);
  return entry.pending;
}

/** The current preview already in hand for a session, if any. */
export function readyPreview(
  sessionPath: string,
  working: boolean,
  now: number = Date.now(),
): HistoryPreview | undefined {
  const hit = previews.get(sessionKey(sessionPath));
  return fresh(hit, working, now) && hit.value ? hit.value : undefined;
}

// Once opened, the live session supersedes any pre-click snapshot, even a fresh one.
export function forgetPreview(path: string): void {
  previews.delete(sessionKey(path));
}

/** For tests. */
export function clearPreviews(): void {
  previews.clear();
}
