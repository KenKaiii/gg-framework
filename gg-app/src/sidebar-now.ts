import { sessionKey, type SidebarSection, type SidebarLayout } from "./session-marks";
import { isWorking, needsYou } from "./session-status";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

// The Code sidebar's sections: Now (live or recently worked-in sessions across every project),
// Pinned, the user's own sections, each project's recent few with its older ones
// folded behind "N older", and Quiet for projects with nothing live or recent. A
// session sits in exactly one place (now > pinned > section > project); the one
// open in this window stays where it was when it was opened.

/** How long a session counts as recent in its project. */
export const RECENT_MS = 2 * 24 * 60 * 60 * 1000;
/** The most recent sessions a project lists before "N older". */
export const RECENT_MAX = 3;
/** How long a session stays in Now after it was last worked in. */
export const NOW_KEEP_MS = 2 * 60 * 60 * 1000;

/** Where a session is listed. */
export type Placement = "now" | "pinned" | "section" | "project";

/** How rows are sorted: by last activity, or by when they were started. */
export type SortBy = SidebarLayout["sort"];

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
  /** Rows the user moved into a section (each row's `section` names it), in the chosen sort. */
  sectioned: ModeRow[];
  /** When the next row kept in Now only for being worked in recently leaves it, or null. */
  expiresMs: number | null;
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

/** Pure: when a session was last worked in: its file's last write, or when this window saw it stop. */
export function touchedAt(
  s: SidebarSession,
  touched: ReadonlyMap<string, number>,
): number | undefined {
  const seen = touched.get(s.key);
  if (s.activeMs === undefined) return seen;
  return seen === undefined ? s.activeMs : Math.max(seen, s.activeMs);
}

/** Pure: worked in within the last two hours, so it stays in Now. Pinned and sectioned ones keep their place. */
export function isKept(
  s: SidebarSession,
  touched: ReadonlyMap<string, number>,
  nowMs: number,
): boolean {
  if (s.pinned || s.section || s.archived) return false;
  const at = touchedAt(s, touched);
  return at !== undefined && at > nowMs - NOW_KEEP_MS;
}

/** Pure: where a session goes, ignoring any hold. `linger`: just finished, kept in Now. */
export function placementOf(
  s: SidebarSession,
  unread: ReadonlySet<string>,
  linger: ReadonlySet<string> = new Set(),
  touched: ReadonlyMap<string, number> = new Map(),
  nowMs = Date.now(),
): Placement {
  if (isLive(s, unread) || linger.has(s.key) || isKept(s, touched, nowMs)) return "now";
  return s.pinned ? "pinned" : s.section ? "section" : "project";
}

/** A row's time for `sort`; a row with none (a window's unsaved session) is the newest. */
function sortTime(s: SidebarSession, sort: SortBy): number {
  const at = sort === "created" ? (s.createdMs ?? s.activeMs) : s.activeMs;
  return at ?? Infinity;
}

/** Pure: rows newest first by `sort`, ties keeping their order. */
export function sortRows<T extends { session: SidebarSession } | SidebarSession>(
  rows: readonly T[],
  sort: SortBy,
): T[] {
  const of = (r: T): SidebarSession => ("session" in r ? r.session : r);
  return rows
    .map((r, i) => [r, sortTime(of(r), sort), i] as const)
    .sort((a, b) => (b[1] === a[1] ? a[2] - b[2] : b[1] > a[1] ? 1 : -1))
    .map(([r]) => r);
}

/** Pure: a project's rows in the order it lists them: its own (by activity), or by creation. */
export function projectOrder(project: SidebarProject, sort: SortBy): readonly SidebarSession[] {
  return sort === "created" ? sortRows(project.sessions, sort) : project.sessions;
}

/**
 * Pure: the user's sections with the rows each holds here, in the order they
 * were made. A section shows where it has rows, and everywhere while it holds
 * nothing at all (just made), so it can be found and filled.
 */
export function sectionGroups(
  rows: readonly ModeRow[],
  sections: readonly SidebarSection[],
  sort: SortBy,
): { section: SidebarSection; rows: ModeRow[] }[] {
  return sections
    .map((section) => ({
      section,
      rows: sortRows(
        rows.filter((r) => r.session.section === section.id),
        sort,
      ),
    }))
    .filter((g) => g.rows.length > 0 || g.section.keys.length === 0);
}

/** Pure: "One list": every project's own rows (not Now, Pinned or a section) as one list by `sort`. */
export function oneList(arranged: ArrangedSidebar, sort: SortBy): ModeRow[] {
  const rows = [...arranged.active, ...arranged.quiet].flatMap((slice) =>
    [...slice.recent, ...slice.older].map((session) => ({ session, project: slice.project })),
  );
  return sortRows(rows, sort);
}

/** What the sidebar saw last: each row's status, the rows kept in Now as they finish, and when each stopped working. */
export interface Finishing {
  status: ReadonlyMap<string, SidebarSession["status"]>;
  linger: ReadonlySet<string>;
  /** Row key → when this window saw it stop working (its file's time may not be read yet). */
  touched: ReadonlyMap<string, number>;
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
  nowMs = Date.now(),
): Finishing {
  const status = new Map<string, SidebarSession["status"]>();
  const linger = new Set<string>();
  const touched = new Map<string, number>();
  for (const [k, at] of prev.touched) if (at > nowMs - NOW_KEEP_MS) touched.set(k, at);
  for (const s of sessions) {
    status.set(s.key, s.status);
    const stopped = working(prev.status.get(s.key)) && !working(s.status);
    if (stopped) touched.set(s.key, nowMs);
    if (s.here || isLive(s, unread)) continue;
    if (prev.linger.has(s.key) || stopped) linger.add(s.key);
  }
  const sameStatus =
    status.size === prev.status.size && [...status].every(([k, v]) => prev.status.get(k) === v);
  const sameLinger =
    linger.size === prev.linger.size && [...linger].every((k) => prev.linger.has(k));
  const sameTouched =
    touched.size === prev.touched.size && [...touched].every(([k, v]) => prev.touched.get(k) === v);
  if (sameStatus && sameLinger && sameTouched) return prev;
  return {
    status: sameStatus ? prev.status : status,
    linger: sameLinger ? prev.linger : linger,
    touched: sameTouched ? prev.touched : touched,
  };
}

/**
 * Pure: the open session's hold: kept from when it became this window's, so
 * opening it doesn't move it; dropped once it isn't. Once it starts working
 * (you sent it something) it moves to Now and is held there.
 */
export function nextHeld(
  prev: Held,
  sessions: readonly SidebarSession[],
  place: (s: SidebarSession) => Placement,
): Held {
  const next = new Map<string, Placement>();
  for (const s of sessions) {
    if (!s.here) continue;
    next.set(s.key, working(s.status) ? "now" : (prev.get(s.key) ?? place(s)));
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
  sort: SortBy = "active",
): SidebarSession[] {
  const at = new Map(projectOrder(project, sort).map((s, i) => [s.key, i]));
  return [...rows].sort((a, b) => (at.get(a.key) ?? -1) - (at.get(b.key) ?? -1));
}

function nowRank(s: SidebarSession): number {
  if (needsYou(s.status)) return 0;
  if (s.status === "run") return 1;
  return 2;
}

/** Pure: the Code sidebar's sections. `nowMs` is for tests. */
export function arrangeSidebar({
  projects,
  unread,
  held = new Map(),
  linger = new Set(),
  touched = new Map(),
  sort = "active",
  nowMs = Date.now(),
}: {
  projects: readonly SidebarProject[];
  unread: ReadonlySet<string>;
  held?: Held;
  linger?: ReadonlySet<string>;
  touched?: ReadonlyMap<string, number>;
  sort?: SortBy;
  nowMs?: number;
}): ArrangedSidebar {
  const now: ModeRow[] = [];
  const pinned: ModeRow[] = [];
  const sectioned: ModeRow[] = [];
  const active: ProjectSlice[] = [];
  const quiet: ProjectSlice[] = [];
  const cutoff = nowMs - RECENT_MS;
  let expiresMs: number | null = null;
  for (const project of projects) {
    const home: SidebarSession[] = [];
    const nowCounts = { ask: 0, run: 0 };
    for (const session of projectOrder(project, sort)) {
      const place = held.get(session.key) ?? placementOf(session, unread, linger, touched, nowMs);
      const keptOnly =
        !held.has(session.key) &&
        !isLive(session, unread) &&
        !linger.has(session.key) &&
        isKept(session, touched, nowMs);
      if (keptOnly) {
        const leaves = touchedAt(session, touched)! + NOW_KEEP_MS;
        expiresMs = expiresMs === null ? leaves : Math.min(expiresMs, leaves);
      }
      if (place === "now") {
        now.push({ session, project });
        if (needsYou(session.status)) nowCounts.ask++;
        if (session.status === "run") nowCounts.run++;
      } else if (place === "pinned") pinned.push({ session, project });
      else if (place === "section" && session.section) sectioned.push({ session, project });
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
  // Needs you, then working, then the most recently worked in.
  const rank = new Map(now.map((r, i) => [r, i]));
  const at = (r: ModeRow): number => touchedAt(r.session, touched) ?? -Infinity;
  now.sort(
    (a, b) =>
      nowRank(a.session) - nowRank(b.session) || at(b) - at(a) || rank.get(a)! - rank.get(b)!,
  );
  return { now, pinned, sectioned: sortRows(sectioned, sort), expiresMs, active, quiet };
}
