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

/** Rows this window opened in Now and has left since, by row key, with when. */
export type Left = ReadonlyMap<string, number>;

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

/** Pure: when a session kept in Now goes home: two hours after it was worked in, or left here. */
function keptUntil(s: SidebarSession, touched: ReadonlyMap<string, number>, left: Left): number {
  // Pinned and sectioned ones have a place of their own: only leaving one here keeps it.
  const worked = homeOf(s) === "project" ? touchedAt(s, touched) : undefined;
  return Math.max(worked ?? -Infinity, left.get(s.key) ?? -Infinity) + NOW_KEEP_MS;
}

/** Pure: where you put a session, whatever it's doing now. */
const homeOf = (s: SidebarSession): string =>
  s.archived ? "archived" : s.pinned ? "pinned" : s.section ? `section:${s.section}` : "project";

/** Pure: every session's home, to tell when you move one. */
export function nextHomes(
  prev: ReadonlyMap<string, string>,
  sessions: readonly SidebarSession[],
): ReadonlyMap<string, string> {
  const next = new Map(sessions.map((s) => [s.key, homeOf(s)]));
  const same = next.size === prev.size && [...next].every(([k, h]) => prev.get(k) === h);
  return same ? prev : next;
}

/** Pure: `kept` without the sessions you just moved: a pin or a section takes effect at once. */
export function withoutMoved<V>(
  kept: ReadonlyMap<string, V>,
  was: ReadonlyMap<string, string>,
  homes: ReadonlyMap<string, string>,
): ReadonlyMap<string, V> {
  if (was === homes) return kept;
  const stay = [...kept].filter(
    ([k]) => (was.get(k) ?? homes.get(k)) === (homes.get(k) ?? was.get(k)),
  );
  return stay.length === kept.size ? kept : new Map(stay);
}

/** Pure: worked in, or left here, within the last two hours, so it stays in Now. */
export function isKept(
  s: SidebarSession,
  touched: ReadonlyMap<string, number>,
  nowMs: number,
  left: Left = new Map(),
): boolean {
  return keptUntil(s, touched, left) > nowMs;
}

/** Pure: where a session goes, ignoring any hold. `linger`: just finished, kept in Now. */
export function placementOf(
  s: SidebarSession,
  unread: ReadonlySet<string>,
  linger: ReadonlySet<string> = new Set(),
  touched: ReadonlyMap<string, number> = new Map(),
  nowMs = Date.now(),
  left: Left = new Map(),
): Placement {
  if (isLive(s, unread) || linger.has(s.key) || isKept(s, touched, nowMs, left)) return "now";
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

/** What the list remembers between renders. */
export interface SidebarMemory {
  finishing: Finishing;
  held: Held;
  left: Left;
  homes: ReadonlyMap<string, string>;
}

/** Kept while Settings or Play has the list's place, so it comes back as you left it. */
export const sidebarMemory: { current: SidebarMemory | null } = { current: null };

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
 * Pure: the rows whose hold in Now just ended. Reading an old unread session
 * clears what kept it there, so without this it left as you clicked the next
 * one: the rows under the pointer moved up and another came in below.
 */
export function nextLeft(prev: Left, held: Held, next: Held, nowMs = Date.now()): Left {
  const left = new Map<string, number>();
  for (const [k, at] of prev) if (at > nowMs - NOW_KEEP_MS && !next.has(k)) left.set(k, at);
  for (const [k, place] of held) if (place === "now" && !next.has(k)) left.set(k, nowMs);
  const same = left.size === prev.size && [...left].every(([k, at]) => prev.get(k) === at);
  return same ? prev : left;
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

/** An arrangement to keep to while the pointer is in the list (sidebar-steady.ts). */
export interface Steady {
  /** Where each session was listed. */
  place: ReadonlyMap<string, Placement | "older">;
  /** Each project's path → listed in Projects, not Quiet. */
  up: ReadonlyMap<string, boolean>;
}

/** Pure: an arrangement's places, to keep to. */
export function steadyOf(a: ArrangedSidebar): Steady {
  const place = new Map<string, Placement | "older">();
  for (const r of a.now) place.set(r.session.key, "now");
  for (const r of a.pinned) place.set(r.session.key, "pinned");
  for (const r of a.sectioned) place.set(r.session.key, "section");
  for (const slice of [...a.active, ...a.quiet]) {
    for (const s of slice.recent) place.set(s.key, "project");
    for (const s of slice.older) place.set(s.key, "older");
  }
  const up = new Map<string, boolean>();
  for (const s of a.active) up.set(s.project.path, true);
  for (const s of a.quiet) up.set(s.project.path, false);
  return { place, up };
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
  left = new Map(),
  quietOpen = false,
  steady = null,
  sort = "active",
  nowMs = Date.now(),
}: {
  projects: readonly SidebarProject[];
  unread: ReadonlySet<string>;
  held?: Held;
  linger?: ReadonlySet<string>;
  touched?: ReadonlyMap<string, number>;
  left?: Left;
  /** Quiet is unfolded: a session opened in it shows there, so its project stays. */
  quietOpen?: boolean;
  steady?: Steady | null;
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
      const was = steady?.place.get(session.key);
      // One you just sent something moves to Now even while the rest keep still.
      const sent = session.here && isWorking(session.status);
      const place =
        was !== undefined && !sent && !left.has(session.key)
          ? was === "older"
            ? "project"
            : was
          : (held.get(session.key) ?? placementOf(session, unread, linger, touched, nowMs, left));
      // News from elsewhere waits, or it would push down what's under the pointer.
      if (steady && was === undefined && place === "now" && !session.here) continue;
      const keptOnly =
        !held.has(session.key) &&
        !isLive(session, unread) &&
        !linger.has(session.key) &&
        isKept(session, touched, nowMs, left);
      if (keptOnly) {
        const leaves = keptUntil(session, touched, left);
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
    // The most recent few, plus any open session and one left unsent: those take no
    // other row's place, so opening one doesn't push a row out.
    const kept = (s: SidebarSession): boolean =>
      s.here || s.windowLabel !== null || s.parked === true;
    let room = RECENT_MAX;
    let stirring = false;
    const recent: SidebarSession[] = [];
    const older: SidebarSession[] = [];
    for (const s of home) {
      const was = steady?.place.get(s.key);
      const extra = kept(s) && s.activeMs === undefined;
      const inTime = s.activeMs === undefined || s.activeMs >= cutoff;
      if (was === "older" && !kept(s)) older.push(s);
      else if (!extra && inTime && (room > 0 || was === "project")) {
        recent.push(s);
        room--;
        stirring = true;
      } else if (was === "project" && !kept(s)) recent.push(s);
      else if (kept(s)) {
        recent.push(s);
        if (!(s.here && quietOpen)) stirring = true;
      } else older.push(s);
    }
    const slice = { project, recent, older, nowCounts };
    const live = now.some((r) => r.project === project);
    // A project with no sessions yet stays up while it was recently opened.
    const fresh =
      project.sessions.length === 0 &&
      (project.activeMs === undefined || project.activeMs >= cutoff);
    const up = stirring || live || fresh;
    const opened = project.sessions.some((s) => s.here);
    if (opened ? up : (steady?.up.get(project.path) ?? up)) active.push(slice);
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
