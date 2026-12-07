import { sessionKey } from "./session-marks";
import { isWorking, needsYou } from "./session-status";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

// The Code sidebar's sections: Now (live work across every project), each
// project's recent few with its older ones folded behind "N older", and Quiet
// for projects with nothing live or recent. A session sits in exactly one
// place; the one open in this window stays where it was when it was opened.

/** How long a session counts as recent in its project. */
export const RECENT_MS = 2 * 24 * 60 * 60 * 1000;
/** The most recent sessions a project lists before "N older". */
export const RECENT_MAX = 3;

/** Where a session is listed. */
export type Placement = "now" | "pinned" | "project";

/** Rows held in place while open in this window, by row key. */
export type Held = ReadonlyMap<string, Placement>;

export interface ProjectSlice {
  project: SidebarProject;
  /** Listed under the project. */
  recent: SidebarSession[];
  /** Behind "N older". */
  older: SidebarSession[];
  /** Its sessions in Now that need you or are working. */
  nowCounts: { ask: number; run: number };
}

export interface ArrangedSidebar {
  now: ModeRow[];
  pinned: ModeRow[];
  /** Projects with something live or recent. */
  active: ProjectSlice[];
  /** Projects with neither: all their sessions are in `older`. */
  quiet: ProjectSlice[];
}

export const isUnread = (s: SidebarSession, unread: ReadonlySet<string>): boolean =>
  (s.status === "ok" || s.status === "bad" || s.status === "limited") &&
  s.path !== null &&
  unread.has(sessionKey(s.path));

/** Pure: working, waiting on you, finished unread, or a window's new unsaved session. */
export function isLive(s: SidebarSession, unread: ReadonlySet<string>): boolean {
  if (isWorking(s.status)) return true;
  if (isUnread(s, unread)) return true;
  return s.path === null && s.windowLabel !== null;
}

/** Pure: where a session goes, ignoring any hold. `linger`: just finished, kept in Now. */
export function placementOf(
  s: SidebarSession,
  unread: ReadonlySet<string>,
  linger: ReadonlySet<string> = new Set(),
): Placement {
  if (isLive(s, unread) || linger.has(s.key)) return "now";
  return s.pinned ? "pinned" : "project";
}

/** What the sidebar saw last: each row's status, and the rows kept in Now as they finish. */
export interface Finishing {
  status: ReadonlyMap<string, SidebarSession["status"]>;
  linger: ReadonlySet<string>;
}

const working = isWorking;

/**
 * Pure: a session that stops working stays in Now until its unread mark lands
 * (session-unread.ts sets it just after), so it doesn't slide home and back.
 * It leaves once it's live again, opened here, or the caller lets it go.
 */
export function nextFinishing(
  prev: Finishing,
  sessions: readonly SidebarSession[],
  unread: ReadonlySet<string>,
): Finishing {
  const status = new Map<string, SidebarSession["status"]>();
  const linger = new Set<string>();
  for (const s of sessions) {
    status.set(s.key, s.status);
    if (s.here || isLive(s, unread)) continue;
    if (prev.linger.has(s.key) || (working(prev.status.get(s.key)) && !working(s.status)))
      linger.add(s.key);
  }
  const sameStatus =
    status.size === prev.status.size && [...status].every(([k, v]) => prev.status.get(k) === v);
  const sameLinger =
    linger.size === prev.linger.size && [...linger].every((k) => prev.linger.has(k));
  if (sameStatus && sameLinger) return prev;
  return { status: sameStatus ? prev.status : status, linger: sameLinger ? prev.linger : linger };
}

/** Pure: the open session's hold: kept from when it became this window's, dropped once it isn't. */
export function nextHeld(
  prev: Held,
  sessions: readonly SidebarSession[],
  place: (s: SidebarSession) => Placement,
): Held {
  const next = new Map<string, Placement>();
  for (const s of sessions) {
    if (!s.here) continue;
    next.set(s.key, prev.get(s.key) ?? place(s));
  }
  const same = next.size === prev.size && [...next].every(([k, v]) => prev.get(k) === v);
  return same ? prev : next;
}

/**
 * Pure: a project's rows as listed, in the project's own order. The open
 * session counts among the recent few, so recent-then-older would lift it
 * above the rows it sits under whenever both show: opening it moved it.
 */
export function inProjectOrder(
  project: SidebarProject,
  rows: readonly SidebarSession[],
): SidebarSession[] {
  const at = new Map(project.sessions.map((s, i) => [s.key, i]));
  return [...rows].sort((a, b) => (at.get(a.key) ?? -1) - (at.get(b.key) ?? -1));
}

function nowRank(s: SidebarSession): number {
  if (needsYou(s.status)) return 0;
  if (s.status === "run") return 1;
  if (s.status === "bad" || s.status === "limited") return 2;
  if (s.status === "ok") return 3;
  return 4;
}

/** Pure: the Code sidebar's sections. `nowMs` is for tests. */
export function arrangeSidebar({
  projects,
  unread,
  held = new Map(),
  linger = new Set(),
  nowMs = Date.now(),
}: {
  projects: readonly SidebarProject[];
  unread: ReadonlySet<string>;
  held?: Held;
  linger?: ReadonlySet<string>;
  nowMs?: number;
}): ArrangedSidebar {
  const now: ModeRow[] = [];
  const pinned: ModeRow[] = [];
  const active: ProjectSlice[] = [];
  const quiet: ProjectSlice[] = [];
  const cutoff = nowMs - RECENT_MS;
  for (const project of projects) {
    const home: SidebarSession[] = [];
    const nowCounts = { ask: 0, run: 0 };
    for (const session of project.sessions) {
      const place = held.get(session.key) ?? placementOf(session, unread, linger);
      if (place === "now") {
        now.push({ session, project });
        if (needsYou(session.status)) nowCounts.ask++;
        if (session.status === "run") nowCounts.run++;
      } else if (place === "pinned") pinned.push({ session, project });
      else home.push(session);
    }
    // An open session is always listed, and one left unsent; the rest fill up to the cap if recent.
    const kept = (s: SidebarSession): boolean =>
      s.here || s.windowLabel !== null || s.parked === true;
    let room = RECENT_MAX - home.filter(kept).length;
    const recent: SidebarSession[] = [];
    const older: SidebarSession[] = [];
    for (const s of home) {
      if (kept(s)) recent.push(s);
      else if (room > 0 && (s.activeMs === undefined || s.activeMs >= cutoff)) {
        recent.push(s);
        room--;
      } else older.push(s);
    }
    const slice = { project, recent, older, nowCounts };
    const live = now.some((r) => r.project === project);
    // A project with no sessions yet stays up while it was recently opened.
    const fresh =
      project.sessions.length === 0 &&
      (project.activeMs === undefined || project.activeMs >= cutoff);
    if (recent.length > 0 || live || fresh) active.push(slice);
    else quiet.push(slice);
  }
  const rank = new Map(now.map((r, i) => [r, i]));
  now.sort((a, b) => nowRank(a.session) - nowRank(b.session) || rank.get(a)! - rank.get(b)!);
  return { now, pinned, active, quiet };
}
