import { useSyncExternalStore } from "react";
import type { RecentSession } from "./agent";
import { moveSessionMarks, sessionKey } from "./session-marks";

// A conversation that moved to a new file (compaction or an accepted plan) before
// the sidebar's lists have read it. Without this its old file stays listed
// beside the window's new one until the re-read lands.

const MAX = 20;
let moved: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

/** This window's conversation now lives in `to`; `from` was its last file. */
export function continueSession(from: string, to: string): void {
  const next = new Map(moved);
  next.delete(sessionKey(from));
  next.set(sessionKey(from), to);
  while (next.size > MAX) next.delete(next.keys().next().value!);
  moved = next;
  moveSessionMarks(from, to);
  listeners.forEach((l) => l());
}

export function continuesSession(from: string, to: string): boolean {
  return sessionKey(latestFile(from, moved)) === sessionKey(to);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useContinuations(): ReadonlyMap<string, string> {
  return useSyncExternalStore(subscribe, () => moved);
}

/** Pure: a list with each moved conversation's old file swapped for its new one. */
export function applyContinuations(
  rows: readonly RecentSession[],
  continued: ReadonlyMap<string, string>,
): RecentSession[] {
  if (continued.size === 0) return [...rows];
  const listed = new Set(rows.map((r) => sessionKey(r.path)));
  return rows.flatMap((row) => {
    const to = latestFile(row.path, continued);
    if (to === row.path) return [row];
    // Several compactions may land before the lists refresh.
    if (listed.has(sessionKey(to))) return [];
    listed.add(sessionKey(to));
    return [{ ...row, path: to }];
  });
}

/** Pure: where a conversation's file lives now, following each move. */
export function latestFile(path: string, continued: ReadonlyMap<string, string>): string {
  let at = path;
  for (let i = 0; i < MAX && continued.has(sessionKey(at)); i++)
    at = continued.get(sessionKey(at))!;
  return at;
}

/** Pure: a window's or background session's report, at the file its conversation lives in now. */
export function atLatestFile<T extends { sessionPath: string | null }>(
  report: T,
  continued: ReadonlyMap<string, string>,
): T {
  if (!report.sessionPath) return report;
  return { ...report, sessionPath: latestFile(report.sessionPath, continued) };
}

/** Pure: the conversation's first known file, so its row keeps one identity across moves. */
export function firstFile(path: string, continued: ReadonlyMap<string, string>): string {
  const back = new Map([...continued].map(([from, to]) => [sessionKey(to), from]));
  let at = sessionKey(path);
  for (let i = 0; i < MAX && back.has(at); i++) at = back.get(at)!;
  return at;
}
