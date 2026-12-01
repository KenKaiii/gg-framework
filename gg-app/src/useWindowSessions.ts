import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getSettings,
  listGoals,
  listProjects,
  listSessions,
  waitForReady,
  type GoalSummary,
  listBackgroundSessions,
  setTrayBackground,
  listWindowSessions,
  isAppFocused,
  notify,
  onWindowSessions,
  subscribe,
  type BackgroundSession,
  windowLabel,
  type DiscoveredProject,
  type RecentSession,
  type SessionStatus,
  type WindowSession,
  type WindowSessionMode,
} from "./agent";
import { chatWorkspacePath, motionWorkspacePath } from "./motion-workspace";
import {
  NO_MARKS,
  arrangeByMarks,
  goalPinKey,
  sessionKey,
  useSessionMarks,
  type SessionMarks,
} from "./session-marks";
import { useUnreadTracking } from "./session-unread";
import { groupAlerts, useSessionAlerts, type SessionAlert } from "./session-alerts";

// Banners are for when GG Coder isn't in front: inside it, the sidebar and sounds already say so.
async function deliverAlerts(alerts: SessionAlert[]): Promise<void> {
  if (await isAppFocused()) return;
  const banner = groupAlerts(alerts);
  if (banner) await notify(banner.title, banner.body);
}
const onAlerts = (alerts: SessionAlert[]): void => void deliverAlerts(alerts);

/** The row flags for a listed session's marks. */
function markFlags(path: string, marks: SessionMarks): { pinned?: true; archived?: true } {
  const key = sessionKey(path);
  return {
    ...(marks.pinned.has(key) ? { pinned: true as const } : {}),
    ...(marks.archived.has(key) ? { archived: true as const } : {}),
  };
}

/** One session row in the sidebar. */
export interface SidebarSession {
  /** Stable row key. */
  key: string;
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
  /** Where a listed session came from: Claude Code and Codex ones are imported first. */
  source?: RecentSession["source"];
  chatAgent?: RecentSession["chatAgent"];
  /** Kept at the top of its list. */
  pinned?: boolean;
  /** Hidden from its list unless archived rows are shown. */
  archived?: boolean;
  /** A goal's row: pinned by the goal, not its session file, which isn't renamed or deleted here. */
  goal?: boolean;
}

/** One project (or chats / motion group) with its sessions. */
export interface SidebarProject {
  name: string;
  /** Folder the sessions belong to. */
  path: string;
  sessions: SidebarSession[];
  /** A session of it is working. */
  busy: boolean;
}

/** How many projects, and sessions per project, the sidebar lists. */
export const SIDEBAR_PROJECTS = 8;
export const SIDEBAR_SESSIONS = 3;

/** Pure: the projects the sidebar lists: the most recent few, plus every pinned one. */
export function sidebarProjectList(
  projects: readonly DiscoveredProject[],
  pinnedProjects: readonly string[],
): DiscoveredProject[] {
  const pinned = new Set(pinnedProjects.map(norm));
  return projects.filter((p, i) => i < SIDEBAR_PROJECTS || pinned.has(norm(p.path)));
}

/** Pure: a list cut to `limit` rows, keeping every pinned row (they lead the Pinned section). */
function withPinned<T>(rows: readonly T[], isPinned: (row: T) => boolean, limit: number): T[] {
  let unpinned = 0;
  return rows.filter((r) => isPinned(r) || unpinned++ < limit);
}

const norm = (p: string): string => p.replace(/[\\/]+$/, "");
const baseName = (p: string): string => norm(p).split(/[\\/]/).pop() || p;

const UNTITLED = "Untitled session";

function rowTitle(s: RecentSession): string {
  const line = s.preview.trim().split("\n")[0] ?? "";
  return line.length > 0 ? line : UNTITLED;
}

/**
 * A window that has only opened a session reports "idle"; the row keeps the
 * session's own mark (done) until it starts something, so opening it doesn't
 * wipe its ✓.
 */
function keptStatus(
  w: WindowSession,
  row: SidebarSession | null | undefined,
  background: readonly BackgroundSession[] = [],
): SessionStatus {
  if (w.status !== "idle") return w.status;
  // Just reopened while still working in the background: its first status is
  // on the way, so it stays working instead of flashing its saved ✓.
  const path = w.sessionPath ? sessionKey(w.sessionPath) : null;
  if (path && background.some((b) => b.sessionPath && sessionKey(b.sessionPath) === path))
    return "run";
  return row ? row.status : w.status;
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
): SidebarProject[] {
  const byPath = new Map<string, SidebarProject>();
  const order: SidebarProject[] = [];
  for (const p of sidebarProjectList(projects, marks.pinnedProjects)) {
    const project: SidebarProject = { name: p.name, path: norm(p.path), sessions: [], busy: false };
    const listed = arrangeByMarks(sessionsByPath.get(p.path) ?? [], (s) => s.path, marks);
    const pinned = (s: RecentSession): boolean => marks.pinned.has(sessionKey(s.path));
    for (const s of withPinned(listed, pinned, SIDEBAR_SESSIONS)) {
      project.sessions.push({
        ...markFlags(s.path, marks),
        key: s.path,
        title: rowTitle(s),
        path: s.path,
        status: "ok",
        windowLabel: null,
        here: false,
        mode: "code",
        when: s.lastActiveDisplay,
        source: s.source,
        chatAgent: s.chatAgent,
      });
    }
    byPath.set(project.path, project);
    order.push(project);
  }
  for (const w of windows) {
    // Chat, Motion and Goal windows belong to their own lists, not to projects.
    if (!w.cwd || w.mode !== "code") continue;
    const dir = norm(w.cwd);
    let project = byPath.get(dir);
    if (!project) {
      project = { name: baseName(dir), path: dir, sessions: [], busy: false };
      byPath.set(dir, project);
      order.unshift(project);
    }
    const live_path = w.sessionPath ? sessionKey(w.sessionPath) : null;
    const row = live_path
      ? project.sessions.find((s) => s.path !== null && sessionKey(s.path) === live_path)
      : undefined;
    const live: SidebarSession = {
      key: w.sessionPath ?? `window:${w.label}`,
      title: liveTitle(w, row, "New session"),
      path: w.sessionPath,
      status: keptStatus(w, row, background),
      windowLabel: w.label,
      here: w.label === self,
      mode: w.mode,
      when: "now",
    };
    if (row) Object.assign(row, live);
    else project.sessions.unshift(live);
  }
  for (const project of order) {
    addBackgroundRows(project, background, "code");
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
): void {
  const listed = new Set(project.sessions.flatMap((s) => (s.path ? [sessionKey(s.path)] : [])));
  for (const b of background) {
    if (b.mode !== mode || !b.sessionPath || norm(b.cwd) !== project.path) continue;
    const key = sessionKey(b.sessionPath);
    if (listed.has(key)) continue;
    listed.add(key);
    project.sessions.unshift({
      key: b.sessionPath,
      title: b.title?.trim() || UNTITLED,
      path: b.sessionPath,
      status: "run",
      windowLabel: null,
      here: false,
      mode,
      when: "now",
      ...(mode === "chat" ? { chatAgent: b.chatAgent } : {}),
    });
  }
}

/** Pure: what changes when the set of background sessions changes, so the lists are read again. */
export function backgroundKey(background: readonly BackgroundSession[]): string {
  return background
    .map((b) => b.sessionPath ?? b.sessionId)
    .sort()
    .join("\u0000");
}

/**
 * Pure: rows whose session is still working in the background (its window
 * switched away mid-run) show as working; opening one picks it back up.
 */
export function markBackground(
  rows: readonly SidebarSession[],
  background: readonly BackgroundSession[],
): void {
  if (background.length === 0) return;
  const working = new Set(
    background.flatMap((b) => (b.sessionPath ? [sessionKey(b.sessionPath)] : [])),
  );
  for (const row of rows) {
    if (row.windowLabel === null && row.path && working.has(sessionKey(row.path))) {
      row.status = "run";
    }
  }
}

/** Pure: what changes when a window switches session, so the background list is read again. */
export function windowsKey(windows: readonly WindowSession[]): string {
  return windows.map((w) => `${w.label}\u0000${w.sessionPath ?? ""}`).join("\u0001");
}

/**
 * Pure: sessions a window was running that no window has open now. They've
 * just gone to the background, before the background list says so.
 */
export function handedOff(
  prev: readonly WindowSession[],
  next: readonly WindowSession[],
): BackgroundSession[] {
  const open = new Set(next.flatMap((w) => (w.sessionPath ? [sessionKey(w.sessionPath)] : [])));
  return prev.flatMap((w) =>
    w.status === "run" &&
    w.sessionPath &&
    w.cwd &&
    w.mode !== "goal" &&
    !open.has(sessionKey(w.sessionPath))
      ? [
          {
            sessionId: w.sessionPath,
            sessionPath: w.sessionPath,
            cwd: w.cwd,
            mode: w.mode,
            chatAgent: "general" as const,
            title: w.title,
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
  if (prevWindows !== windows) {
    setPrevWindows(windows);
    const gone = handedOff(prevWindows, windows);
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
  useEffect(
    () =>
      subscribe((e) => {
        if (e.type !== "background_sessions") return;
        const sessions = (e.data as { sessions?: unknown } | null)?.sessions;
        if (!Array.isArray(sessions)) return;
        heard.current = true;
        setList(sessions as BackgroundSession[]);
      }),
    [],
  );
  useEffect(() => {
    if (heard.current) void setTrayBackground(list);
  }, [list]);
  const key = windowsKey(windows);
  useEffect(() => {
    let alive = true;
    void listBackgroundSessions()
      .then((sessions) => {
        if (!alive) return;
        heard.current = true;
        setList(sessions);
        setPending([]);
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
export function useWindowSessions(): WindowSession[] {
  const [windows, setWindows] = useState<WindowSession[]>([]);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    void onWindowSessions((list) => alive && setWindows(list)).then((un) => {
      if (alive) unlisten = un;
      else un();
    });
    void listWindowSessions().then((list) => alive && setWindows(list));
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);
  return windows;
}

/**
 * The sidebar's projects and sessions: recent projects from every source,
 * their latest sessions, and live status from every window. Reloads when a
 * window starts a session the lists don't know yet, or on `refresh`.
 */
export function useSidebarProjects(refreshSignal = 0): {
  projects: SidebarProject[];
  windows: WindowSession[];
  loading: boolean;
  reload: () => void;
} {
  const windows = useWindowSessions();
  const background = useBackgroundSessions(windows);
  useUnreadTracking(windows, background, windowLabel);
  useSessionAlerts(windows, background, windowLabel, onAlerts);
  const marks = useSessionMarks();
  const [lists, setLists] = useState<{
    projects: DiscoveredProject[];
    sessions: Map<string, RecentSession[]>;
    known: ReadonlySet<string>;
  } | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const pinnedProjects = marks.pinnedProjects;
  const pinnedKey = pinnedProjects.join("\u0000");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const projects = await listProjects();
        const top = sidebarProjectList(projects, pinnedProjects);
        const entries = await Promise.all(
          top.map(async (p) => [p.path, await listSessions(p.path).catch(() => [])] as const),
        );
        if (cancelled) return;
        const known = new Set(entries.flatMap(([, list]) => list.map((s) => sessionKey(s.path))));
        setLists({ projects, sessions: new Map(entries), known });
      } catch {
        if (!cancelled)
          setLists((prev) => prev ?? { projects: [], sessions: new Map(), known: new Set() });
      }
    })();
    return () => {
      cancelled = true;
    };
    // A pinned project from further down the list needs its sessions fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, refreshSignal, pinnedKey]);

  // A window saved a session we haven't listed: fetch again so it gets its row.
  const unlisted = windows
    .map((w) => w.sessionPath)
    .filter((p): p is string => p !== null && lists !== null && !lists.known.has(sessionKey(p)))
    .sort()
    .join("|");
  useEffect(() => {
    if (unlisted && lists) reload();
    // Only a new unknown session should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlisted]);

  // A session went to (or finished in) the background: its file has moved on
  // since the last read, so read the lists again to give it its saved row.
  const backgroundSignal = backgroundKey(background);
  useEffect(() => {
    if (lists) reload();
    // Only a change in the background set should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backgroundSignal]);

  const projects = useMemo(
    () =>
      mergeSidebar(
        lists?.projects ?? [],
        lists?.sessions ?? new Map(),
        windows,
        windowLabel,
        marks,
        background,
      ),
    [lists, windows, marks, background],
  );
  return { projects, windows, loading: lists === null, reload };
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
function goalStatus(goal: GoalSummary): SessionStatus {
  if (goal.status === "running") return "run";
  if (goal.status === "interrupted") return "ask";
  return goal.status === "briefing" ? "idle" : "ok";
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
): ModeRow[] {
  const project: SidebarProject = {
    name: mode === "chat" ? "Chats" : "Videos",
    path: norm(root),
    sessions: [],
    busy: false,
  };
  const listed = arrangeByMarks(sessions, (x) => x.path, marks);
  const pinned = (x: RecentSession): boolean => marks.pinned.has(sessionKey(x.path));
  for (const s of withPinned(listed, pinned, SIDEBAR_MODE_ROWS)) {
    project.sessions.push({
      ...markFlags(s.path, marks),
      key: s.path,
      title: rowTitle(s),
      path: s.path,
      status: "ok",
      windowLabel: null,
      here: false,
      mode,
      when: s.lastActiveDisplay,
      chatAgent: s.chatAgent,
    });
  }
  for (const w of windows) {
    if (w.mode !== mode || !w.cwd || norm(w.cwd) !== project.path) continue;
    const at = w.sessionPath ? sessionKey(w.sessionPath) : null;
    const row = at
      ? project.sessions.find((s) => s.path !== null && sessionKey(s.path) === at)
      : null;
    const live: SidebarSession = {
      key: w.sessionPath ?? `window:${w.label}`,
      title: liveTitle(w, row, mode === "chat" ? "New chat" : "New video"),
      path: w.sessionPath,
      status: keptStatus(w, row, background),
      windowLabel: w.label,
      here: w.label === self,
      mode,
      when: "now",
      chatAgent: row?.chatAgent,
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
  const ordered = [...goals.filter(isPinned), ...goals.filter((g) => !isPinned(g))];
  const working = new Set(background.filter((b) => b.mode === "code").map((b) => norm(b.cwd)));
  return withPinned(ordered, isPinned, SIDEBAR_MODE_ROWS).map((g) => {
    const w = windows.find((x) => x.mode === "goal" && x.cwd && norm(x.cwd) === norm(g.path));
    const session: SidebarSession = {
      ...(isPinned(g) ? { pinned: true } : {}),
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
  windows: readonly WindowSession[],
  refreshSignal = 0,
): { rows: ModeRow[]; loading: boolean; error: string | null } {
  const [lists, setLists] = useState<{
    view: SidebarView;
    root: string;
    sessions: RecentSession[];
    goals: GoalSummary[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const marks = useSessionMarks();
  const background = useBackgroundSessions(windows);
  // A goal's saved state, or a chat's or video's file, moves on when its
  // session goes to or stops in the background.
  const backgroundSignal = view === "code" ? "" : backgroundKey(background);

  useEffect(() => {
    if (view === "code") return;
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        await waitForReady();
        if (view === "goal") {
          const goals = await listGoals();
          if (!cancelled) setLists({ view, root: "", sessions: [], goals });
          return;
        }
        const projects = (await getSettings())?.projectsRoot.trim() ?? "";
        if (!projects) throw new Error("Set a projects folder in Settings first.");
        const root =
          view === "motion" ? motionWorkspacePath(projects) : chatWorkspacePath(projects);
        const sessions = await listSessions(root, view === "motion" ? "motion" : "all");
        if (!cancelled) setLists({ view, root, sessions, goals: [] });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view, refreshSignal, backgroundSignal]);

  const rows = useMemo(() => {
    if (!lists || lists.view !== view || view === "code") return [];
    if (view === "goal") return mergeGoals(lists.goals, windows, windowLabel, marks, background);
    return mergeModeSessions(
      view,
      lists.root,
      lists.sessions,
      windows,
      windowLabel,
      marks,
      background,
    );
  }, [lists, view, windows, marks, background]);
  const loading = view !== "code" && error === null && lists?.view !== view;
  return { rows, loading, error };
}
