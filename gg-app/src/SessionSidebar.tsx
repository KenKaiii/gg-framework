import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  movePinned,
  moveProjectPinned,
  setArchived,
  setPinned,
  setProjectPinned,
  goalPinKey,
  setShowArchived,
  sessionKey,
  useSessionMarks,
} from "./session-marks";
import { useContextMenu, type MenuEntry } from "./ContextMenu";
import { dotLookFor } from "./CritterMark";
import { DotCritter } from "./DotCritter";
import { StatusGlyph, STATUS_LONG, STATUS_WORD } from "./StatusGlyph";
import { useUnreadSessions } from "./session-unread";
import { needsYou, tileStatus } from "./session-status";
import { useSidebarFrost } from "./sidebar-frost";
import { SolarIcon } from "./SolarIcon";
import type { ModeRow, SidebarProject, SidebarSession, SidebarView } from "./useWindowSessions";
import { RowsSkeleton } from "./Skeleton";
import { usePinDrag, type PinHandleProps, type PinItemProps } from "./usePinDrag";
import { useSidebarGlide } from "./sidebar-glide";
import {
  arrangeSidebar,
  inProjectOrder,
  nextFinishing,
  nextHeld,
  placementOf,
  type Finishing,
  type Held,
  type ProjectSlice,
} from "./sidebar-now";
import {
  SIDEBAR_SESSIONS,
  depthOf,
  showFewerSessions,
  showMoreSessions,
  useSidebarDepths,
} from "./sidebar-depth";

export interface SessionSidebarProps {
  /** Code lists projects; Chat, Goal and Motion list their own rows. */
  readonly view?: SidebarView;
  readonly projects: readonly SidebarProject[];
  readonly loading: boolean;
  /** The chats, goals or videos, for any view but Code. */
  readonly modeList?: {
    readonly rows: readonly ModeRow[];
    readonly loading: boolean;
    readonly error: string | null;
  };
  readonly onSession: (session: SidebarSession, project: SidebarProject) => void;
  /** The pointer came to rest on (or focus moved to) a session: it may be opened next. */
  readonly onSessionIntent?: (session: SidebarSession, project: SidebarProject) => void;
  /** Start a new session in this project (its +, its menu, a project with none yet). */
  readonly onProject: (project: SidebarProject) => void;
  /** Every saved session of this project, searchable (the project's session list). */
  readonly onAllSessions?: (project: SidebarProject) => void;
  readonly onAddProject: () => void;
  /** "New" beside Projects: name a new project folder and start there. */
  readonly onNewProject?: () => void;
  /** Right-click actions; each item shows only when its handler is given. */
  readonly onSessionNewWindow?: (session: SidebarSession, project: SidebarProject) => void;
  readonly onRenameSession?: (session: SidebarSession) => void;
  readonly onDeleteSession?: (session: SidebarSession) => void;
  /** Drops a new session left unsent (a parked row) from the list. */
  readonly onCloseParked?: (session: SidebarSession) => void;
  readonly onRevealProject?: (project: SidebarProject) => void;
  readonly onHideProject?: (project: SidebarProject) => void;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly footer?: ReactNode;
}

/** "5m ago" as "5m", "just now" as "now": the row's time in its narrow slot. Empty when unknown. */
export function shortWhen(when: string): string {
  const w = when.trim();
  if (w === "" || w === "—") return "";
  if (w === "just now") return "now";
  return w.replace(/ ago$/, "");
}

/** Statuses whose word shows on the row, not only the mark: it's working or waiting on you. */
const SHOWN_WORD: ReadonlySet<SidebarSession["status"]> = new Set([
  "run",
  "ask",
  "plan",
  "limited",
]);

function SessionRow({
  session,
  hint,
  pin,
  onClick,
  onIntent,
  onContextMenu,
  onKeys,
}: {
  readonly session: SidebarSession;
  /** Where it belongs, for a row listed away from its project (Pinned, Now). */
  readonly hint?: string;
  /** Listed in Pinned: it can be dragged (or Alt+Up/Down) into a new place. */
  readonly pin?: { readonly item: PinItemProps; readonly handle: PinHandleProps };
  readonly onClick: () => void;
  readonly onIntent?: () => void;
  readonly onContextMenu?: (event: React.MouseEvent) => void;
  /** F2 renames, Delete deletes: the right-click menu's actions from the keyboard. */
  readonly onKeys?: (event: React.KeyboardEvent<HTMLElement>) => void;
}): React.ReactElement {
  const where = session.opening
    ? "Opening"
    : session.here
      ? "Open here"
      : session.windowLabel
        ? "Open in another window"
        : null;
  const unreadSet = useUnreadSessions();
  const unread =
    (session.status === "ok" || session.status === "bad" || session.status === "limited") &&
    session.path !== null &&
    unreadSet.has(sessionKey(session.path));
  // One slot: the mark while it matters (live, held up, or finished unseen), else how long ago.
  const time = shortWhen(session.when);
  const marked =
    session.status === "run" || session.status === "limited" || needsYou(session.status) || unread;
  const spoken = [
    unread && "Unread",
    session.pinned && "Pinned",
    session.archived && "Archived",
    where,
  ].filter((w): w is string => typeof w === "string");
  return (
    <button
      type="button"
      className="srow"
      data-glide={`s:${session.key}`}
      {...pin?.item}
      {...pin?.handle}
      data-state={session.status}
      data-archived={session.archived || undefined}
      data-unread={unread || undefined}
      aria-current={session.here ? "true" : undefined}
      aria-busy={session.opening || undefined}
      data-opening={session.opening || undefined}
      title={where ? `${session.title}\n${where}` : session.title}
      data-tip="split"
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      onContextMenu={onContextMenu}
      aria-keyshortcuts={
        [pin?.handle["aria-keyshortcuts"], onKeys && "F2 Delete"].filter(Boolean).join(" ") ||
        undefined
      }
      onKeyDown={(event) => {
        onKeys?.(event);
        if (!event.defaultPrevented) pin?.handle.onKeyDown(event);
      }}
    >
      <span className="t trunc">{session.title}</span>
      {/* One line: the title, then where it belongs and its status in a column on the right. */}
      <span className="srow-end">
        {hint && <span className="srow-hint trunc">{hint}</span>}
        {session.branch && (
          <span className="srow-branch" title={`Works in its own worktree on ${session.branch}`}>
            <SolarIcon name="branch" size={10} />
            <span className="trunc">{session.branch}</span>
          </span>
        )}
        {marked || !time ? (
          <span className="srow-mark" title={marked ? STATUS_LONG[session.status] : undefined}>
            <StatusGlyph status={session.status} size={10} />
            {SHOWN_WORD.has(session.status) && (
              <span className="srow-status" data-status={session.status} aria-hidden="true">
                {STATUS_WORD[session.status]}
              </span>
            )}
          </span>
        ) : (
          <span className="srow-when" aria-hidden="true">
            {time}
          </span>
        )}
      </span>
      <span className="sr-only">
        {". "}
        <span className="srow-word">{STATUS_WORD[session.status]}</span>
      </span>
      {time && <span className="sr-only">{`, ${session.when}`}</span>}
      {session.branch && <span className="sr-only">{`. On ${session.branch}`}</span>}
      {spoken.length > 0 && <span className="sr-only">{`. ${spoken.join(". ")}.`}</span>}
    </button>
  );
}

/** How long a session that just finished waits in Now for its unread mark (or its file's new time). */
const LINGER_MS = 1500;
/** How many Now rows show before "Show more". */
const NOW_CAP = 8;
/** Quiet starts folded, so its entry in the folded sections means it was opened. */
const QUIET_OPEN = "quiet-open";

/** Projects folded shut in the sidebar. */
const FOLDED_KEY = "gg-sidebar-folded";
/** Sidebar sections (Pinned, Projects) folded shut. */
const FOLDED_SECTIONS_KEY = "gg-sidebar-folded-sections";

function readFolded(key: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : []);
  } catch {
    return new Set();
  }
}

/** Things folded shut in the sidebar, remembered on this machine. */
function useFolded(key: string): {
  folded: ReadonlySet<string>;
  toggle: (id: string) => void;
} {
  const [folded, setFolded] = useState<Set<string>>(() => readFolded(key));
  const toggle = useCallback(
    (id: string) => {
      setFolded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          localStorage.setItem(key, JSON.stringify([...next]));
        } catch {
          // Storage full or blocked: the fold still works for this window.
        }
        return next;
      });
    },
    [key],
  );
  return { folded, toggle };
}

/** A section's heading: its name folds the section away and back. */
function SectionLabel({
  label,
  count,
  hot,
  open,
  controls,
  onToggle,
  children,
}: {
  readonly label: string;
  readonly count?: number;
  /** Something in it needs you: the count takes the heat. */
  readonly hot?: boolean;
  readonly open: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
  readonly children?: ReactNode;
}): React.ReactElement {
  return (
    <div className="side-label" data-glide={`label:${label}`} data-hot={hot || undefined}>
      <button
        type="button"
        className="side-fold"
        aria-expanded={open}
        aria-controls={controls}
        title={open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        onClick={onToggle}
      >
        <span>{label}</span>
        {count !== undefined && <span className="badge side-count">{count}</span>}
        <span className="side-fold-chev" aria-hidden="true">
          <SolarIcon name="chev" size={12} />
        </span>
      </button>
      {children && <span className="tools">{children}</span>}
    </div>
  );
}

const isMac = (): boolean => document.documentElement.classList.contains("platform-macos");

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {
    // No clipboard access in this webview: nothing to undo.
  });
}

/** The session list beside the rail: every project and its sessions, or the mode's list. */
const MODE_LIST: Readonly<Record<Exclude<SidebarView, "code">, [string, string, string]>> = {
  chat: ["Chats", "No chats yet.", "chat"],
  goal: ["Goals", "No goals yet.", "goal"],
  motion: ["Videos", "No videos yet.", "video"],
};

/**
 * Pure: why a session or goal can't be deleted right now, or null. The one
 * open here can be: the window moves off it first. One open in another window,
 * or still working, can't.
 */
export function deleteBlocked(
  session: Pick<SidebarSession, "here" | "windowLabel" | "status">,
): string | null {
  if (session.windowLabel !== null && !session.here) return "Close its window first";
  if (session.status === "run")
    return session.here ? "Stop it first" : "It's still working; wait for it to finish";
  return null;
}

/** Pure: pinned rows in the order the user put them (the marks keep that order). */
function byPinOrder(rows: readonly ModeRow[], order: readonly string[]): ModeRow[] {
  const at = (r: ModeRow): number => {
    const key = r.session.goal ? goalPinKey(r.session.key) : (r.session.path ?? "");
    const i = order.indexOf(sessionKey(key));
    return i < 0 ? order.length : i;
  };
  return [...rows].sort((a, b) => at(a) - at(b));
}

/** A session's or goal's pin, or null when it can't be pinned (unsaved). */
const pinKeyOf = (s: SidebarSession): string | null => (s.goal ? goalPinKey(s.key) : s.path);

/** Move up / Move down for an item in Pinned, by its neighbours there. */
function moveEntries(
  list: readonly string[] | undefined,
  key: string,
  move: (key: string, target: string, after: boolean) => void,
): MenuEntry[] {
  const i = list?.indexOf(key) ?? -1;
  if (!list || i < 0) return [];
  const out: MenuEntry[] = [];
  if (i > 0) {
    out.push({
      label: "Move up",
      icon: <SolarIcon name="send" />,
      keyHint: "U",
      onSelect: () => move(key, list[i - 1]!, false),
    });
  }
  if (i < list.length - 1) {
    out.push({
      label: "Move down",
      icon: <SolarIcon name="down" />,
      keyHint: "J",
      onSelect: () => move(key, list[i + 1]!, true),
    });
  }
  return out;
}

/** Memoized: the app re-renders many times a second while a session works; the list only when its data changes. */
export const SessionSidebar = memo(function SessionSidebar({
  view = "code",
  modeList,
  projects,
  loading,
  onSession,
  onSessionIntent,
  onProject,
  onAllSessions,
  onAddProject,
  onNewProject,
  onSessionNewWindow,
  onRenameSession,
  onDeleteSession,
  onCloseParked,
  onRevealProject,
  onHideProject,
  query,
  onQuery,
  footer,
}: SessionSidebarProps): React.ReactElement {
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  useSidebarFrost(navRef, scrollRef, footRef, Boolean(footer));
  // Rows glide to their new places instead of jumping; a search just filters.
  // A list's first rows landing (in place of its loading skeleton) fade in as
  // one, like another mode's list: never row by row.
  const listLoading = view === "code" ? loading : !modeList || modeList.loading;
  const listKey = `${view}:${listLoading ? "loading" : "ready"}`;
  useSidebarGlide(scrollRef, query.trim() === "", listKey);
  const { folded, toggle } = useFolded(FOLDED_KEY);
  const depths = useSidebarDepths();
  const sections = useFolded(FOLDED_SECTIONS_KEY);
  const ctx = useContextMenu();
  const marks = useSessionMarks();
  const pinDrag = usePinDrag((group, key, target, after) =>
    group === "projects" ? moveProjectPinned(key, target, after) : movePinned(key, target, after),
  );
  const archivedToggle = (): MenuEntry[] =>
    marks.archived.size > 0
      ? [
          {
            label: marks.showArchived ? "Hide archived sessions" : "Show archived sessions",
            icon: marks.showArchived ? <SolarIcon name="hide" /> : <SolarIcon name="eye" />,
            keyHint: "V",
            onSelect: () => setShowArchived(!marks.showArchived),
          },
        ]
      : [];
  // The menu's Rename and Delete… from the keyboard; Delete still asks first.
  const rowKeys =
    (session: SidebarSession) =>
    (event: React.KeyboardEvent<HTMLElement>): void => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const file = session.goal ? null : session.path;
      if (event.key === "F2" && file && onRenameSession) {
        event.preventDefault();
        onRenameSession(session);
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        onDeleteSession &&
        (file || session.goal) &&
        deleteBlocked(session) === null
      ) {
        event.preventDefault();
        onDeleteSession(session);
      }
    };
  const sessionMenu =
    (session: SidebarSession, project: SidebarProject, pinList?: readonly string[]) =>
    (event: React.MouseEvent): void => {
      const elsewhere = session.windowLabel !== null && !session.here;
      // A saved session can be renamed, pinned, archived and deleted; a goal
      // can be pinned and deleted (as a goal), and a window's unsaved session
      // nothing yet.
      const file = session.goal ? null : session.path;
      const pinKey = pinKeyOf(session);
      const entries: MenuEntry[] = [];
      if (file) {
        if (onRenameSession) {
          entries.push({
            label: "Rename",
            icon: <SolarIcon name="pen" />,
            keyHint: "R",
            onSelect: () => onRenameSession(session),
          });
        }
      }
      if (pinKey) {
        entries.push(
          {
            label: session.pinned ? "Unpin" : "Pin",
            icon: session.pinned ? <SolarIcon name="unpin" /> : <SolarIcon name="pin" />,
            keyHint: "P",
            onSelect: () => setPinned(pinKey, !session.pinned),
          },
          ...moveEntries(pinList, pinKey, movePinned),
          "sep",
        );
      }
      if (!session.here) {
        entries.push({
          label: elsewhere ? "Go to its window" : "Open",
          icon: <SolarIcon name="right" />,
          keyHint: "O",
          onSelect: () => onSession(session, project),
        });
      }
      if (onSessionNewWindow && !session.windowLabel && session.path && !session.goal) {
        entries.push({
          label: "Open in new window",
          icon: <SolarIcon name="window" />,
          keyHint: "W",
          onSelect: () => onSessionNewWindow(session, project),
        });
      }
      if (entries.length > 0 && entries[entries.length - 1] !== "sep") entries.push("sep");
      entries.push({
        label: "Copy title",
        icon: <SolarIcon name="copy" />,
        keyHint: "C",
        onSelect: () => copyText(session.title),
      });
      if (file) {
        entries.push({
          label: "Copy file path",
          icon: <SolarIcon name="file" />,
          keyHint: "F",
          onSelect: () => copyText(file),
        });
      }
      if (session.parked && onCloseParked) {
        entries.push("sep", {
          label: "Close",
          icon: <SolarIcon name="close" />,
          keyHint: "X",
          onSelect: () => onCloseParked(session),
        });
      }
      if (session.goal && onDeleteSession) {
        const blocked = deleteBlocked(session);
        entries.push("sep", {
          label: "Delete\u2026",
          icon: <SolarIcon name="trash" />,
          keyHint: "D",
          disabled: blocked !== null,
          title: blocked ?? undefined,
          onSelect: () => onDeleteSession(session),
        });
      }
      if (file) {
        const blocked = deleteBlocked(session);
        entries.push("sep", {
          label: session.archived ? "Unarchive" : "Archive",
          icon: <SolarIcon name="archive" />,
          keyHint: "A",
          onSelect: () => setArchived(file, !session.archived),
        });
        if (onDeleteSession) {
          entries.push({
            label: "Delete\u2026",
            icon: <SolarIcon name="trash" />,
            keyHint: "D",
            disabled: blocked !== null,
            title: blocked ?? undefined,
            onSelect: () => onDeleteSession(session),
          });
        }
      }
      entries.push(
        ...(archivedToggle().length > 0 ? (["sep", ...archivedToggle()] as MenuEntry[]) : []),
      );
      ctx.open(event, session.title, entries);
    };
  const projectMenu =
    (p: SidebarProject, open: boolean, pinList?: readonly string[]) =>
    (event: React.MouseEvent): void => {
      const entries: MenuEntry[] = [
        {
          label: "New session",
          icon: <SolarIcon name="add" />,
          keyHint: "N",
          onSelect: () => onProject(p),
        },
      ];
      if (onAllSessions) {
        entries.push({
          label: "All sessions",
          icon: <SolarIcon name="list" />,
          keyHint: "L",
          onSelect: () => onAllSessions(p),
        });
      }
      if (p.sessions.length > 0 && !query.trim()) {
        entries.push({
          label: open ? "Fold sessions" : "Show sessions",
          icon: open ? <SolarIcon name="chevr" /> : <SolarIcon name="chev" />,
          keyHint: "F",
          onSelect: () => toggle(p.path),
        });
      }
      const pinned = marks.pinnedProjects.includes(p.path);
      entries.push({
        label: pinned ? "Unpin" : "Pin",
        icon: pinned ? <SolarIcon name="unpin" /> : <SolarIcon name="pin" />,
        keyHint: "P",
        onSelect: () => setProjectPinned(p.path, !pinned),
      });
      entries.push(...moveEntries(pinList, p.path, moveProjectPinned), "sep");
      if (onRevealProject) {
        entries.push({
          label: isMac() ? "Reveal in Finder" : "Open folder",
          icon: <SolarIcon name="folder" />,
          keyHint: "R",
          onSelect: () => onRevealProject(p),
        });
      }
      entries.push({
        label: "Copy path",
        icon: <SolarIcon name="copy" />,
        keyHint: "C",
        onSelect: () => copyText(p.path),
      });
      entries.push(
        ...(archivedToggle().length > 0 ? (["sep", ...archivedToggle()] as MenuEntry[]) : []),
      );
      if (onHideProject) {
        entries.push("sep", {
          label: "Remove from list",
          icon: <SolarIcon name="hide" />,
          keyHint: "X",
          title: "Its folder and files stay on your computer",
          onSelect: () => onHideProject(p),
        });
      }
      ctx.open(event, p.name, entries);
    };
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects
      .map((p) =>
        p.name.toLowerCase().includes(q)
          ? p
          : { ...p, sessions: p.sessions.filter((s) => s.title.toLowerCase().includes(q)) },
      )
      .filter((p) => p.sessions.length > 0 || p.name.toLowerCase().includes(q));
  }, [projects, query]);
  const pinnedOrder = marks.pinnedProjects;
  // Pinned sessions leave their project for the Pinned section, in the order the user put them.
  const pinOrder = useMemo(() => [...marks.pinned], [marks.pinned]);
  const [pinnedShown, otherShown, pinnedRows] = useMemo(() => {
    const at = (p: SidebarProject): number => pinnedOrder.indexOf(p.path);
    const rows: ModeRow[] = [];
    const rest = shown.map((p) => {
      const own = p.sessions.filter((s) => s.pinned);
      if (own.length === 0) return p;
      rows.push(...own.map((session) => ({ session, project: p })));
      return { ...p, sessions: p.sessions.filter((s) => !s.pinned) };
    });
    const pinned = rest.filter((p) => at(p) >= 0).sort((a, b) => at(a) - at(b));
    return [pinned, rest.filter((p) => at(p) < 0), byPinOrder(rows, pinOrder)];
  }, [shown, pinnedOrder, pinOrder]);
  const searching = query.trim() !== "";
  const unreadSet = useUnreadSessions();
  const allSessions = projects.flatMap((p) => p.sessions);
  // A session that just finished waits in Now for its unread mark (sidebar-now.ts).
  const [finishing, setFinishing] = useState<Finishing>(() => ({
    status: new Map(),
    linger: new Set(),
    touched: new Map(),
  }));
  const finishingNow = nextFinishing(finishing, allSessions, unreadSet);
  if (finishingNow !== finishing) setFinishing(finishingNow);
  const linger = finishingNow.linger;
  const touched = finishingNow.touched;
  useEffect(() => {
    if (linger.size === 0) return;
    const t = window.setTimeout(
      () => setFinishing((f) => (f.linger === linger ? { ...f, linger: new Set() } : f)),
      LINGER_MS,
    );
    return () => window.clearTimeout(t);
  }, [linger]);
  // The session open here keeps the place it had when it was opened.
  const [held, setHeld] = useState<Held>(() => new Map());
  const heldNow = nextHeld(held, allSessions, (s) => placementOf(s, unreadSet, linger, touched));
  if (heldNow !== held) setHeld(heldNow);
  // Ticks when a session's two hours in Now run out, so it goes back to its project.
  const [clock, setClock] = useState(0);
  const arranged = useMemo(
    () => arrangeSidebar({ projects, unread: unreadSet, held: heldNow, linger, touched }),
    // `clock` re-arranges once a kept row's time is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, unreadSet, heldNow, linger, touched, clock],
  );
  const expiresMs = arranged.expiresMs;
  useEffect(() => {
    if (expiresMs === null) return;
    const t = window.setTimeout(
      () => setClock((c) => c + 1),
      Math.max(0, expiresMs - Date.now()) + 50,
    );
    return () => window.clearTimeout(t);
  }, [expiresMs]);
  const sliceOf = useMemo(() => {
    const map = new Map<string, ProjectSlice>();
    for (const s of arranged.active) map.set(s.project.path, s);
    // A quiet project lists everything it has once opened.
    for (const s of arranged.quiet)
      map.set(s.project.path, { ...s, recent: [...s.recent, ...s.older], older: [] });
    return map;
  }, [arranged]);
  const [nowAll, setNowAll] = useState(false);
  const [olderShown, setOlderShown] = useState<ReadonlySet<string>>(() => new Set());
  const showOlder = (path: string, on: boolean): void =>
    setOlderShown((prev) => {
      const next = new Set(prev);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  // A search shows every match, folded or not.
  const sectionOpen = (id: string): boolean => searching || !sections.folded.has(id);
  /**
   * `pinList`: the pinned projects in order, when it's listed in Pinned.
   * `slice`: its recent and older rows; a search lists every match instead.
   */
  const renderProject = (
    p: SidebarProject,
    pinList?: readonly string[],
    slice?: ProjectSlice,
  ): React.ReactElement => {
    const open = searching || !folded.has(p.path);
    const listId = `proj-${p.path.replace(/[^\w-]/g, "_")}`;
    const recent = slice ? slice.recent : p.sessions;
    const older = slice ? slice.older : [];
    const deeper = depthOf(depths, p.path) > SIDEBAR_SESSIONS;
    // Paging deeper lists older rows, so it opens them too.
    const olderOpen = older.length === 0 || deeper || olderShown.has(p.path);
    // A search lists its matches; "Show more" and "Show fewer" page the usual list.
    const canMore = !searching && p.more === true && olderOpen;
    const canFewer = !searching && (deeper || (older.length > 0 && olderShown.has(p.path)));
    const listed = recent.length + older.length > 0 || canMore;
    const counts = slice?.nowCounts;
    const urgent = tileStatus(p.sessions.map((s) => s.status));
    const menu = projectMenu(p, open, pinList);
    return (
      <div
        key={p.path}
        className="proj"
        data-glide={`p:${p.path}`}
        data-glide-scope={p.path}
        role="group"
        aria-label={p.name}
        {...(pinList && pinDrag.item("projects", p.path))}
      >
        <div className="proj-head">
          <button
            type="button"
            className="proj-row"
            {...(pinList && pinDrag.handle("projects", p.path))}
            data-busy={p.busy || undefined}
            title={p.path}
            aria-expanded={listed ? open : undefined}
            aria-controls={listed ? listId : undefined}
            onClick={() => (listed ? toggle(p.path) : onProject(p))}
            onContextMenu={menu}
          >
            <span className="proj-critter" aria-hidden="true">
              <DotCritter
                critter={dotLookFor(p.path)}
                size={20}
                fill
                seed={p.path}
                mood={urgent === "ask" || urgent === "plan" ? "needs" : p.busy ? "working" : "idle"}
              />
              {urgent && <span className="proj-tile-mark" data-status={urgent} />}
            </span>
            <span className="trunc">{p.name}</span>
            {urgent && <span className="sr-only">{`. ${STATUS_LONG[urgent]}`}</span>}
            {/* Now already speaks these sessions; the counts are for the eye. */}
            {counts && counts.ask > 0 && (
              <span className="proj-count" data-state="ask" aria-hidden="true">
                <StatusGlyph status="ask" size={10} />
                {counts.ask}
              </span>
            )}
            {counts && counts.run > 0 && (
              <span className="proj-count" data-state="run" aria-hidden="true">
                <StatusGlyph status="run" size={10} />
                {counts.run}
              </span>
            )}
            {listed && (
              <span className="proj-chev" aria-hidden="true">
                <SolarIcon name="chev" size={12} />
              </span>
            )}
          </button>
          <span className="proj-keys">
            <button
              type="button"
              className="ghost"
              aria-label={`More for ${p.name}`}
              title="More"
              aria-haspopup="menu"
              onClick={menu}
            >
              <SolarIcon name="dots" />
            </button>
            <button
              type="button"
              className="ghost"
              aria-label={`New session in ${p.name}`}
              title="New session here"
              onClick={() => onProject(p)}
            >
              <SolarIcon name="add" />
            </button>
          </span>
        </div>
        {open && listed && (
          <div id={listId} className="proj-tree">
            {inProjectOrder(p, olderOpen ? [...recent, ...older] : recent).map((s) => (
              <SessionRow
                key={s.key}
                session={s}
                onClick={() => onSession(s, p)}
                onIntent={onSessionIntent && (() => onSessionIntent(s, p))}
                onContextMenu={sessionMenu(s, p)}
                onKeys={rowKeys(s)}
              />
            ))}
            {!olderOpen && (
              <button
                type="button"
                className="srow srow-more"
                data-glide={`older:${p.path}`}
                onClick={() => showOlder(p.path, true)}
              >
                <span className="t">{older.length} older</span>
              </button>
            )}
            {canMore && (
              <button
                type="button"
                className="srow srow-more"
                data-glide={`more:${p.path}`}
                onClick={() => showMoreSessions(p.path)}
              >
                <span className="t">Show more</span>
              </button>
            )}
            {canFewer && (
              <button
                type="button"
                className="srow srow-more"
                data-glide={`fewer:${p.path}`}
                onClick={() => {
                  if (deeper) showFewerSessions(p.path);
                  showOlder(p.path, false);
                }}
              >
                <span className="t">Show fewer</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };
  const [modePinned, modeRows] = useMemo(() => {
    const rows = modeList?.rows ?? [];
    const q = query.trim().toLowerCase();
    const found = q ? rows.filter((r) => r.session.title.toLowerCase().includes(q)) : rows;
    return [
      byPinOrder(
        found.filter((r) => r.session.pinned),
        pinOrder,
      ),
      found.filter((r) => !r.session.pinned),
    ];
  }, [modeList, query, pinOrder]);
  /** `pinList`: the pinned rows' keys in order, when it's listed in Pinned. */
  const renderRow = (
    { session, project }: ModeRow,
    hint?: string,
    pinList?: readonly string[],
  ): React.ReactElement => {
    const pinKey = pinList ? pinKeyOf(session) : null;
    return (
      <SessionRow
        key={session.key}
        session={session}
        hint={hint}
        pin={
          pinKey
            ? { item: pinDrag.item("rows", pinKey), handle: pinDrag.handle("rows", pinKey) }
            : undefined
        }
        onClick={() => onSession(session, project)}
        onIntent={onSessionIntent && (() => onSessionIntent(session, project))}
        onContextMenu={sessionMenu(session, project, pinList)}
        onKeys={rowKeys(session)}
      />
    );
  };
  const pinnedSection = (rows: readonly ModeRow[], groups: readonly SidebarProject[] = []) => {
    const rowKeys = rows.map((r) => pinKeyOf(r.session) ?? "");
    const groupKeys = groups.map((g) => g.path);
    return (
      rows.length + groups.length > 0 && (
        <>
          <SectionLabel
            label="Pinned"
            open={sectionOpen("pinned")}
            controls="side-pinned"
            onToggle={() => sections.toggle("pinned")}
          />
          {sectionOpen("pinned") && (
            <div id="side-pinned" role="group" aria-label="Pinned">
              {rows.map((r) => renderRow(r, view === "code" ? r.project.name : undefined, rowKeys))}
              {groups.map((g) =>
                renderProject(g, groupKeys, searching ? undefined : sliceOf.get(g.path)),
              )}
            </div>
          )}
        </>
      )
    );
  };
  const nowSection = (rows: readonly ModeRow[]) => {
    if (rows.length === 0) return null;
    const visible = nowAll ? rows : rows.filter((r, i) => i < NOW_CAP || r.session.here);
    return (
      <>
        <SectionLabel
          label="Now"
          count={rows.length}
          hot={rows.some((r) => needsYou(r.session.status))}
          open={sectionOpen("now")}
          controls="side-now"
          onToggle={() => sections.toggle("now")}
        />
        {sectionOpen("now") && (
          <div id="side-now" data-glide-scope="now" role="group" aria-label="Now">
            {visible.map((r) => renderRow(r, r.project.name))}
            {rows.length > NOW_CAP && (
              <button
                type="button"
                className="srow srow-more"
                data-glide="more:now"
                onClick={() => setNowAll(!nowAll)}
              >
                <span className="t">{nowAll ? "Show fewer" : "Show more"}</span>
              </button>
            )}
          </div>
        )}
      </>
    );
  };
  const pinnedProject = (p: SidebarProject): boolean => pinnedOrder.includes(p.path);
  const activeProjects = arranged.active.filter((s) => !pinnedProject(s.project));
  const quietProjects = arranged.quiet.filter((s) => !pinnedProject(s.project));
  const quietOpen = sections.folded.has(QUIET_OPEN);
  const projectList = searching ? otherShown : activeProjects.map((s) => s.project);

  return (
    <nav
      className="side slist"
      aria-label="Sessions"
      ref={navRef}
      data-view={view}
      data-list={listKey}
    >
      <label className="side-search">
        <SolarIcon name="find" />
        <span className="sr-only">Search sessions</span>
        <input
          ref={searchRef}
          type="search"
          placeholder="Search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (query) onQuery("");
            else searchRef.current?.blur();
          }}
        />
      </label>
      <div className="side-scroll" ref={scrollRef}>
        {view !== "code" ? (
          <>
            {pinnedSection(modePinned)}
            <SectionLabel
              label={MODE_LIST[view][0]}
              open={sectionOpen(view)}
              controls="side-mode-rows"
              onToggle={() => sections.toggle(view)}
            />
            {sectionOpen(view) &&
              (!modeList || modeList.loading ? (
                <RowsSkeleton className="side-skeleton" rows={4} />
              ) : modeList.error ? (
                <p className="side-note">{modeList.error}</p>
              ) : modeRows.length === 0 ? (
                <p className="side-note">
                  {modePinned.length > 0
                    ? query
                      ? "No other matches."
                      : `Every ${MODE_LIST[view][2]} is pinned.`
                    : query
                      ? "Nothing matches."
                      : MODE_LIST[view][1]}
                </p>
              ) : (
                <div
                  id="side-mode-rows"
                  data-glide-scope="mode-rows"
                  className="mode-rows"
                  role="group"
                  aria-label={MODE_LIST[view][0]}
                >
                  {modeRows.map((r) => renderRow(r))}
                </div>
              ))}
          </>
        ) : (
          <>
            {!searching && nowSection(arranged.now)}
            {pinnedSection(
              searching ? pinnedRows : byPinOrder(arranged.pinned, pinOrder),
              pinnedShown,
            )}
            <SectionLabel
              label="Projects"
              open={sectionOpen("projects")}
              controls="side-projects"
              onToggle={() => sections.toggle("projects")}
            >
              {onNewProject && (
                <button
                  type="button"
                  className="key key-sm"
                  title="Create a new project folder"
                  onClick={onNewProject}
                >
                  New
                </button>
              )}
              <button
                type="button"
                className="ghost"
                data-dust=""
                aria-label="Open a project"
                title="Open a project"
                onClick={onAddProject}
              >
                <SolarIcon name="add" />
              </button>
            </SectionLabel>
            {sectionOpen("projects") && (
              <div id="side-projects">
                {loading ? (
                  <RowsSkeleton className="side-skeleton" rows={4} label="Loading projects…" />
                ) : projectList.length === 0 ? (
                  <p className="side-note">
                    {query
                      ? pinnedShown.length + pinnedRows.length > 0
                        ? "No other matches."
                        : "Nothing matches."
                      : quietProjects.length > 0
                        ? "Nothing in the last two days."
                        : pinnedShown.length > 0
                          ? "Every project is pinned."
                          : "No projects yet."}
                  </p>
                ) : searching ? (
                  otherShown.map((p) => renderProject(p))
                ) : (
                  activeProjects.map((s) => renderProject(s.project, undefined, s))
                )}
              </div>
            )}
            {!searching && quietProjects.length > 0 && (
              <>
                <SectionLabel
                  label="Quiet"
                  count={quietProjects.length}
                  open={quietOpen}
                  controls="side-quiet"
                  onToggle={() => sections.toggle(QUIET_OPEN)}
                />
                {quietOpen && (
                  <div id="side-quiet" role="group" aria-label="Quiet">
                    {quietProjects.map((s) =>
                      renderProject(s.project, undefined, sliceOf.get(s.project.path)),
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      {footer && (
        <div className="side-foot" ref={footRef}>
          {footer}
        </div>
      )}
      {ctx.menu}
    </nav>
  );
});
