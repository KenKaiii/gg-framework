import { sessionKey } from "./session-marks";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

/**
 * Sessions deleted from this window, by key: `false` while the delete runs,
 * `true` once its file is gone. Every list hides them, so a row leaves the
 * moment Delete is pressed instead of when the lists next load.
 */
export type HiddenSessions = ReadonlyMap<string, boolean>;

const hides = (hidden: HiddenSessions, s: SidebarSession): boolean =>
  s.path !== null && hidden.has(sessionKey(s.path));

/** Pure: the projects without hidden sessions; the same array when none are listed. */
export function hideSessions(projects: SidebarProject[], hidden: HiddenSessions): SidebarProject[] {
  if (hidden.size === 0) return projects;
  let changed = false;
  const out = projects.map((p) => {
    if (!p.sessions.some((s) => hides(hidden, s))) return p;
    changed = true;
    return { ...p, sessions: p.sessions.filter((s) => !hides(hidden, s)) };
  });
  return changed ? out : projects;
}

/** Pure: the mode rows without hidden sessions; the same array when none are listed. */
export function hideRows(rows: ModeRow[], hidden: HiddenSessions): ModeRow[] {
  if (hidden.size === 0 || !rows.some((r) => hides(hidden, r.session))) return rows;
  return rows.filter((r) => !hides(hidden, r.session));
}

/** Pure: `keys` hidden, as deleting (`false`) or deleted (`true`); failed deletes unhidden. */
export function markHidden(
  hidden: HiddenSessions,
  keys: readonly string[],
  done: boolean | null,
): HiddenSessions {
  const next = new Map(hidden);
  for (const key of keys) {
    if (done === null) next.delete(key);
    else next.set(key, done);
  }
  return next;
}

/**
 * Pure: forget deleted sessions the lists no longer show, since the refreshed
 * lists hide them now. Same map when nothing changes.
 */
export function pruneHidden(
  hidden: HiddenSessions,
  lists: { projects: readonly SidebarProject[][]; rows: readonly ModeRow[][] },
): HiddenSessions {
  if (![...hidden.values()].some(Boolean)) return hidden;
  const shown = new Set<string>();
  const add = (s: SidebarSession): void => {
    if (s.path) shown.add(sessionKey(s.path));
  };
  for (const projects of lists.projects) for (const p of projects) p.sessions.forEach(add);
  for (const rows of lists.rows) for (const r of rows) add(r.session);
  let next: Map<string, boolean> | null = null;
  for (const [key, done] of hidden) {
    if (!done || shown.has(key)) continue;
    next ??= new Map(hidden);
    next.delete(key);
  }
  return next ?? hidden;
}

const dir = (p: string): string => p.replace(/[\\/]+$/, "");

/**
 * Pure: where a window goes when its own session is deleted: the newest other
 * session in the same list (its project's, or the mode's chats or videos),
 * else null for a new one. Never one being deleted, archived, a goal, or open
 * in another window.
 */
export function nextAfterDelete(
  rows: readonly ModeRow[],
  cwd: string,
  deleting: ReadonlySet<string>,
): ModeRow | null {
  let best: ModeRow | null = null;
  let bestAt = -1;
  for (const row of rows) {
    const s = row.session;
    if (!s.path || s.goal || s.archived || s.parked || s.here) continue;
    if (s.windowLabel !== null || deleting.has(sessionKey(s.path))) continue;
    if (dir(row.project.path) !== dir(cwd)) continue;
    const at = s.activeMs ?? s.createdMs ?? 0;
    if (at > bestAt) {
      best = row;
      bestAt = at;
    }
  }
  return best;
}
