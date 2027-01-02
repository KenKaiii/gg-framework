import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getSettings,
  listGoals,
  listProjects,
  listSessionPage,
  listSessions,
  type GoalSummary,
  listBackgroundSessions,
  setTrayBackground,
  listWindowSessions,
  notify,
  onWindowSessions,
  subscribe,
  type BackgroundSession,
  type BackgroundSessionEnd,
  windowLabel,
  type DiscoveredProject,
  type RecentSession,
  type SessionPage,
  type SessionStatus,
  type WindowSession,
  type WindowSessionMode,
} from "./agent";
import { chatWorkspacePath, motionWorkspacePath } from "./motion-workspace";
import {
  NO_MARKS,
  arrangeByMarks,
  goalPinKey,
  sectionOf,
  sessionKey,
  useSessionMarks,
  type SessionMarks,
} from "./session-marks";
import { clearUnlisted, unreadKeys, useUnreadTracking } from "./session-unread";
import { isWorking, needsYou } from "./session-status";
import {
  MAX_SIDEBAR_DEPTH,
  SHOW_MORE_STEP,
  SIDEBAR_SESSIONS,
  depthOf,
  useSidebarDepths,
} from "./sidebar-depth";
import {
  applyContinuations,
  atLatestFile,
  firstFile,
  useContinuations,
} from "./session-continuations";
import { alertEnabled, bannerTiming } from "./notifications";
import { STATUS_WORD } from "./StatusGlyph";
import {
  isAlertLeader,
  groupAlerts,
  noteBackgroundSessions,
  useSessionAlerts,
  type SessionAlert,
} from "./session-alerts";

async function deliverAlerts(alerts: SessionAlert[]): Promise<void> {
  if (!alertEnabled("notifications")) return;
  const latest = new Map(alerts.map((a) => [a.key, a]));
  const list = [...latest.values()].sort(
    (a, b) => Number(needsYou(b.status)) - Number(needsYou(a.status)),
  );
  // A group opens its first row. With per-session focus rules, filter each banner separately.
  const groups = bannerTiming() === "other" ? list.map((a) => [a]) : [list];
  for (const group of groups) {
    const target = group[0]?.target;
    const banner = groupAlerts(group);
    if (!banner || !target) continue;
    await notify(
      banner.title,
      banner.body,
      target,
      group.length === 1 && banner.body === STATUS_WORD.ok,
    );
  }
}
const onAlerts = (alerts: SessionAlert[]): void => void deliverAlerts(alerts);

/** The row flags for a listed session's marks. */
function markFlags(
  path: string,
  marks: SessionMarks,
): { pinned?: true; archived?: true; section?: string } {
  const key = sessionKey(path);
  const section = sectionOf(marks, key)?.id;
  return {
    ...(marks.pinned.has(key) ? { pinned: true as const } : {}),
    ...(marks.archived.has(key) ? { archived: true as const } : {}),
    ...(section ? { section } : {}),
  };
}

/** Kept past a list's cut, like a pin: it is placed in its own sidebar section. */
const placedOut = (path: string, marks: SessionMarks): boolean =>
  marks.pinned.has(sessionKey(path)) || sectionOf(marks, path) !== undefined;

/** One session row in the sidebar. */
export interface SidebarSession {
  references?: number[];
  recordedBranch?: string;
  caption?: string;
  /** Stable row key. */
  key: string;
  readout?: RecentSession["readout"];
  conversationId?: string;
  sessionLabel?: string;
  title: string;
  /** The session file; null for a window that hasn't saved one yet. */
  path: string | null;
  status: SessionStatus;
  /** The window it's open in, if any. */
  windowLabel: string | null;
  /** This window's own session. */
  here: boolean;
  mode: WindowSessionMode;
  when: string;
  /** Last activity (epoch ms) of a listed session; absent for live rows and older sidecars. */
  activeMs?: number;
  /** When it was started (epoch ms); absent for unsaved rows and older sidecars. */
  createdMs?: number;
  /** Where a listed session came from: Claude Code and Codex ones are imported first. */
  source?: RecentSession["source"];
  chatAgent?: RecentSession["chatAgent"];
  /** Kept at the top of its list. */
  pinned?: boolean;
  /** The id of the user's section it was moved into. */
  section?: string;
  /** Hidden from its list unless archived rows are shown. */
  archived?: boolean;
  /** A goal's row: pinned by the goal, not its session file, which isn't renamed or deleted here. */
  goal?: boolean;
  /** Clicked open in this window and still loading. */
  opening?: boolean;
  /** A new session this window left before sending anything: opening it starts one there again. */
  parked?: boolean;
  /** The open window's branch, or a listed GG worktree's branch. */
  branch?: string;
}

/** A sidebar click whose session is still opening in this window. */
export interface PendingOpen {
  session: SidebarSession;
  /** The folder it opens in (its row's project). */
  projectPath: string;
}

function isPendingRow(s: SidebarSession, pending: PendingOpen): boolean {
  if (s.key === pending.session.key) return true;
  return (
    s.path !== null &&
    pending.session.path !== null &&
    sessionKey(s.path) === sessionKey(pending.session.path)
  );
}

/**
 * Pure: the sidebar as it looks the moment a session is clicked, before the
 * window has switched: the clicked row is this window's own (and opening),
 * no other row is. A clicked code session its project doesn't list yet joins
 * the top of that project.
 */
export function withPendingOpen(
  projects: SidebarProject[],
  pending: PendingOpen | null,
): SidebarProject[] {
  if (!pending) return projects;
  let placed = false;
  const out = projects.map((p) => ({
    ...p,
    sessions: p.sessions.map((s) => {
      if (isPendingRow(s, pending)) {
        placed = true;
        const status = openingStatus(s, pending);
        const caption = status === "run" ? (s.caption ?? pending.session.caption) : undefined;
        return { ...s, here: true, opening: true, status, ...(caption ? { caption } : {}) };
      }
      // The row this window is leaving: not "Open in another window" meanwhile.
      return s.here ? { ...s, here: false, windowLabel: null } : s;
    }),
  }));
  if (!placed && pending.session.mode === "code" && !pending.session.goal) {
    const home = out.find((p) => p.path === norm(pending.projectPath));
    if (home) home.sessions.unshift({ ...pending.session, here: true, opening: true });
  }
  return out;
}

const working = isWorking;

/**
 * A working session leaves the background list as it attaches here, before
 * this window reports it: until then it keeps the status it was clicked with,
 * instead of flashing its saved ✓ and spinning back up.
 */
function openingStatus(row: SidebarSession, pending: PendingOpen): SessionStatus {
  return row.windowLabel === null && working(pending.session.status) && !working(row.status)
    ? pending.session.status
    : row.status;
}

/** Pure: {@link withPendingOpen} for the Chat, Motion and Goal lists. */
export function withPendingOpenRows(rows: ModeRow[], pending: PendingOpen | null): ModeRow[] {
  if (!pending) return rows;
  return rows.map((r) =>
    isPendingRow(r.session, pending)
      ? {
          ...r,
          session: {
            ...r.session,
            here: true,
            opening: true,
            status: openingStatus(r.session, pending),
          },
        }
      : r.session.here
        ? // The row this window is leaving: not "Open in another window" meanwhile.
          { ...r, session: { ...r.session, here: false, windowLabel: null } }
        : r,
  );
}

/** Pure: the window now reports the clicked session as its own, so the pending mark can go. */
export function pendingOpenLanded(
  projects: readonly SidebarProject[],
  rows: readonly ModeRow[],
  pending: PendingOpen,
): boolean {
  const all = [...projects.flatMap((p) => p.sessions), ...rows.map((r) => r.session)];
  return all.some((s) => s.here && isPendingRow(s, pending));
}

/** A new session this window left before sending anything: its file has no messages, so no list has it. */
export interface ParkedSession {
  conversationId?: string;
  cwd: string;
  sessionPath: string;
}

/** Pure: the parked sessions without one that was deleted, so its row doesn't outlive its file. */
export function withoutParked(
  parked: readonly ParkedSession[],
  sessionPath: string,
): readonly ParkedSession[] {
  const key = sessionKey(sessionPath);
  return parked.some((s) => sessionKey(s.sessionPath) === key)
    ? parked.filter((s) => sessionKey(s.sessionPath) !== key)
    : parked;
}

/**
 * Pure: a "New session" row, at the top of its project as it was while open,
 * for each session this window left unsent, so switching away doesn't lose it
 * (or its draft). Not once a list or a window has it.
 */
export function withParkedNew(
  projects: SidebarProject[],
  parked: readonly ParkedSession[],
  marks: SessionMarks = NO_MARKS,
): SidebarProject[] {
  let out = projects;
  for (const { cwd, sessionPath, conversationId } of parked) {
    const dir = norm(cwd);
    const key = sessionKey(sessionPath);
    // A continued conversation keeps the original file as its row key.
    if (
      out.some((p) =>
        p.sessions.some((s) => s.key === key || (s.path !== null && sessionKey(s.path) === key)),
      )
    )
      continue;
    if (marks.archived.has(key) && !marks.showArchived) continue;
    const row: SidebarSession = {
      ...markFlags(sessionPath, marks),
      key: sessionPath,
      conversationId,
      title: "New session",
      path: sessionPath,
      status: "idle",
      windowLabel: null,
      here: false,
      mode: "code",
      when: "",
      parked: true,
    };
    const at = out.findIndex((p) => p.path === dir);
    if (at < 0) {
      out = [{ name: baseName(dir), path: dir, sessions: [row], busy: false }, ...out];
      continue;
    }
    out = out.map((p, i) => (i === at ? { ...p, sessions: [row, ...p.sessions] } : p));
  }
  return out;
}

/** One project (or chats / motion group) with its sessions. */
export interface SidebarProject {
  name: string;
  /** Folder the sessions belong to. */
  path: string;
  sessions: SidebarSession[];
  /** A session of it is working. */
  busy: boolean;
  /** Older sessions exist past the ones listed ("Show more" lists them). */
  more?: boolean;
  /** Last activity (epoch ms) of a discovered project. */
  activeMs?: number;
}

/** How many projects the sidebar lists (sessions per project: sidebar-depth.ts). */
export const SIDEBAR_PROJECTS = 8;
export { SIDEBAR_SESSIONS };

/** A project not worked in for this long leaves the sidebar, unless it's pinned. */
export const SIDEBAR_ACTIVE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Pure: the projects the sidebar lists: the most recent few worked in this
 * past month, plus every pinned one. `nowMs` is for tests.
 */
export function sidebarProjectList(
  projects: readonly DiscoveredProject[],
  pinnedProjects: readonly string[],
  nowMs = Date.now(),
): DiscoveredProject[] {
  const pinned = new Set(pinnedProjects.map(norm));
  const cutoff = nowMs - SIDEBAR_ACTIVE_MS;
  let recent = 0;
  return projects.filter(
    (p) => pinned.has(norm(p.path)) || (p.lastActiveMs >= cutoff && recent++ < SIDEBAR_PROJECTS),
  );
}

/** Pure: a list cut to `limit` rows, keeping every pinned or sectioned row (they show in their own sections). */
function withPinned<T>(rows: readonly T[], isPinned: (row: T) => boolean, limit: number): T[] {
  let unpinned = 0;
  return rows.filter((r) => isPinned(r) || unpinned++ < limit);
}

const norm = (p: string): string => p.replace(/[\\/]+$/, "");
const baseName = (p: string): string => norm(p).split(/[\\/]/).pop() || p;
/** A session file's folder: one per working folder. */
const sessionDir = (p: string): string => sessionKey(p).replace(/[\\/][^\\/]*$/, "");

const UNTITLED = "Untitled session";

/**
 * Pure: a saved session's mark from how its last run ended: × when it failed,
 * was stopped, or never finished (a session working right now gets its live
 * mark from its window instead).
 */
export function savedStatus(s: RecentSession): SessionStatus {
  if (s.lastRun === "failed") return "bad";
  if (s.lastRun === "aborted" || s.lastRun === "unfinished") return "stop";
  return "ok";
}

function rowTitle(s: RecentSession): string {
  const line = s.preview.trim().split("\n")[0] ?? "";
  return line.length > 0 ? line : UNTITLED;
}

/**
 * A window that has only opened a session reports "idle"; the row keeps the
 * session's own mark (done) until it starts something, so opening it doesn't
 * wipe its ✓.
 */
/** An open session reads "now" only once it does something; just opened, it keeps its listed time. */
function liveWhen(
  w: WindowSession,
  row: SidebarSession | null | undefined,
  status: SessionStatus,
): string {
  return row && w.status === "idle" && !working(status) ? row.when : "now";
}

function keptStatus(
  w: WindowSession,
  row: SidebarSession | null | undefined,
  background: readonly BackgroundSession[] = [],
): SessionStatus {
  if (w.status !== "idle") return w.status;
  // Just reopened while still working (or waiting on you) in the background:
  // its first status is on the way, so it keeps that instead of flashing its saved ✓.
  const path = w.sessionPath ? sessionKey(w.sessionPath) : null;
  const held = path
    ? background.find((b) => b.sessionPath && sessionKey(b.sessionPath) === path)
    : undefined;
  if (held) return bgStatus(held);
  return row ? row.status : w.status;
}

/** A background session's mark: working, or waiting on you. Older sidecars only list working ones. */
export function bgStatus(b: BackgroundSession): "run" | "ask" | "plan" {
  return b.status === "ask" || b.status === "plan" ? b.status : "run";
}

/** A listed session keeps its saved title (it may be renamed); a new one shows the window's. */
function liveTitle(
  w: WindowSession,
  row: SidebarSession | null | undefined,
  fallback: string,
): string {
  if (row && row.title !== UNTITLED) return row.title;
  return w.title?.trim() || row?.title || fallback;
}

/**
 * Pure: the listed projects and their recent sessions, with every open
 * window's live status laid over them. A window's session that isn't in the
 * list yet (new, or older than the recent few) joins its project's rows; a
 * window in a folder that isn't a listed project gets a group of its own.
 */
export function mergeSidebar(
  projects: readonly DiscoveredProject[],
  sessionsByPath: ReadonlyMap<string, readonly RecentSession[]>,
  windows: readonly WindowSession[],
  self: string,
  marks: SessionMarks = NO_MARKS,
  background: readonly BackgroundSession[] = [],
  /** How many of a project's listed sessions to show (pinned ones always show). */
  limitOf: (project: string) => number = () => SIDEBAR_SESSIONS,
  settled: readonly SettledSession[] = [],
): SidebarProject[] {
  const byPath = new Map<string, SidebarProject>();
  const order: SidebarProject[] = [];
  for (const p of sidebarProjectList(projects, marks.pinnedProjects)) {
    const project: SidebarProject = {
      name: p.name,
      path: norm(p.path),
      sessions: [],
      busy: false,
      activeMs: p.lastActiveMs,
    };
    const listed = arrangeByMarks(sessionsByPath.get(p.path) ?? [], (s) => s.path, marks);
    const kept = (s: RecentSession): boolean => placedOut(s.path, marks);
    for (const s of withPinned(listed, kept, limitOf(p.path))) {
      project.sessions.push({
        ...markFlags(s.path, marks),
        key: s.path,
        conversationId: s.conversationId,
        readout: s.readout,
        title: rowTitle(s),
        sessionLabel: s.sessionLabel,
        path: s.path,
        status: savedStatus(s),
        windowLabel: null,
        here: false,
        mode: "code",
        ...(s.references ? { references: s.references } : {}),
        ...(s.recordedBranch ? { recordedBranch: s.recordedBranch } : {}),
        ...(s.branch ? { branch: s.branch } : {}),
        when: s.lastActiveDisplay,
        ...(s.lastActiveMs !== undefined ? { activeMs: s.lastActiveMs } : {}),
        ...(s.createdMs ? { createdMs: s.createdMs } : {}),
        source: s.source,
        chatAgent: s.chatAgent,
      });
    }
    byPath.set(project.path, project);
    order.push(project);
  }
  // A project also lists its GG-made worktrees' sessions (Fix all, the branch
  // picker), whose folder is no listed project. Work there belongs to the
  // project it names, else the one listing a session from its sessions folder
  // (older sidecars and windows don't name one).
  const listedIn = new Map<string, SidebarProject>();
  for (const p of projects) {
    const project = byPath.get(norm(p.path));
    for (const s of sessionsByPath.get(p.path) ?? []) {
      if (project && !listedIn.has(sessionDir(s.path))) listedIn.set(sessionDir(s.path), project);
    }
  }
  const projectFor = (at: {
    cwd: string;
    sessionPath: string | null;
    ggWorktreeOf?: string | null;
  }): SidebarProject | undefined =>
    byPath.get(norm(at.cwd)) ??
    (at.ggWorktreeOf ? byPath.get(norm(at.ggWorktreeOf)) : undefined) ??
    (at.sessionPath ? listedIn.get(sessionDir(at.sessionPath)) : undefined);
  const ensureProject = (at: Parameters<typeof projectFor>[0]): SidebarProject => {
    const existing = projectFor(at);
    if (existing) return existing;
    const dir = norm(at.cwd);
    const project = { name: baseName(dir), path: dir, sessions: [], busy: false };
    byPath.set(dir, project);
    order.unshift(project);
    return project;
  };
  // Only a Code window can vouch for an unlisted project: background Goals also report mode code.
  markSettled(settled, "code", marks, ({ session, fromWindow }) =>
    fromWindow ? ensureProject(session) : projectFor(session),
  );
  for (const w of windows) {
    // Chat, Motion and Goal windows belong to their own lists, not to projects.
    if (!w.cwd || w.mode !== "code") continue;
    const project = ensureProject({ ...w, cwd: w.cwd });
    const live_path = w.sessionPath ? sessionKey(w.sessionPath) : null;
    const row = live_path
      ? project.sessions.find((s) => s.path !== null && sessionKey(s.path) === live_path)
      : undefined;
    const status = keptStatus(w, row, background);
    const live: SidebarSession = {
      key: w.sessionPath ?? `window:${w.label}`,
      title: liveTitle(w, row, "New session"),
      ...(w.caption ? { caption: w.caption } : {}),
      ...(w.branch ? { branch: w.branch } : {}),
      path: w.sessionPath,
      status,
      windowLabel: w.label,
      here: w.label === self,
      mode: w.mode,
      when: liveWhen(w, row, status),
      // An open session stays listed even archived, so its menu can still unarchive it.
      ...(w.sessionPath ? markFlags(w.sessionPath, marks) : {}),
    };
    if (row) Object.assign(row, live);
    else project.sessions.unshift(live);
  }
  for (const project of order) {
    addBackgroundRows(project, background, "code", (b) => projectFor(b) === project);
    markBackground(project.sessions, background);
    project.busy = project.sessions.some((s) => s.status === "run");
  }
  return order;
}

/**
 * Pure: a session working in the background that its project's list doesn't
 * have yet (it was new, so its file wasn't listed when the window left it)
 * joins the top of the list, so switching away never hides it.
 */
export function addBackgroundRows(
  project: SidebarProject,
  background: readonly BackgroundSession[],
  mode: "code" | "chat" | "motion",
  belongs: (b: BackgroundSession) => boolean = (b) => norm(b.cwd) === project.path,
): void {
  const listed = new Set(project.sessions.flatMap((s) => (s.path ? [sessionKey(s.path)] : [])));
  for (const b of background) {
    if (b.mode !== mode || !b.sessionPath || !belongs(b)) continue;
    const key = sessionKey(b.sessionPath);
    if (listed.has(key)) continue;
    listed.add(key);
    project.sessions.unshift({
      key: b.sessionPath,
      title: b.title?.trim() || UNTITLED,
      path: b.sessionPath,
      status: bgStatus(b),
      windowLabel: null,
      here: false,
      mode,
      when: "now",
      ...(mode === "chat" ? { chatAgent: b.chatAgent } : {}),
    });
  }
}

/**
 * Pure: the code windows' sessions in listed projects that the lists don't
 * have, with their status. A new session's file has no messages when it's
 * first reported, so the list skips it; each status change (its first prompt
 * saved, its run ended) is a chance to read it again.
 */
export function unlistedKey(
  windows: readonly WindowSession[],
  known: ReadonlySet<string>,
  listedProjects: Iterable<string>,
): string {
  const projects = new Set([...listedProjects].map(norm));
  const knownDirs = new Set([...known].map(sessionDir));
  // A window in a listed project's worktree (a Fix all run) counts too.
  const listed = (w: WindowSession): boolean =>
    projects.has(norm(w.cwd!)) ||
    (!!w.ggWorktreeOf && projects.has(norm(w.ggWorktreeOf))) ||
    knownDirs.has(sessionDir(w.sessionPath!));
  return windows
    .flatMap((w) =>
      w.mode === "code" &&
      w.sessionPath &&
      w.cwd &&
      listed(w) &&
      !known.has(sessionKey(w.sessionPath))
        ? [`${sessionKey(w.sessionPath)}\u0000${w.status}`]
        : [],
    )
    .sort()
    .join("\u0001");
}

/**
 * Pure: whether the lists must be read again when the unlisted sessions change:
 * one is still unlisted, or a window left one before the lists picked it up
 * (without its window's row it would vanish from the sidebar).
 */
export function shouldReread(prev: string, next: string, known: ReadonlySet<string>): boolean {
  if (next) return true;
  if (!prev) return false;
  return prev.split("\u0001").some((entry) => !known.has(entry.split("\u0000")[0]!));
}

/** Pure: what changes when the set of background sessions changes, so the lists are read again. */
export function backgroundKey(background: readonly BackgroundSession[]): string {
  return background
    .map((b) => b.sessionPath ?? b.sessionId)
    .sort()
    .join("\u0000");
}

/** A session whose run just ended, with the mark for how it ended. */
export interface SettledSession {
  fromWindow?: boolean;
  session: Pick<BackgroundSession, "sessionPath" | "cwd" | "ggWorktreeOf" | "title" | "mode"> & {
    chatAgent?: BackgroundSession["chatAgent"];
  };
  status: SessionStatus;
}

/** Pure: the mark for how a background run ended. */
export function outcomeStatus(outcome: BackgroundSessionEnd["outcome"]): SessionStatus {
  if (outcome === "failed") return "bad";
  if (outcome === "aborted") return "stop";
  return "ok";
}

/**
 * Pure: a session whose run just ended keeps its row, marked with
 * how it ended, until the lists are read again. Without this it vanished (a
 * new session not listed yet) or flashed ✗ (its listing still said unfinished).
 */
function markSettled(
  settled: readonly SettledSession[],
  mode: "code" | "chat" | "motion",
  marks: SessionMarks,
  projectFor: (ending: SettledSession) => SidebarProject | undefined,
): void {
  for (const ending of settled) {
    const { session: b, status } = ending;
    if (b.mode !== mode || !b.sessionPath) continue;
    const key = sessionKey(b.sessionPath);
    if (marks.archived.has(key) && !marks.showArchived) continue;
    const project = projectFor(ending);
    if (!project) continue;
    const row = project.sessions.find((r) => r.path !== null && sessionKey(r.path) === key);
    if (row) {
      row.status = status;
      continue;
    }
    project.sessions.unshift({
      ...markFlags(b.sessionPath, marks),
      key: b.sessionPath,
      title: b.title?.trim() || UNTITLED,
      path: b.sessionPath,
      status,
      windowLabel: null,
      here: false,
      mode,
      when: "now",
      ...(mode === "chat" ? { chatAgent: b.chatAgent } : {}),
    });
  }
}

/** Long enough for the lists to be read again after a run ends. */
const SETTLE_MS = 15_000;

/** Keep both foreground and background endings until the saved rows catch up. */
export function useSettledSessions(
  background: readonly BackgroundSession[],
  windows: readonly WindowSession[],
): readonly SettledSession[] {
  const [settled, setSettled] = useState<SettledSession[]>([]);
  const remember = useCallback((now: SettledSession[]) => {
    if (!now.length) return;
    const keys = new Set(now.map((x) => sessionKey(x.session.sessionPath!)));
    setSettled((cur) => [
      ...cur.filter((x) => !keys.has(sessionKey(x.session.sessionPath!))),
      ...now,
    ]);
  }, []);
  const previous = useRef(windows);
  useEffect(() => {
    const before = previous.current;
    previous.current = windows;
    const ended: SettledSession[] = [];
    for (const w of windows) {
      if (!w.sessionPath || !w.cwd || w.mode === "goal" || w.mode === "play") continue;
      if (w.status === "idle" || working(w.status)) continue;
      const old = before.find((v) => v.label === w.label);
      if (old?.sessionPath === w.sessionPath && old.status === w.status) continue;
      ended.push({
        fromWindow: true,
        session: { ...w, mode: w.mode, cwd: w.cwd },
        status: w.status,
      });
    }
    remember(ended);
  }, [windows, remember]);
  // What the sidebar showed as working, including sessions it only fetched.
  const shown = useRef(background);
  useEffect(() => {
    shown.current = background;
  }, [background]);
  useEffect(
    () =>
      subscribe((e) => {
        if (e.type !== "background_sessions") return;
        const data = e.data as { ended?: unknown } | null;
        if (!Array.isArray(data?.ended)) return;
        const now = (data.ended as BackgroundSessionEnd[]).flatMap((end) => {
          const key = sessionKey(end.sessionPath);
          const b = shown.current.find((x) => x.sessionPath && sessionKey(x.sessionPath) === key);
          return b ? [{ session: b, status: outcomeStatus(end.outcome) }] : [];
        });
        remember(now);
      }),
    [remember],
  );
  useEffect(() => {
    if (settled.length === 0) return;
    const timer = setTimeout(() => setSettled([]), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settled]);
  return settled;
}

export function markBackground(
  rows: readonly SidebarSession[],
  background: readonly BackgroundSession[],
): void {
  if (background.length === 0) return;
  const held = new Map(
    background.flatMap((b) => (b.sessionPath ? [[sessionKey(b.sessionPath), b] as const] : [])),
  );
  for (const row of rows) {
    const status = row.path ? held.get(sessionKey(row.path)) : undefined;
    if (!status) continue;
    if (row.windowLabel === null) row.status = bgStatus(status);
    // The reopening window can still be idle while its background run has a caption.
    if (row.status === "run" && !row.caption && status.caption) row.caption = status.caption;
  }
}

/** Pure: what changes when a window switches session, so the background list is read again. */
export function windowsKey(windows: readonly WindowSession[]): string {
  return windows.map((w) => `${w.label}\u0000${w.sessionPath ?? ""}`).join("\u0001");
}

/**
 * Pure: sessions a window was running (or waiting on you in) that no window
 * has open now. They've just gone to the background, before the background
 * list says so.
 */
export function handedOff(
  prev: readonly WindowSession[],
  next: readonly WindowSession[],
  continued: ReadonlyMap<string, string> = new Map(),
): BackgroundSession[] {
  const open = new Set(next.flatMap((w) => (w.sessionPath ? [sessionKey(w.sessionPath)] : [])));
  return prev.flatMap((w) =>
    isWorking(w.status) &&
    w.sessionPath &&
    w.cwd &&
    w.mode !== "goal" &&
    w.mode !== "play" &&
    !open.has(sessionKey(w.sessionPath)) &&
    // Its conversation moved on in the same window (an accepted plan's build): nothing was left.
    !continued.has(sessionKey(w.sessionPath))
      ? [
          {
            sessionId: w.sessionPath,
            sessionPath: w.sessionPath,
            cwd: w.cwd,
            ...(w.ggWorktreeOf ? { ggWorktreeOf: w.ggWorktreeOf } : {}),
            mode: w.mode,
            chatAgent: "general" as const,
            title: w.title,
            ...(w.caption ? { caption: w.caption } : {}),
            status: w.status === "ask" || w.status === "plan" ? w.status : ("run" as const),
          },
        ]
      : [],
  );
}

/** How long a reopened working session may show as working before its window says. */
export const RESUME_GRACE_MS = 4000;

/**
 * Pure: background sessions a window has just opened (it reports "idle" until
 * its first status comes in). They count as working until it does.
 */
export function reopened(
  background: readonly BackgroundSession[],
  prev: readonly WindowSession[],
  next: readonly WindowSession[],
): BackgroundSession[] {
  const was = new Set(prev.flatMap((w) => (w.sessionPath ? [sessionKey(w.sessionPath)] : [])));
  const idleNow = idlePaths(next);
  return background.filter((b) => {
    if (!b.sessionPath) return false;
    const k = sessionKey(b.sessionPath);
    return idleNow.has(k) && !was.has(k);
  });
}

function idlePaths(windows: readonly WindowSession[]): Set<string> {
  return new Set(
    windows.flatMap((w) =>
      w.sessionPath && w.status === "idle" ? [sessionKey(w.sessionPath)] : [],
    ),
  );
}

/**
 * Sessions working with no window, kept current by the daemon's broadcast.
 * The window that switched away misses that broadcast (it's between sessions
 * when it goes out), so the list is read again whenever a window's session changes.
 */
export function useBackgroundSessions(windows: readonly WindowSession[]): BackgroundSession[] {
  const [list, setList] = useState<BackgroundSession[]>([]);
  // A session a window left mid-run counts as working until the list is read
  // again; without this its row flashes its saved ✓ for that round trip.
  const [pending, setPending] = useState<BackgroundSession[]>([]);
  // Sessions a window just reopened mid-run: working until it reports (or the grace ends).
  const [resuming, setResuming] = useState<BackgroundSession[]>([]);
  const [prevWindows, setPrevWindows] = useState(windows);
  const continued = useContinuations();
  if (prevWindows !== windows) {
    setPrevWindows(windows);
    const gone = handedOff(prevWindows, windows, continued);
    if (gone.length > 0) setPending((p) => [...p, ...gone]);
    const back = reopened([...list, ...pending], prevWindows, windows);
    // Kept only while its window still says "idle".
    const idleNow = idlePaths(windows);
    const still = resuming.filter((b) => b.sessionPath && idleNow.has(sessionKey(b.sessionPath)));
    if (back.length > 0 || still.length !== resuming.length) setResuming([...still, ...back]);
  }
  useEffect(() => {
    if (resuming.length === 0) return;
    const timer = setTimeout(() => setResuming([]), RESUME_GRACE_MS);
    return () => clearTimeout(timer);
  }, [resuming]);
  // Set once the daemon's list arrives, so a new window never clears the tray with its empty start.
  const heard = useRef(false);
  const broadcasts = useRef(0);
  const announce = isAlertLeader(windows, windowLabel);
  useEffect(
    () =>
      subscribe((e) => {
        if (e.type !== "background_sessions") return;
        const data = e.data as { sessions?: unknown; ended?: unknown } | null;
        const sessions = data?.sessions;
        if (!Array.isArray(sessions)) return;
        const ended = Array.isArray(data?.ended) ? (data.ended as BackgroundSessionEnd[]) : [];
        broadcasts.current++;
        noteBackgroundSessions(sessions as BackgroundSession[], ended, announce);
        heard.current = true;
        const next = sessions as BackgroundSession[];
        setList((prev) => (sameJson(prev, next) ? prev : next));
      }),
    [announce],
  );
  useEffect(() => {
    // The tray lists sessions still working.
    if (heard.current) void setTrayBackground(list.filter((b) => bgStatus(b) === "run"));
  }, [list]);
  const key = windowsKey(windows);
  useEffect(() => {
    let alive = true;
    const atRead = broadcasts.current;
    void listBackgroundSessions()
      .then((sessions) => {
        if (!alive) return;
        setPending((prev) => (prev.length ? [] : prev));
        // A newer broadcast may already have removed a finished run.
        if (atRead !== broadcasts.current) return;
        // A handoff can miss the broadcast that resets a previous completion on this path.
        noteBackgroundSessions(sessions, []);
        heard.current = true;
        setList((prev) => (sameJson(prev, sessions) ? prev : sessions));
      })
      .catch(() => alive && setPending([]));
    return () => {
      alive = false;
    };
  }, [key]);
  return useMemo(() => {
    if (pending.length === 0 && resuming.length === 0) return list;
    const have = new Set(list.flatMap((b) => (b.sessionPath ? [sessionKey(b.sessionPath)] : [])));
    const extra = [...pending, ...resuming].filter((b) => {
      const k = sessionKey(b.sessionPath ?? b.sessionId);
      if (have.has(k)) return false;
      have.add(k);
      return true;
    });
    return extra.length > 0 ? [...list, ...extra] : list;
  }, [list, pending, resuming]);
}

/** Every window's live entry, kept current by the `window-sessions` broadcast. */
export function useWindowSessions(): WindowSession[] | null {
  const [windows, setWindows] = useState<WindowSession[] | null>(null);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    // The same list again (a window re-reporting what it already said) keeps
    // its identity, so nothing downstream rebuilds or re-renders for it.
    const take = (list: WindowSession[]): void => {
      if (alive) setWindows((prev) => (sameJson(prev, list) ? prev : list));
    };
    let received = false;
    void onWindowSessions((list) => {
      received = true;
      take(list);
    }).then((un) => {
      if (alive) unlisten = un;
      else un();
    });
    void listWindowSessions().then((list) => {
      if (!received) take(list);
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);
  return windows;
}

/**
 * Pure: the sidebar with moved conversations (an accepted plan's build) laid
 * over it: the new file in the old one's place, a window still reporting the
 * old file matched to it, and the row keeping one key throughout, so it
 * neither doubles nor re-enters.
 */
export function continuedSidebar(
  lists: {
    projects: readonly DiscoveredProject[];
    sessions: ReadonlyMap<string, readonly RecentSession[]>;
    /** Projects with older sessions past the listed ones. */
    more?: ReadonlySet<string>;
  } | null,
  windows: readonly WindowSession[],
  marks: SessionMarks,
  background: readonly BackgroundSession[],
  continued: ReadonlyMap<string, string>,
  self: string = windowLabel,
  limitOf?: (project: string) => number,
  settled: readonly SettledSession[] = [],
): SidebarProject[] {
  const sessions = new Map(
    [...(lists?.sessions ?? new Map<string, readonly RecentSession[]>())].map(([path, rows]) => [
      path,
      applyContinuations(rows, continued),
    ]),
  );
  const { live, held, done } = continuedReports(windows, background, settled, continued);
  const out = mergeSidebar(lists?.projects ?? [], sessions, live, self, marks, held, limitOf, done);
  for (const project of out) if (lists?.more?.has(project.path)) project.more = true;
  if (continued.size > 0) {
    for (const project of out)
      for (const row of project.sessions) if (row.path) row.key = firstFile(row.path, continued);
  }
  // An empty project is a New session button. Don't offer it while the page is pending.
  const loaded = new Set([...sessions.keys()].map(norm));
  return out.filter((project) => project.sessions.length > 0 || loaded.has(project.path));
}

function continuedReports(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
  settled: readonly SettledSession[],
  continued: ReadonlyMap<string, string>,
) {
  if (!continued.size) return { live: windows, held: background, done: settled };
  return {
    live: windows.map((w) => atLatestFile(w, continued)),
    held: background.map((b) => atLatestFile(b, continued)),
    done: settled.map((x) => ({ ...x, session: atLatestFile(x.session, continued) })),
  };
}

// Publish fast pages together, without waiting for the slowest project on disk.
function readProjectPages(
  projects: readonly DiscoveredProject[],
  options: (path: string) => { limit: number; query?: string },
  publish: (pages: ReadonlyMap<string, SessionPage>, complete: boolean) => void,
): () => void {
  let cancelled = false;
  let remaining = projects.length;
  let batch = new Map<string, SessionPage>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    publish(batch, remaining === 0);
    batch = new Map();
  };
  if (!remaining) flush();
  for (const { path } of projects) {
    void listSessionPage(path, options(path))
      .catch(() => ({ sessions: [], hasMore: false }))
      .then((page) => {
        if (cancelled) return;
        batch.set(path, page);
        if (--remaining === 0) flush();
        else timer ??= setTimeout(flush, 64);
      });
  }
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

const NO_WINDOWS: WindowSession[] = [];

interface SidebarSessions {
  windows: WindowSession[];
  background: readonly BackgroundSession[];
  settled: readonly SettledSession[];
}

/**
 * The sidebar's projects and sessions: recent projects from every source,
 * their latest sessions, and live status from every window. Reloads when a
 * window starts a session the lists don't know yet, or on `refresh`.
 */
export function useSidebarProjects(
  refreshSignal = 0,
  /** The sidebar's search: matched against every saved session of each listed project. */
  query = "",
): SidebarSessions & {
  projects: SidebarProject[];
  homeProjects: SidebarProject[];
  homeReady: boolean;
  loading: boolean;
  reload: () => void;
} {
  const reported = useWindowSessions();
  const windows = reported ?? NO_WINDOWS;
  const [pagesReady, setPagesReady] = useState(false);
  const background = useBackgroundSessions(windows);
  const settled = useSettledSessions(background, windows);
  useUnreadTracking(windows, background, windowLabel);
  useSessionAlerts(windows, background, windowLabel, onAlerts);
  const marks = useSessionMarks();
  const continued = useContinuations();
  const depths = useSidebarDepths();
  const [lists, setLists] = useState<{
    projects: DiscoveredProject[];
    sessions: Map<string, RecentSession[]>;
    known: ReadonlySet<string>;
    more: ReadonlySet<string>;
  } | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const pinnedProjects = marks.pinnedProjects;
  const pinnedKey = pinnedProjects.join("\u0000");

  useEffect(() => {
    let cancelled = false;
    let cancelPages: (() => void) | undefined;
    void (async () => {
      try {
        const projects = await listProjects();
        if (cancelled) return;
        const top = sidebarProjectList(projects, pinnedProjects);
        cancelPages = readProjectPages(
          top,
          (path) => ({ limit: prefetchLimit(depths, path) }),
          (pages, complete) => {
            // Publish partial lists immediately, but don't let the fastest disk pick Home's session.
            if (complete) setPagesReady(true);
            setLists((prev) => {
              const sessions = new Map<string, RecentSession[]>();
              const known = new Set<string>();
              const more = new Set<string>();
              for (const { path } of top) {
                const page = pages.get(path);
                // A refresh keeps the last rows until their replacement arrives.
                const rows = page?.sessions ?? prev?.sessions.get(path);
                if (!rows) continue;
                sessions.set(path, rows);
                for (const row of rows) known.add(sessionKey(row.path));
                if (page?.hasMore ?? prev?.more.has(norm(path))) more.add(norm(path));
              }
              return { projects, sessions, known, more };
            });
          },
        );
      } catch {
        if (!cancelled) {
          setPagesReady(true);
          setLists(
            (prev) =>
              prev ?? { projects: [], sessions: new Map(), known: new Set(), more: new Set() },
          );
        }
      }
    })();
    return () => {
      cancelled = true;
      cancelPages?.();
    };
    // A pinned project from further down the list needs its sessions fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, refreshSignal, pinnedKey]);

  // "Show more" shows rows already read (each page reads a step ahead); only
  // that project reads again, for the step after, without a full reload.
  const prevDepths = useRef(depths);
  useEffect(() => {
    const before = prevDepths.current;
    prevDepths.current = depths;
    if (!lists) return;
    const changed = [...lists.sessions.keys()].filter(
      (p) => depthOf(before, p) !== depthOf(depths, p),
    );
    let cancelled = false;
    for (const path of changed) {
      void listSessionPage(path, { limit: prefetchLimit(depths, path) })
        .then((page) => {
          if (cancelled) return;
          setLists((prev) => (prev ? withPage(prev, path, page) : prev));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // Only a change of depth should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depths]);

  // A search covers each listed project's whole history, not only its newest rows.
  const search = useProjectSearch(lists?.projects ?? null, pinnedProjects, query);

  // A window's session we haven't listed: fetch again so it gets its row.
  const unlisted = useMemo(
    () => (lists ? unlistedKey(windows, lists.known, lists.sessions.keys()) : ""),
    [windows, lists],
  );
  const prevUnlisted = useRef("");
  useEffect(() => {
    const prev = prevUnlisted.current;
    prevUnlisted.current = unlisted;
    if (lists && shouldReread(prev, unlisted, lists.known)) reload();
    // Only a change in the unlisted sessions should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlisted]);

  // A known session's page may have been read while its run was still unfinished.
  useEffect(() => {
    if (settled.some((x) => x.session.mode === "code")) reload();
  }, [settled, reload]);

  // A session went to (or finished in) the background: its file has moved on
  // since the last read, so read the lists again to give it its saved row.
  const backgroundSignal = backgroundKey(background);
  useEffect(() => {
    if (lists) reload();
    // Only a change in the background set should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backgroundSignal]);

  const homeProjects = useMemo(() => {
    // More past what's shown: read ahead already, or the daemon says so.
    const more = new Set(
      [...(lists?.sessions ?? [])]
        .filter(([p, rows]) => lists?.more.has(norm(p)) || rows.length > depthOf(depths, p))
        .map(([p]) => norm(p)),
    );
    return continuedSidebar(
      lists && { ...lists, more },
      windows,
      marks,
      background,
      continued,
      windowLabel,
      (p) => depthOf(depths, p),
      settled,
    );
  }, [lists, windows, marks, background, settled, continued, depths]);
  const projects = useMemo(() => {
    if (!search || !lists) return homeProjects;
    // A project whose name matches keeps its usual list; the rest show their matches.
    const sessions = new Map(lists.sessions);
    for (const [path, found] of search) sessions.set(path, found);
    return continuedSidebar(
      { ...lists, sessions, more: new Set() },
      windows,
      marks,
      background,
      continued,
      windowLabel,
      (p) => (search.has(p) ? SEARCH_RESULTS : depthOf(depths, p)),
      settled,
    );
  }, [lists, windows, marks, background, settled, continued, depths, search, homeProjects]);
  const homeReady = pagesReady && reported !== null;
  return {
    projects,
    homeProjects,
    homeReady,
    windows,
    background,
    settled,
    loading: lists === null,
    reload,
  };
}

/** Pure: how many of a project's sessions to read: what it shows, plus the next "Show more". */
export function prefetchLimit(depths: ReadonlyMap<string, number>, project: string): number {
  return Math.min(MAX_SIDEBAR_DEPTH, depthOf(depths, project) + SHOW_MORE_STEP);
}

/** Pure: the lists with one project's freshly read page in place. */
export function withPage<
  T extends {
    sessions: Map<string, RecentSession[]>;
    known: ReadonlySet<string>;
    more: ReadonlySet<string>;
  },
>(lists: T, path: string, page: { sessions: RecentSession[]; hasMore: boolean }): T {
  const sessions = new Map(lists.sessions).set(path, page.sessions);
  const known = new Set(lists.known);
  for (const s of page.sessions) known.add(sessionKey(s.path));
  const more = new Set(lists.more);
  if (page.hasMore) more.add(norm(path));
  else more.delete(norm(path));
  return { ...lists, sessions, known, more };
}

/** How many matches a search lists per project. */
const SEARCH_RESULTS = 100;
/** Typing settles this long before a search goes to the daemon. */
const SEARCH_DEBOUNCE_MS = 200;

/**
 * Each listed project's saved sessions whose title matches `query`, read from
 * the daemon (its whole history, not only the rows listed). Projects whose
 * name matches are left out: they keep their usual list. Null with no query.
 */
function useProjectSearch(
  projects: readonly DiscoveredProject[] | null,
  pinnedProjects: readonly string[],
  query: string,
): ReadonlyMap<string, RecentSession[]> | null {
  const [found, setFound] = useState<{
    query: string;
    results: ReadonlyMap<string, RecentSession[]>;
  } | null>(null);
  const q = query.trim().toLowerCase();
  useEffect(() => {
    if (!q || !projects) return;
    let cancelPages: (() => void) | undefined;
    const timer = setTimeout(() => {
      const targets = sidebarProjectList(projects, pinnedProjects).filter(
        (p) => !p.name.toLowerCase().includes(q),
      );
      const results = new Map<string, RecentSession[]>();
      cancelPages = readProjectPages(
        targets,
        () => ({ limit: SEARCH_RESULTS, query: q }),
        (pages) => {
          for (const [path, page] of pages) results.set(path, page.sessions);
          setFound({ query: q, results: new Map(results) });
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      cancelPages?.();
    };
  }, [q, projects, pinnedProjects]);
  return q && found?.query === q ? found.results : null;
}

/** What the sidebar lists: Code shows projects; the other modes their own list. */
export type SidebarView = "code" | "chat" | "goal" | "motion";

/** A row of a mode's list, with the folder it opens in. */
export interface ModeRow {
  session: SidebarSession;
  project: SidebarProject;
}

/** How many chats, videos or goals the sidebar lists. */
export const SIDEBAR_MODE_ROWS = 30;

/** Pure: a goal's state as a session mark. */
export function goalStatus(goal: GoalSummary): SessionStatus {
  if (goal.status === "running") return "run";
  if (goal.stopped || goal.status === "interrupted") return "stop";
  // Briefing: ✓ once GG Goals has replied (it has a conversation), else nothing yet.
  if (goal.status === "briefing") return goal.latestSessionPath ? "ok" : "idle";
  return "ok";
}

/**
 * Pure: chats or videos, newest first, with every open window's live status
 * laid over the one it has open. A window's session that isn't listed yet
 * leads the list.
 */
export function mergeModeSessions(
  mode: "chat" | "motion",
  root: string,
  sessions: readonly RecentSession[],
  windows: readonly WindowSession[],
  self: string,
  marks: SessionMarks = NO_MARKS,
  background: readonly BackgroundSession[] = [],
  settled: readonly SettledSession[] = [],
): ModeRow[] {
  const project: SidebarProject = {
    name: mode === "chat" ? "Chats" : "Videos",
    path: norm(root),
    sessions: [],
    busy: false,
  };
  const listed = arrangeByMarks(sessions, (x) => x.path, marks);
  const kept = (x: RecentSession): boolean => placedOut(x.path, marks);
  for (const s of withPinned(listed, kept, SIDEBAR_MODE_ROWS)) {
    project.sessions.push({
      ...markFlags(s.path, marks),
      key: s.path,
      conversationId: s.conversationId,
      readout: s.readout,
      title: rowTitle(s),
      sessionLabel: s.sessionLabel,
      path: s.path,
      status: savedStatus(s),
      windowLabel: null,
      here: false,
      mode,
      when: s.lastActiveDisplay,
      ...(s.lastActiveMs !== undefined ? { activeMs: s.lastActiveMs } : {}),
      ...(s.createdMs ? { createdMs: s.createdMs } : {}),
      chatAgent: s.chatAgent,
    });
  }
  markSettled(settled, mode, marks, ({ session }) =>
    norm(session.cwd) === project.path ? project : undefined,
  );
  for (const w of windows) {
    if (w.mode !== mode || !w.cwd || norm(w.cwd) !== project.path) continue;
    const at = w.sessionPath ? sessionKey(w.sessionPath) : null;
    const row = at
      ? project.sessions.find((s) => s.path !== null && sessionKey(s.path) === at)
      : null;
    const status = keptStatus(w, row, background);
    const live: SidebarSession = {
      key: w.sessionPath ?? `window:${w.label}`,
      title: liveTitle(w, row, mode === "chat" ? "New chat" : "New video"),
      path: w.sessionPath,
      status,
      windowLabel: w.label,
      here: w.label === self,
      mode,
      when: liveWhen(w, row, status),
      chatAgent: row?.chatAgent,
      ...(w.sessionPath ? markFlags(w.sessionPath, marks) : {}),
    };
    if (row) Object.assign(row, live);
    else project.sessions.unshift(live);
  }
  addBackgroundRows(project, background, mode);
  markBackground(project.sessions, background);
  project.busy = project.sessions.some((s) => s.status === "run");
  return project.sessions.map((session) => ({ session, project }));
}

/**
 * Pure: goals, pinned first then most recently active, each opening in its own
 * folder. A goal whose window switched away mid-run (its coordinator still
 * working in the background) shows as working.
 */
export function mergeGoals(
  goals: readonly GoalSummary[],
  windows: readonly WindowSession[],
  self: string,
  marks: SessionMarks = NO_MARKS,
  background: readonly BackgroundSession[] = [],
): ModeRow[] {
  const isPinned = (g: GoalSummary): boolean => marks.pinned.has(goalPinKey(g.id));
  const sectionOfGoal = (g: GoalSummary): string | undefined =>
    sectionOf(marks, goalPinKey(g.id))?.id;
  const kept = (g: GoalSummary): boolean => isPinned(g) || sectionOfGoal(g) !== undefined;
  const ordered = [...goals.filter(isPinned), ...goals.filter((g) => !isPinned(g))];
  const working = new Set(
    background.filter((b) => b.mode === "code" && bgStatus(b) === "run").map((b) => norm(b.cwd)),
  );
  return withPinned(ordered, kept, SIDEBAR_MODE_ROWS).map((g) => {
    const w = windows.find((x) => x.mode === "goal" && x.cwd && norm(x.cwd) === norm(g.path));
    const section = sectionOfGoal(g);
    const created = Date.parse(g.createdAt);
    const session: SidebarSession = {
      ...(isPinned(g) ? { pinned: true } : {}),
      ...(section ? { section } : {}),
      ...(g.lastActiveMs ? { activeMs: g.lastActiveMs } : {}),
      ...(created ? { createdMs: created } : {}),
      goal: true,
      key: g.id,
      title: g.name,
      path: g.latestSessionPath,
      status: w ? w.status : working.has(norm(g.path)) ? "run" : goalStatus(g),
      windowLabel: w?.label ?? null,
      here: w?.label === self,
      // A goal opens as its coordinator's code workspace.
      mode: "code",
      when: g.lastActiveDisplay,
    };
    const project: SidebarProject = {
      name: g.name,
      path: norm(g.path),
      sessions: [session],
      busy: session.status === "run",
    };
    return { session, project };
  });
}

/**
 * The sidebar's list for Chat, Goal or Motion: the same rows those modes'
 * pages list, with live window status. Nothing for Code (projects instead).
 */
export function useModeList(
  view: SidebarView,
  { windows, background, settled }: SidebarSessions,
  refreshSignal: number | null = 0,
  home = false,
): {
  rows: ModeRow[];
  homeRows: ModeRow[];
  homeReady: boolean;
  loading: boolean;
  error: string | null;
} {
  // Every mode's last list, so switching back to a mode shows its rows at once
  // and refreshes quietly, instead of a skeleton every time.
  const [lists, setLists] = useState<Partial<Record<SidebarView, ModeLists>>>({});
  const [error, setError] = useState<string | null>(null);
  const marks = useSessionMarks();
  const active = useRef(view);
  // A goal's saved state, or a chat's or video's file, moves on when its
  // session goes to or stops in the background.
  const backgroundSignal = view === "code" ? "" : backgroundKey(background);
  const endings = settled
    .filter((x) => x.session.mode === view)
    .map((x) => `${x.session.sessionPath}:${x.status}`)
    .join("\u0000");

  useEffect(() => {
    active.current = view;
    setError(null);
    if (view === "code" || refreshSignal === null) return;
    let cancelled = false;
    void loadModeLists(view).then(
      (loaded) => {
        if (!cancelled)
          setLists((prev) => (sameJson(prev[view], loaded) ? prev : { ...prev, [view]: loaded }));
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [view, refreshSignal, backgroundSignal, endings]);

  // Reuse the first prefetch on Home, then refresh quietly on each return.
  const homeSignal = home ? `${refreshSignal}:${backgroundKey(background)}` : null;
  const prefetched = useRef(false);
  const [homeReady, setHomeReady] = useState(false);
  useEffect(() => {
    if (homeSignal === null && prefetched.current) return;
    let cancelled = false;
    const pending = PREFETCH_VIEWS.filter((other) => other !== active.current);
    void Promise.all(
      pending.map((other) =>
        loadModeLists(other).then(
          (loaded) => {
            if (!cancelled && other !== active.current) {
              prefetched.current = true;
              setLists((prev) =>
                (homeSignal === null && prev[other]) || sameJson(prev[other], loaded)
                  ? prev
                  : { ...prev, [other]: loaded },
              );
            }
          },
          () => {
            // One unavailable mode must not hide the others or block Home.
          },
        ),
      ),
    ).then(() => {
      if (!cancelled && pending.length === PREFETCH_VIEWS.length) setHomeReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [homeSignal]);

  const continued = useContinuations();
  const current = view === "code" ? undefined : lists[view];
  const rowsFor = useCallback(
    (mode: SidebarView, list: ModeLists | undefined): ModeRow[] => {
      if (!list || mode === "code") return NO_ROWS;
      if (mode === "goal") return mergeGoals(list.goals, windows, windowLabel, marks, background);
      const { live, held, done } = continuedReports(windows, background, settled, continued);
      const rows = mergeModeSessions(
        mode,
        list.root,
        applyContinuations(list.sessions, continued),
        live,
        windowLabel,
        marks,
        held,
        done,
      );
      if (continued.size) {
        for (const { session } of rows)
          if (session.path) session.key = firstFile(session.path, continued);
      }
      return rows;
    },
    [windows, marks, background, settled, continued],
  );
  const rows = useMemo(() => rowsFor(view, current), [rowsFor, view, current]);
  const homeRows = useMemo(
    () => (home ? PREFETCH_VIEWS.flatMap((mode) => rowsFor(mode, lists[mode])) : NO_ROWS),
    [home, lists, rowsFor],
  );
  const loading = view !== "code" && error === null && !current;
  // One object while nothing in it changed: the sidebar re-renders on a new one.
  return useMemo(
    () => ({ rows, homeRows, homeReady, loading, error }),
    [rows, homeRows, homeReady, loading, error],
  );
}

const NO_ROWS: ModeRow[] = [];

interface ModeLists {
  root: string;
  sessions: RecentSession[];
  goals: GoalSummary[];
}
const PREFETCH_VIEWS: readonly SidebarView[] = ["chat", "goal", "motion"];

/** One mode's sidebar list from the agent: goals, or the chat/motion folder's sessions. */
async function loadModeLists(view: SidebarView): Promise<ModeLists> {
  const marked = unreadKeys();
  if (view === "goal") {
    const goals = await listGoals();
    clearUnlisted(
      view,
      goals.flatMap((g) => g.latestSessionPath ?? []),
      marked,
    );
    return { root: "", sessions: [], goals };
  }
  const projects = (await getSettings())?.projectsRoot.trim() ?? "";
  if (!projects) throw new Error("Set a projects folder in Settings first.");
  const root = view === "motion" ? motionWorkspacePath(projects) : chatWorkspacePath(projects);
  const sessions = await listSessions(root, view === "motion" ? "motion" : "all");
  clearUnlisted(
    view,
    sessions.map((s) => s.path),
    marked,
  );
  return { root, sessions, goals: [] };
}

/** Pure: two plain-data values with the same content. */
export function sameJson(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
