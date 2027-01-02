import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SECTION_NAME_MAX,
  createSection,
  deleteSection,
  movePinned,
  moveProjectPinned,
  moveToSection,
  renameSection,
  setArchived,
  setPinned,
  setProjectPinned,
  goalPinKey,
  setShowArchived,
  setSidebarLayout,
  sessionKey,
  useSessionMarks,
  type SidebarSection,
} from "./session-marks";
import { useContextMenu, type MenuEntry } from "./ContextMenu";
import { dotLookFor } from "./CritterMark";
import { DotCritter } from "./DotCritter";
import { FadeSwap } from "./FadeSwap";
import { FoldGroup } from "./FoldGroup";
import { PlayNameModal } from "./PlayDialogs";
import { StatusGlyph, STATUS_LONG, STATUS_WORD } from "./StatusGlyph";
import { useUnreadSessions } from "./session-unread";
import { matchesSession } from "./session-search";
import { needsYou, tileStatus } from "./session-status";
import { useSidebarFrost } from "./sidebar-frost";
import { Icon } from "./Icon";
import { SideTop } from "./SideTop";
import type { ModeRow, SidebarProject, SidebarSession, SidebarView } from "./useWindowSessions";
import type { PlayChannelState, PlayCritter } from "./agent";
import { HOME_MODE_KEYS, type HomeGroup } from "./home-recents";
import { arrangeList, moveInList, useListOrder } from "./list-order";
import { RowsSkeleton } from "./Skeleton";
import { usePinDrag, type PinHandleProps, type PinItemProps } from "./usePinDrag";
import { useSidebarGlide } from "./sidebar-glide";
import { useJumpKeys } from "./sidebar-jump";
import { keepOrder, orderOf, useSteady } from "./sidebar-steady";
import {
  arrangeSidebar,
  inProjectOrder,
  isLive,
  nextFinishing,
  nextHeld,
  nextHomes,
  nextLeft,
  oneList,
  placementOf,
  sectionGroups,
  sidebarMemory,
  sortRows,
  steadyOf,
  withoutMoved,
  type ArrangedSidebar,
  type Finishing,
  type Held,
  type Left,
  type ProjectSlice,
} from "./sidebar-now";
import {
  SIDEBAR_SESSIONS,
  depthOf,
  showFewerSessions,
  showMoreSessions,
  useSidebarDepths,
} from "./sidebar-depth";

type SessionIntent = "hover" | "leave" | "focus";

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
  /** Home: each mode's latest work, listed in place of the view's own list. */
  readonly home?: readonly HomeGroup[];
  /** Home's Play rows: continue that channel. */
  readonly onChannel?: (channel: PlayChannelState) => void;
  readonly onSessionIntent?: (
    session: SidebarSession,
    project: SidebarProject,
    intent: SessionIntent,
  ) => void;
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
  /** Delete… for several selected sessions at once (saved ones; goals are left out). */
  readonly onDeleteSessions?: (sessions: readonly SidebarSession[]) => void;
  /** Drops a new session left unsent (a parked row) from the list. */
  readonly onCloseParked?: (session: SidebarSession) => void;
  readonly onRevealProject?: (project: SidebarProject) => void;
  readonly onHideProject?: (project: SidebarProject) => void;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly header?: ReactNode;
  readonly footer?: ReactNode;
  /** The New row at the top (the rail's + while the list is beside it), named for the mode. */
  readonly onNew?: (event?: React.MouseEvent) => void;
  readonly newLabel?: string;
  /** On the new-session page: the New row is the current place. */
  readonly newCurrent?: boolean;
}

/** "5m ago" as "5m", "just now" as "now": the row's time in its narrow slot. Empty when unknown. */
export function shortWhen(when: string): string {
  const w = when.trim();
  if (w === "" || w === "—") return "";
  if (w === "just now") return "now";
  return w.replace(/ ago$/, "");
}

// These states keep their label in place of the time, even on compact rows.
const SHOWN_WORD: ReadonlySet<SidebarSession["status"]> = new Set([
  "run",
  "ask",
  "plan",
  "limited",
]);

// Rows receive fresh menu and drag handlers even when all their visible details are unchanged.
const RowDetails = memo(function RowDetails({
  title,
  caption,
  recent,
  project,
  projectPath,
  branch,
  recorded,
  open,
  marked,
  time,
  status,
  showWord,
}: {
  title: string;
  caption?: string;
  recent: boolean;
  project?: string;
  projectPath?: string;
  branch?: string;
  recorded: boolean;
  open: boolean;
  marked: boolean;
  time: string;
  status: SidebarSession["status"];
  showWord: boolean;
}) {
  const textOnly = status === "ok" || status === "stop";
  return (
    <>
      <span className="t trunc">
        <FadeSwap swapKey={title} className="trunc">
          {title}
        </FadeSwap>
        {!recent && caption && (
          <FadeSwap swapKey={caption} className="srow-caption trunc">
            {caption}
          </FadeSwap>
        )}
      </span>
      {project !== undefined && <span className="sr-only">{`, in ${project}`}</span>}
      <span className="srow-end">
        {(recent || branch) && (
          <span className="srow-location" aria-hidden="true">
            {recent && projectPath !== undefined && (
              <span
                className="srow-project trunc"
                style={
                  {
                    "--project-tint": `var(--play-${dotLookFor(projectPath).tint})`,
                  } as React.CSSProperties
                }
              >
                {project}
              </span>
            )}
            {branch && (
              <span
                className="srow-branch"
                title={
                  recorded
                    ? `Last recorded branch: ${branch}`
                    : open
                      ? `Branch: ${branch}`
                      : `Works in its own worktree on ${branch}`
                }
              >
                <Icon name="branch" size={10} />
                <span className="trunc">{branch}</span>
              </span>
            )}
          </span>
        )}
        <FadeSwap
          swapKey={marked || !time ? `mark:${status}` : `when:${time}`}
          className="srow-slot"
          align="end"
        >
          {marked || !time ? (
            <span
              className="srow-mark"
              data-status={status}
              title={marked ? STATUS_LONG[status] : undefined}
            >
              {!textOnly && <StatusGlyph status={status} size={10} />}
              {(textOnly || showWord) && (
                <span className="srow-status" aria-hidden="true">
                  {STATUS_WORD[status]}
                </span>
              )}
            </span>
          ) : (
            <span className="srow-when" aria-hidden="true">
              {time}
            </span>
          )}
        </FadeSwap>
      </span>
    </>
  );
});

function SessionRow({
  session,
  lead,
  recent = false,
  face,
  pin,
  marked: selected = false,
  onClick,
  onIntent,
  onContextMenu,
  onKeys,
}: {
  readonly session: SidebarSession;
  /** Its project, for a row listed away from it. */
  readonly lead?: SidebarProject;
  readonly recent?: boolean;
  /** Leads the row in place of the project's critter (a Play channel's captain). */
  readonly face?: PlayCritter;
  /** Listed in Pinned: it can be dragged (or Alt+Up/Down) into a new place. */
  readonly pin?: { readonly item: PinItemProps; readonly handle: PinHandleProps };
  /** Selected with ⌘/Ctrl- or Shift-click, for an action on several at once. */
  readonly marked?: boolean;
  readonly onClick: (event: React.MouseEvent) => void;
  readonly onIntent?: (intent: SessionIntent) => void;
  readonly onContextMenu?: (event: React.MouseEvent) => void;
  /** F2 renames, Delete deletes: the right-click menu's actions from the keyboard. */
  readonly onKeys?: (event: React.KeyboardEvent<HTMLElement>) => void;
}): React.ReactElement {
  const caption = lead && session.status === "run" ? session.caption : undefined;
  const branch = session.branch ?? (recent ? session.recordedBranch : undefined);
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
  const time = shortWhen(session.when);
  const showWord =
    SHOWN_WORD.has(session.status) ||
    (recent && (session.status === "bad" || session.status === "stop"));
  const marked = showWord || unread;
  const spoken = [
    selected && "Selected",
    unread && "Unread",
    session.pinned && "Pinned",
    session.archived && "Archived",
    where,
  ].filter((w): w is string => typeof w === "string");
  return (
    <button
      type="button"
      className={recent ? "srow srow-recent" : "srow"}
      data-glide={`s:${session.key}`}
      {...pin?.item}
      {...pin?.handle}
      data-state={session.status}
      data-archived={session.archived || undefined}
      data-marked={selected || undefined}
      data-unread={unread || undefined}
      aria-current={session.here ? "true" : undefined}
      aria-busy={session.opening || undefined}
      data-opening={session.opening || undefined}
      title={[session.title, caption, lead?.name, where].filter(Boolean).join("\n")}
      data-tip="split"
      onClick={onClick}
      onPointerEnter={() => onIntent?.("hover")}
      onPointerLeave={() => onIntent?.("leave")}
      onFocus={() => onIntent?.("focus")}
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
      {!recent && (face || lead) && (
        <span className="srow-lead" aria-hidden="true">
          <DotCritter critter={face ?? dotLookFor(lead!.path)} size={14} seed={lead?.path} />
        </span>
      )}
      <RowDetails
        title={session.title}
        caption={caption}
        recent={recent}
        project={lead?.name}
        projectPath={lead?.path}
        branch={branch}
        recorded={!session.branch}
        open={!!session.windowLabel}
        marked={marked}
        time={time}
        status={session.status}
        showWord={showWord}
      />
      <span className="sr-only">
        {". "}
        <span className="srow-word">{STATUS_WORD[session.status]}</span>
      </span>
      {time && <span className="sr-only">{`, ${session.when}`}</span>}
      {branch && (
        <span className="sr-only">
          {session.branch ? `. On ${branch}` : `. Last recorded branch: ${branch}`}
        </span>
      )}
      {spoken.length > 0 && <span className="sr-only">{`. ${spoken.join(". ")}.`}</span>}
    </button>
  );
}

/** How long a session that just finished waits in Recents for its unread mark (or its file's new time). */
const LINGER_MS = 1500;
/** How many Recents rows show before "Show more"; one still unseen, or left here, always shows. */
const NOW_CAP = 8;
/** How many rows One list shows at first, and adds per "Show more". */
const ONE_LIST_STEP = 20;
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
  glide = label,
  count,
  hot,
  open,
  controls,
  onToggle,
  onContextMenu,
  grip,
  children,
}: {
  readonly label: string;
  /** Its glide key, when the label may not be unique (a section the user named). */
  readonly glide?: string;
  readonly count?: number;
  /** Something in it needs you: the count takes the heat. */
  readonly hot?: boolean;
  readonly open: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
  readonly onContextMenu?: (event: React.MouseEvent) => void;
  /** Drags the whole section to a new place in the list (or Alt+Up/Down). */
  readonly grip?: PinHandleProps;
  readonly children?: ReactNode;
}): React.ReactElement {
  return (
    <div
      className="side-label"
      data-glide={`label:${glide}`}
      data-hot={hot || undefined}
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        className="side-fold"
        aria-expanded={open}
        aria-controls={controls}
        title={open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        onClick={onToggle}
        {...grip}
      >
        <span>{label}</span>
        {count !== undefined && <span className="badge side-count">{count}</span>}
        <span className="side-fold-chev" aria-hidden="true">
          <Icon name="chev" size={12} />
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
      icon: <Icon name="send" />,
      keyHint: "U",
      onSelect: () => move(key, list[i - 1]!, false),
    });
  }
  if (i < list.length - 1) {
    out.push({
      label: "Move down",
      icon: <Icon name="down" />,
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
  home,
  onChannel,
  onSessionIntent,
  onProject,
  onAllSessions,
  onAddProject,
  onNewProject,
  onSessionNewWindow,
  onRenameSession,
  onDeleteSession,
  onDeleteSessions,
  onCloseParked,
  onRevealProject,
  onHideProject,
  query,
  onQuery,
  header,
  footer,
  onNew,
  newLabel = "New session",
  newCurrent = false,
}: SessionSidebarProps): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  useSidebarFrost(navRef, scrollRef, footRef, Boolean(footer));
  useJumpKeys(navRef);
  // Rows glide to their new places instead of jumping; a search just filters.
  // The first rows replace the skeleton in place, not as individual arrivals.
  const listLoading = home || view === "code" ? loading : !modeList || modeList.loading;
  const listKey = `${home ? "home" : view}:${listLoading ? "loading" : "ready"}`;
  const searching = query.trim() !== "";
  useSidebarGlide(scrollRef, !searching, listKey);
  const { folded, toggle } = useFolded(FOLDED_KEY);
  const depths = useSidebarDepths();
  const sections = useFolded(FOLDED_SECTIONS_KEY);
  const ctx = useContextMenu();
  const marks = useSessionMarks();
  // Each list's sections in their usual order; drag a heading (or Alt+Up/Down)
  // to put them in your own, kept per list.
  const homeOn = home !== undefined;
  const orderList = homeOn ? "home" : view;
  const knownSections = useMemo(
    () =>
      homeOn
        ? HOME_MODE_KEYS
        : [
            ...(view === "code" ? ["now"] : []),
            "pinned",
            ...marks.sections.map((s) => `sec:${s.id}`),
            "list",
            ...(view === "code" ? ["quiet"] : []),
          ],
    [homeOn, view, marks.sections],
  );
  const savedSections = useListOrder(orderList);
  // Code's projects (in Projects and Quiet) in the order you dragged them into.
  const savedProjects = useListOrder("projects");
  const quietOpen = sections.folded.has(QUIET_OPEN);
  const [olderShown, setOlderShown] = useState<ReadonlySet<string>>(() => new Set());
  // While the pointer is in the list its rows keep their places (sidebar-steady.ts).
  const listed = useRef<{ arranged: ArrangedSidebar; paths: readonly string[] } | null>(null);
  const steady = useSteady(
    scrollRef,
    [view, homeOn, marks, query, quietOpen, depths, olderShown, savedProjects, savedSections],
    () => ({
      rows: orderOf(listedKeys()),
      paths: orderOf(listed.current?.paths ?? []),
      places: listed.current && steadyOf(listed.current.arranged),
    }),
  );
  const inPlace = (rows: readonly ModeRow[]): readonly ModeRow[] =>
    keepOrder(
      rows,
      (r) => r.session.key,
      steady?.rows ?? null,
      (r) => r.session.here,
    );
  const projectPaths = useMemo(
    () =>
      keepOrder(
        projects.map((p) => p.path),
        (p) => p,
        steady?.paths ?? null,
        () => true,
      ),
    [projects, steady],
  );
  const moveListedProject = (path: string, target: string, after: boolean): void =>
    moveInList("projects", projectPaths, path, target, after);
  const pinDrag = usePinDrag((group, key, target, after) =>
    group === "sections"
      ? moveInList(orderList, knownSections, key, target, after)
      : group === "listed"
        ? moveListedProject(key, target, after)
        : group === "projects"
          ? moveProjectPinned(key, target, after)
          : movePinned(key, target, after),
  );
  const archivedToggle = (): MenuEntry[] =>
    marks.archived.size > 0
      ? [
          {
            label: marks.showArchived ? "Hide archived sessions" : "Show archived sessions",
            icon: marks.showArchived ? <Icon name="hide" /> : <Icon name="eye" />,
            keyHint: "V",
            onSelect: () => setShowArchived(!marks.showArchived),
          },
        ]
      : [];
  const sort = marks.view.sort;
  // A section to name: a new one (with the rows to move into it), or one renamed.
  const [naming, setNaming] = useState<
    { kind: "new"; keys: readonly string[] } | { kind: "rename"; section: SidebarSection } | null
  >(null);
  /** Move to each other section, out of its own, or into a new one. */
  const sectionEntries = (
    keys: readonly string[],
    current?: string,
    after: () => void = () => {},
  ): MenuEntry[] => {
    const own = current ? marks.sections.find((s) => s.id === current) : undefined;
    return [
      ...marks.sections
        .filter((s) => s.id !== current)
        .map((s): MenuEntry => ({
          label: `Move to ${s.name}`,
          icon: <Icon name="folder" />,
          onSelect: () => {
            moveToSection(keys, s.id);
            after();
          },
        })),
      ...(own
        ? [
            {
              label: `Remove from ${own.name}`,
              icon: <Icon name="unlink" />,
              onSelect: () => {
                moveToSection(keys, null);
                after();
              },
            },
          ]
        : []),
      {
        label: "New section\u2026",
        icon: <Icon name="add" />,
        keyHint: "S",
        onSelect: () => setNaming({ kind: "new", keys }),
      },
    ];
  };
  const sectionMenu =
    (section: SidebarSection) =>
    (event: React.MouseEvent): void => {
      ctx.open(event, section.name, [
        {
          label: "Rename\u2026",
          icon: <Icon name="pen" />,
          keyHint: "R",
          onSelect: () => setNaming({ kind: "rename", section }),
        },
        {
          label: "Delete section",
          icon: <Icon name="trash" />,
          keyHint: "D",
          title: "Its sessions go back to their projects",
          onSelect: () => deleteSection(section.id),
        },
      ]);
    };
  const viewMenu = (event: React.MouseEvent): void => {
    const { group } = marks.view;
    const entries: MenuEntry[] = [];
    if (view === "code") {
      entries.push(
        {
          label: "Group by project",
          checked: group === "project",
          keyHint: "G",
          onSelect: () => setSidebarLayout({ group: "project" }),
        },
        {
          label: "One list",
          checked: group === "none",
          keyHint: "O",
          onSelect: () => setSidebarLayout({ group: "none" }),
        },
        "sep",
      );
    }
    entries.push(
      {
        label: "Sort by last activity",
        checked: sort === "active",
        keyHint: "A",
        onSelect: () => setSidebarLayout({ sort: "active" }),
      },
      {
        label: "Sort by created",
        checked: sort === "created",
        keyHint: "C",
        onSelect: () => setSidebarLayout({ sort: "created" }),
      },
      "sep",
      {
        label: "New section\u2026",
        icon: <Icon name="add" />,
        keyHint: "N",
        onSelect: () => setNaming({ kind: "new", keys: [] }),
      },
      ...archivedToggle(),
    );
    ctx.open(event, "View", entries, { under: true });
  };
  const viewKey = (
    <button
      type="button"
      className="ghost side-view-key"
      aria-label="View options"
      title="Group, sort and sections"
      aria-haspopup="menu"
      onClick={viewMenu}
    >
      <Icon name="list" />
    </button>
  );
  // Several rows selected at once (⌘/Ctrl-click, Shift-click), by row key; another view starts clear.
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [markView, setMarkView] = useState(view);
  if (markView !== view) {
    setMarkView(view);
    setMarked(new Set());
    setAnchor(null);
  }
  const known = useMemo(() => {
    const map = new Map<string, ModeRow>();
    for (const p of projects)
      for (const s of p.sessions) map.set(s.key, { session: s, project: p });
    for (const r of modeList?.rows ?? []) map.set(r.session.key, r);
    return map;
  }, [projects, modeList]);
  // Only saved sessions and goals can be selected; one that left the list drops out.
  const markedRows = [...marked]
    .map((k) => known.get(k))
    .filter((r): r is ModeRow => r !== undefined && pinKeyOf(r.session) !== null);
  const clearMarks = (): void => {
    setMarked(new Set());
    setAnchor(null);
  };
  /** The rows as listed now, top to bottom: a Shift-click's range, and the order to hold. */
  function listedKeys(): string[] {
    return [...(navRef.current?.querySelectorAll<HTMLElement>('.srow[data-glide^="s:"]') ?? [])]
      .filter((el) => !el.closest("[data-folding]"))
      .map((el) => el.dataset.glide!.slice(2));
  }
  const rowClick =
    (session: SidebarSession, project: SidebarProject) =>
    (event: React.MouseEvent): void => {
      // macOS's Ctrl-click is a right-click.
      const toggle = isMac() ? event.metaKey : event.ctrlKey;
      if ((toggle || event.shiftKey) && pinKeyOf(session) !== null) {
        event.preventDefault();
        const order = event.shiftKey && anchor !== null ? listedKeys() : [];
        const a = order.indexOf(anchor ?? "");
        const b = order.indexOf(session.key);
        if (a >= 0 && b >= 0) {
          const range = order.slice(Math.min(a, b), Math.max(a, b) + 1).filter((k) => {
            const r = known.get(k);
            return r !== undefined && pinKeyOf(r.session) !== null;
          });
          setMarked((prev) => new Set([...prev, ...range]));
          return;
        }
        setMarked((prev) => {
          const next = new Set(prev);
          if (next.has(session.key)) next.delete(session.key);
          else next.add(session.key);
          return next;
        });
        setAnchor(session.key);
        return;
      }
      if (marked.size > 0) clearMarks();
      onSession(session, project);
    };
  /** The selected saved sessions (not goals), for Delete… */
  const markedFiles = (): SidebarSession[] =>
    markedRows.filter((r) => !r.session.goal && r.session.path).map((r) => r.session);
  const bulkMenu = (event: React.MouseEvent): void => {
    const rows = markedRows;
    const keys = rows.map((r) => pinKeyOf(r.session)!);
    const allPinned = rows.every((r) => r.session.pinned);
    const files = markedFiles();
    const allArchived = files.length > 0 && files.every((s) => s.archived);
    const shared = rows.every((r) => r.session.section === rows[0]?.session.section)
      ? rows[0]?.session.section
      : undefined;
    const entries: MenuEntry[] = [
      {
        label: allPinned ? "Unpin" : "Pin",
        icon: allPinned ? <Icon name="unpin" /> : <Icon name="pin" />,
        keyHint: "P",
        onSelect: () => {
          for (const k of keys) setPinned(k, !allPinned);
          clearMarks();
        },
      },
      ...sectionEntries(keys, shared, clearMarks),
    ];
    if (files.length > 0) {
      entries.push("sep", {
        label: allArchived ? "Unarchive" : "Archive",
        icon: <Icon name="archive" />,
        keyHint: "A",
        onSelect: () => {
          for (const s of files) setArchived(s.path!, !allArchived);
          clearMarks();
        },
      });
      if (onDeleteSessions) {
        entries.push({
          label: `Delete ${files.length}\u2026`,
          icon: <Icon name="trash" />,
          keyHint: "D",
          onSelect: () => onDeleteSessions(files),
        });
      }
    }
    entries.push("sep", {
      label: "Clear selection",
      icon: <Icon name="close" />,
      keyHint: "X",
      onSelect: clearMarks,
    });
    ctx.open(event, `${rows.length} selected`, entries);
  };
  const isBulk = (session: SidebarSession): boolean =>
    markedRows.length > 1 && marked.has(session.key);
  // The menu's Rename and Delete… from the keyboard; Delete still asks first.
  const rowKeys =
    (session: SidebarSession) =>
    (event: React.KeyboardEvent<HTMLElement>): void => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (isBulk(session) && (event.key === "Delete" || event.key === "Backspace")) {
        const files = markedFiles();
        if (onDeleteSessions && files.length > 0) {
          event.preventDefault();
          onDeleteSessions(files);
        }
        return;
      }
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
            icon: <Icon name="pen" />,
            keyHint: "R",
            onSelect: () => onRenameSession(session),
          });
        }
      }
      if (pinKey) {
        entries.push(
          {
            label: session.pinned ? "Unpin" : "Pin",
            icon: session.pinned ? <Icon name="unpin" /> : <Icon name="pin" />,
            keyHint: "P",
            onSelect: () => setPinned(pinKey, !session.pinned),
          },
          ...moveEntries(pinList, pinKey, movePinned),
          ...sectionEntries([pinKey], session.section),
          "sep",
        );
      }
      if (!session.here) {
        entries.push({
          label: elsewhere ? "Go to its window" : "Open",
          icon: <Icon name="right" />,
          keyHint: "O",
          onSelect: () => onSession(session, project),
        });
      }
      if (onSessionNewWindow && !session.windowLabel && session.path && !session.goal) {
        entries.push({
          label: "Open in new window",
          icon: <Icon name="window" />,
          keyHint: "W",
          onSelect: () => onSessionNewWindow(session, project),
        });
      }
      if (entries.length > 0 && entries[entries.length - 1] !== "sep") entries.push("sep");
      entries.push({
        label: "Copy title",
        icon: <Icon name="copy" />,
        keyHint: "C",
        onSelect: () => copyText(session.title),
      });
      if (file) {
        entries.push({
          label: "Copy file path",
          icon: <Icon name="file" />,
          keyHint: "F",
          onSelect: () => copyText(file),
        });
      }
      if (session.parked && onCloseParked) {
        entries.push("sep", {
          label: "Close",
          icon: <Icon name="close" />,
          keyHint: "X",
          onSelect: () => onCloseParked(session),
        });
      }
      if (session.goal && onDeleteSession) {
        const blocked = deleteBlocked(session);
        entries.push("sep", {
          label: "Delete\u2026",
          icon: <Icon name="trash" />,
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
          icon: <Icon name="archive" />,
          keyHint: "A",
          onSelect: () => setArchived(file, !session.archived),
        });
        if (onDeleteSession) {
          entries.push({
            label: "Delete\u2026",
            icon: <Icon name="trash" />,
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
    (
      p: SidebarProject,
      open: boolean,
      pinList?: readonly string[],
      shownOrder?: readonly string[],
    ) =>
    (event: React.MouseEvent): void => {
      const entries: MenuEntry[] = [
        {
          label: "New session",
          icon: <Icon name="add" />,
          keyHint: "N",
          onSelect: () => onProject(p),
        },
      ];
      if (onAllSessions) {
        entries.push({
          label: "All sessions",
          icon: <Icon name="list" />,
          keyHint: "L",
          onSelect: () => onAllSessions(p),
        });
      }
      if (p.sessions.length > 0 && !query.trim()) {
        entries.push({
          label: open ? "Fold sessions" : "Show sessions",
          icon: open ? <Icon name="chevr" /> : <Icon name="chev" />,
          keyHint: "F",
          onSelect: () => toggle(p.path),
        });
      }
      const pinned = marks.pinnedProjects.includes(p.path);
      entries.push({
        label: pinned ? "Unpin" : "Pin",
        icon: pinned ? <Icon name="unpin" /> : <Icon name="pin" />,
        keyHint: "P",
        onSelect: () => setProjectPinned(p.path, !pinned),
      });
      entries.push(
        ...(pinList
          ? moveEntries(pinList, p.path, moveProjectPinned)
          : moveEntries(shownOrder, p.path, moveListedProject)),
        "sep",
      );
      if (onRevealProject) {
        entries.push({
          label: isMac() ? "Reveal in Finder" : "Open folder",
          icon: <Icon name="folder" />,
          keyHint: "R",
          onSelect: () => onRevealProject(p),
        });
      }
      entries.push({
        label: "Copy path",
        icon: <Icon name="copy" />,
        keyHint: "C",
        onSelect: () => copyText(p.path),
      });
      entries.push(
        ...(archivedToggle().length > 0 ? (["sep", ...archivedToggle()] as MenuEntry[]) : []),
      );
      if (onHideProject) {
        entries.push("sep", {
          label: "Remove from list",
          icon: <Icon name="hide" />,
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
          : { ...p, sessions: p.sessions.filter((s) => matchesSession(s, q)) },
      )
      .filter((p) => p.sessions.length > 0 || p.name.toLowerCase().includes(q));
  }, [projects, query]);
  const pinnedOrder = marks.pinnedProjects;
  // Pinned sessions leave their project for the Pinned section, in the order the user put them.
  const pinOrder = useMemo(() => [...marks.pinned], [marks.pinned]);
  // Sectioned sessions leave it for their section (a search lists them there too).
  const [pinnedShown, otherShown, pinnedRows, sectionedRows] = useMemo(() => {
    const at = (p: SidebarProject): number => pinnedOrder.indexOf(p.path);
    const rows: ModeRow[] = [];
    const inSections: ModeRow[] = [];
    const rest = shown.map((p) => {
      const own = p.sessions.filter((s) => s.pinned);
      const placed = p.sessions.filter((s) => !s.pinned && s.section);
      if (own.length + placed.length === 0) return p;
      rows.push(...own.map((session) => ({ session, project: p })));
      inSections.push(...placed.map((session) => ({ session, project: p })));
      return { ...p, sessions: p.sessions.filter((s) => !s.pinned && !s.section) };
    });
    const pinned = rest.filter((p) => at(p) >= 0).sort((a, b) => at(a) - at(b));
    return [pinned, rest.filter((p) => at(p) < 0), byPinOrder(rows, pinOrder), inSections];
  }, [shown, pinnedOrder, pinOrder]);
  const unreadSet = useUnreadSessions();
  const allSessions = projects.flatMap((p) => p.sessions);
  // A session that just finished waits in Recents for its unread mark (sidebar-now.ts).
  const [finishing, setFinishing] = useState<Finishing>(
    () =>
      sidebarMemory.current?.finishing ?? {
        status: new Map(),
        linger: new Set(),
        touched: new Map(),
      },
  );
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
  const [held, setHeld] = useState<Held>(() => sidebarMemory.current?.held ?? new Map());
  // One left in Recents stays there a while, so clicking the next row doesn't move it.
  const [left, setLeft] = useState<Left>(() => sidebarMemory.current?.left ?? new Map());
  // One you pin or move goes there at once, held or not.
  const [homes, setHomes] = useState<ReadonlyMap<string, string>>(
    () => sidebarMemory.current?.homes ?? new Map(),
  );
  const homesNow = nextHomes(homes, allSessions);
  if (homesNow !== homes) setHomes(homesNow);
  const heldWas = withoutMoved(held, homes, homesNow);
  const leftWas = withoutMoved(left, homes, homesNow);
  const heldNow = nextHeld(heldWas, allSessions, (s) =>
    placementOf(s, unreadSet, linger, touched, undefined, leftWas),
  );
  const leftNow = heldNow === heldWas ? leftWas : nextLeft(leftWas, heldWas, heldNow);
  if (heldNow !== held) setHeld(heldNow);
  if (leftNow !== left) setLeft(leftNow);
  useEffect(() => {
    sidebarMemory.current = { finishing, held, left, homes };
  }, [finishing, held, left, homes]);
  // Ticks when a session's two hours in Recents run out, so it goes back to its project.
  const [clock, setClock] = useState(0);
  const arranged = useMemo(
    () =>
      arrangeSidebar({
        projects,
        unread: unreadSet,
        held: heldNow,
        linger,
        touched,
        left: leftNow,
        quietOpen,
        steady: steady?.places,
        sort,
      }),
    // `clock` re-arranges once a kept row's time is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, unreadSet, heldNow, linger, touched, leftNow, quietOpen, steady, sort, clock],
  );
  useLayoutEffect(() => {
    listed.current = { arranged, paths: projectPaths };
  }, [arranged, projectPaths]);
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
  const [oneShown, setOneShown] = useState(ONE_LIST_STEP);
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
    /** Its section's projects in order (Projects or Quiet), when it can be dragged among them. */
    shownOrder?: readonly string[],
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
    const menu = projectMenu(p, open, pinList, shownOrder);
    const dragGroup = pinList ? "projects" : shownOrder ? "listed" : null;
    return (
      <div
        key={p.path}
        className="proj"
        data-glide={`p:${p.path}`}
        data-glide-scope={p.path}
        role="group"
        aria-label={p.name}
        {...(dragGroup && pinDrag.item(dragGroup, p.path))}
      >
        <div className="proj-head">
          <button
            type="button"
            className="proj-row"
            {...(dragGroup && pinDrag.handle(dragGroup, p.path))}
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
            {/* Recents already speaks these sessions; the counts are for the eye. */}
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
                <Icon name="chev" size={12} />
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
              <Icon name="dots" />
            </button>
            <button
              type="button"
              className="ghost"
              aria-label={`New session in ${p.name}`}
              title="New session here"
              onClick={() => onProject(p)}
            >
              <Icon name="add" />
            </button>
          </span>
        </div>
        {/* A project gaining or losing its last row is already moved by the list glide. */}
        {listed && (
          <FoldGroup open={open} id={listId} className="proj-tree">
            {inPlace(
              inProjectOrder(p, olderOpen ? [...recent, ...older] : recent, sort).map(
                (session) => ({
                  session,
                  project: p,
                }),
              ),
            ).map((r) => renderRow(r))}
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
          </FoldGroup>
        )}
      </div>
    );
  };
  const [modePinned, modeSectioned, modeRows] = useMemo(() => {
    const rows = modeList?.rows ?? [];
    const q = query.trim().toLowerCase();
    const found = q ? rows.filter((r) => matchesSession(r.session, q)) : rows;
    const rest = found.filter((r) => !r.session.pinned && !r.session.section);
    return [
      byPinOrder(
        found.filter((r) => r.session.pinned),
        pinOrder,
      ),
      found.filter((r) => !r.session.pinned && r.session.section),
      sort === "created" ? sortRows(rest, sort) : rest,
    ];
  }, [modeList, query, pinOrder, sort]);
  /** `pinList`: the pinned rows' keys in order, when it's listed in Pinned. */
  const renderRow = (
    { session, project }: ModeRow,
    lead?: SidebarProject | "recent",
    pinList?: readonly string[],
  ): React.ReactElement => {
    const pinKey = pinList ? pinKeyOf(session) : null;
    return (
      <SessionRow
        key={session.key}
        session={session}
        lead={lead === "recent" ? project : lead}
        recent={lead === "recent"}
        pin={
          pinKey
            ? { item: pinDrag.item("rows", pinKey), handle: pinDrag.handle("rows", pinKey) }
            : undefined
        }
        marked={marked.has(session.key)}
        onClick={rowClick(session, project)}
        onIntent={onSessionIntent && ((intent) => onSessionIntent(session, project, intent))}
        onContextMenu={isBulk(session) ? bulkMenu : sessionMenu(session, project, pinList)}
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
            grip={grip("pinned")}
          >
            {firstLabel === "pinned" && viewKey}
          </SectionLabel>
          <FoldGroup open={sectionOpen("pinned")} id="side-pinned" role="group" aria-label="Pinned">
            {rows.map((r) => renderRow(r, view === "code" ? r.project : undefined, rowKeys))}
            {groups.map((g) =>
              renderProject(g, groupKeys, searching ? undefined : sliceOf.get(g.path)),
            )}
          </FoldGroup>
        </>
      )
    );
  };
  const nowSection = (rows: readonly ModeRow[]) => {
    if (rows.length === 0) return null;
    // Past the cap only what you've seen folds away, and not as you leave it.
    const short = inPlace(rows).filter(
      ({ session: s }, i) =>
        i < NOW_CAP || s.here || isLive(s, unreadSet) || needsYou(s.status) || leftNow.has(s.key),
    );
    const visible = nowAll ? inPlace(rows) : short;
    return (
      <>
        <SectionLabel
          label="Recents"
          count={rows.length}
          hot={rows.some((r) => needsYou(r.session.status))}
          open={sectionOpen("now")}
          controls="side-now"
          onToggle={() => sections.toggle("now")}
          grip={grip("now")}
        >
          {firstLabel === "now" && viewKey}
        </SectionLabel>
        <FoldGroup
          open={sectionOpen("now")}
          id="side-now"
          data-glide-scope="now"
          role="group"
          aria-label="Recents"
        >
          {visible.map((r) => renderRow(r, "recent"))}
          {rows.length > short.length && (
            <button
              type="button"
              className="srow srow-more"
              data-glide="more:now"
              onClick={() => setNowAll(!nowAll)}
            >
              <span className="t">{nowAll ? "Show fewer" : "Show more"}</span>
            </button>
          )}
        </FoldGroup>
      </>
    );
  };
  const sectionList = (rows: readonly ModeRow[]) =>
    sectionGroups(rows, marks.sections, sort).filter((g) => !searching || g.rows.length > 0);
  const modeSections = view === "code" ? [] : sectionList(modeSectioned);
  const codeSections =
    view === "code" ? sectionList(searching ? sectionedRows : arranged.sectioned) : [];
  const customSections = (groups: ReturnType<typeof sectionList>) =>
    groups.map(({ section, rows }): readonly [string, ReactNode] => {
      const key = `sec:${section.id}`;
      const id = `side-sec-${section.id.replace(/[^\w-]/g, "_")}`;
      const open = sectionOpen(key);
      const menu = sectionMenu(section);
      return [
        key,
        <>
          <SectionLabel
            label={section.name}
            glide={key}
            count={rows.length}
            hot={rows.some((r) => needsYou(r.session.status))}
            open={open}
            controls={id}
            onToggle={() => sections.toggle(key)}
            onContextMenu={menu}
            grip={grip(key)}
          >
            {firstLabel === key && viewKey}
            <button
              type="button"
              className="ghost"
              aria-label={`More for ${section.name}`}
              title="More"
              aria-haspopup="menu"
              onClick={menu}
            >
              <Icon name="dots" />
            </button>
          </SectionLabel>
          <FoldGroup
            open={open}
            id={id}
            className="side-sec"
            data-glide-scope={key}
            role="group"
            aria-label={section.name}
          >
            {rows.length === 0 ? (
              <p className="side-note">Move sessions here from their menu.</p>
            ) : (
              inPlace(rows).map((r) => renderRow(r, view === "code" ? r.project : undefined))
            )}
          </FoldGroup>
        </>,
      ];
    });
  const oneListOn = view === "code" && marks.view.group === "none";
  const oneRows = !oneListOn
    ? []
    : searching
      ? sortRows(
          otherShown.flatMap((p) => p.sessions.map((session) => ({ session, project: p }))),
          sort,
        )
      : oneList(arranged, sort);
  const codePinned = searching ? pinnedRows : byPinOrder(arranged.pinned, pinOrder);
  const projectTools = (
    <>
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
        <Icon name="add" />
      </button>
    </>
  );
  const pinnedProject = (p: SidebarProject): boolean => pinnedOrder.includes(p.path);
  const projectRank = new Map(arrangeList(projectPaths, savedProjects).map((path, i) => [path, i]));
  const inYourOrder = (slices: readonly ProjectSlice[]): ProjectSlice[] =>
    slices
      .filter((s) => !pinnedProject(s.project))
      .sort(
        (a, b) => (projectRank.get(a.project.path) ?? 0) - (projectRank.get(b.project.path) ?? 0),
      );
  const activeProjects = inYourOrder(arranged.active);
  const quietProjects = inYourOrder(arranged.quiet);
  const activeOrder = activeProjects.map((s) => s.project.path);
  const quietOrder = quietProjects.map((s) => s.project.path);
  const quietShown = view === "code" && !oneListOn && !searching && quietProjects.length > 0;
  const sectionOrder = arrangeList(knownSections, savedSections);
  const shownSections = new Set<string>(
    view !== "code"
      ? [
          ...(modePinned.length > 0 ? ["pinned"] : []),
          ...modeSections.map((g) => `sec:${g.section.id}`),
          "list",
        ]
      : [
          ...(!searching && arranged.now.length > 0 ? ["now"] : []),
          ...(codePinned.length + pinnedShown.length > 0 ? ["pinned"] : []),
          ...codeSections.map((g) => `sec:${g.section.id}`),
          "list",
          ...(quietShown ? ["quiet"] : []),
        ],
  );
  /** The first section label in the list carries the View key. */
  const firstLabel = sectionOrder.find((key) => shownSections.has(key)) ?? "list";
  // A search filters in place: sections only move while the whole list shows.
  function grip(key: string): PinHandleProps | undefined {
    return searching ? undefined : pinDrag.handle("sections", key);
  }
  /** The list's sections in your order, each dragged by its heading. */
  const inOrder = (blocks: readonly (readonly [string, ReactNode])[]): ReactNode => {
    const byKey = new Map(blocks);
    return sectionOrder.map((key) => {
      const block = byKey.get(key);
      return block ? (
        <div
          key={key}
          className="side-block"
          // One glide unit: a moved section slides whole, its heading with its rows.
          data-glide={`block:${key}`}
          data-glide-scope={`block:${key}`}
          {...(searching ? {} : pinDrag.item("sections", key))}
        >
          {block}
        </div>
      ) : null;
    });
  };
  const projectList = searching ? otherShown : activeProjects.map((s) => s.project);

  return (
    <nav
      className="side slist"
      aria-label="Sessions"
      ref={navRef}
      data-view={view}
      data-list={listKey}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || marked.size === 0 || e.defaultPrevented) return;
        e.stopPropagation();
        clearMarks();
      }}
    >
      <SideTop
        onNew={onNew}
        newLabel={newLabel}
        newCurrent={newCurrent}
        searchLabel="Search sessions"
        query={query}
        onQuery={onQuery}
      />
      <div className="side-scroll" ref={scrollRef}>
        {header}
        {home ? (
          loading && home.length === 0 ? (
            <RowsSkeleton className="side-skeleton" rows={4} label="Loading sessions…" />
          ) : home.length === 0 ? (
            query ? (
              <p className="side-note">Nothing matches.</p>
            ) : (
              <button type="button" className="side-row" onClick={onAddProject}>
                <Icon name="folder" />
                Open a project
              </button>
            )
          ) : (
            inOrder(
              home.map(({ mode, label, rows }) => {
                const id = `side-home-${mode}`;
                return [
                  mode,
                  <>
                    <SectionLabel
                      label={label}
                      glide={`home:${mode}`}
                      open={sectionOpen(`home:${mode}`)}
                      controls={id}
                      onToggle={() => sections.toggle(`home:${mode}`)}
                      grip={grip(mode)}
                    />
                    <FoldGroup
                      open={sectionOpen(`home:${mode}`)}
                      id={id}
                      className="home-rows"
                      data-glide-scope={`home:${mode}`}
                      role="group"
                      aria-label={label}
                    >
                      {keepOrder(rows, (r) => r.session.key, steady?.rows ?? null).map(
                        ({ session, project, channel }) => (
                          <SessionRow
                            key={session.key}
                            session={session}
                            lead={mode === "code" ? project : undefined}
                            face={channel?.lead.critter}
                            onClick={() =>
                              channel && !session.windowLabel
                                ? onChannel?.(channel)
                                : onSession(session, project)
                            }
                            onIntent={
                              channel || !onSessionIntent
                                ? undefined
                                : (intent) => onSessionIntent(session, project, intent)
                            }
                          />
                        ),
                      )}
                    </FoldGroup>
                  </>,
                ] as const;
              }),
            )
          )
        ) : view !== "code" ? (
          inOrder([
            ["pinned", pinnedSection(modePinned)],
            ...customSections(modeSections),
            [
              "list",
              <>
                <SectionLabel
                  label={MODE_LIST[view][0]}
                  open={sectionOpen(view)}
                  controls="side-mode-rows"
                  onToggle={() => sections.toggle(view)}
                  grip={grip("list")}
                >
                  {firstLabel === "list" && viewKey}
                </SectionLabel>
                <FoldGroup open={sectionOpen(view)} id="side-mode-rows">
                  {!modeList || modeList.loading ? (
                    <RowsSkeleton className="side-skeleton" rows={4} />
                  ) : modeList.error ? (
                    <p className="side-note">{modeList.error}</p>
                  ) : modeRows.length === 0 ? (
                    <p className="side-note">
                      {modePinned.length + modeSectioned.length > 0
                        ? query
                          ? "No other matches."
                          : `Every ${MODE_LIST[view][2]} is pinned.`
                        : query
                          ? "Nothing matches."
                          : MODE_LIST[view][1]}
                    </p>
                  ) : (
                    <div
                      data-glide-scope="mode-rows"
                      className="mode-rows"
                      role="group"
                      aria-label={MODE_LIST[view][0]}
                    >
                      {inPlace(modeRows).map((r) => renderRow(r))}
                    </div>
                  )}
                </FoldGroup>
              </>,
            ],
          ])
        ) : (
          inOrder([
            ["now", !searching && nowSection(arranged.now)],
            ["pinned", pinnedSection(codePinned, pinnedShown)],
            ...customSections(codeSections),
            [
              "list",
              oneListOn ? (
                <>
                  <SectionLabel
                    label="Sessions"
                    open={sectionOpen("sessions")}
                    controls="side-sessions"
                    onToggle={() => sections.toggle("sessions")}
                    grip={grip("list")}
                  >
                    {firstLabel === "list" && viewKey}
                    {projectTools}
                  </SectionLabel>
                  <FoldGroup
                    open={sectionOpen("sessions")}
                    id="side-sessions"
                    data-glide-scope="sessions"
                    role="group"
                    aria-label="Sessions"
                  >
                    {loading ? (
                      <RowsSkeleton className="side-skeleton" rows={4} label="Loading sessions…" />
                    ) : oneRows.length === 0 ? (
                      <p className="side-note">
                        {query
                          ? "Nothing matches."
                          : codePinned.length + codeSections.length > 0
                            ? "Every session is pinned or in a section."
                            : "No sessions yet."}
                      </p>
                    ) : (
                      <>
                        {inPlace(oneRows)
                          .filter((r, i) => i < oneShown || r.session.here)
                          .map((r) => renderRow(r, r.project))}
                        {oneRows.length > oneShown && (
                          <button
                            type="button"
                            className="srow srow-more"
                            data-glide="more:sessions"
                            onClick={() => setOneShown((n) => n + ONE_LIST_STEP)}
                          >
                            <span className="t">Show more</span>
                          </button>
                        )}
                      </>
                    )}
                  </FoldGroup>
                </>
              ) : (
                <>
                  <SectionLabel
                    label="Projects"
                    open={sectionOpen("projects")}
                    controls="side-projects"
                    onToggle={() => sections.toggle("projects")}
                    grip={grip("list")}
                  >
                    {firstLabel === "list" && viewKey}
                    {projectTools}
                  </SectionLabel>
                  <FoldGroup open={sectionOpen("projects")} id="side-projects">
                    {loading ? (
                      <RowsSkeleton className="side-skeleton" rows={4} label="Loading projects…" />
                    ) : projectList.length === 0 ? (
                      <p className="side-note">
                        {query
                          ? pinnedShown.length + pinnedRows.length + sectionedRows.length > 0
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
                      activeProjects.map((s) => renderProject(s.project, undefined, s, activeOrder))
                    )}
                  </FoldGroup>
                </>
              ),
            ],
            [
              "quiet",
              quietShown && (
                <>
                  <SectionLabel
                    label="Quiet"
                    count={quietProjects.length}
                    open={quietOpen}
                    controls="side-quiet"
                    onToggle={() => sections.toggle(QUIET_OPEN)}
                    grip={grip("quiet")}
                  >
                    {firstLabel === "quiet" && viewKey}
                  </SectionLabel>
                  <FoldGroup open={quietOpen} id="side-quiet" role="group" aria-label="Quiet">
                    {quietProjects.map((s) =>
                      renderProject(s.project, undefined, sliceOf.get(s.project.path), quietOrder),
                    )}
                  </FoldGroup>
                </>
              ),
            ],
          ])
        )}
      </div>
      {markedRows.length > 0 && (
        <div className="side-marked">
          <span role="status">{`${markedRows.length} selected`}</span>
          <button type="button" className="key key-sm" onClick={clearMarks}>
            Clear
          </button>
        </div>
      )}
      {footer && (
        <div className="side-foot" ref={footRef}>
          {footer}
        </div>
      )}
      {ctx.menu}
      {naming && (
        <PlayNameModal
          title={naming.kind === "new" ? "New section" : "Rename section"}
          label="Name"
          initial={naming.kind === "rename" ? naming.section.name : ""}
          max={SECTION_NAME_MAX}
          action={naming.kind === "new" ? "Create" : "Rename"}
          onSave={async (name) => {
            if (naming.kind === "new") createSection(name, naming.keys);
            else renameSection(naming.section.id, name);
          }}
          onClose={() => setNaming(null)}
        />
      )}
    </nav>
  );
});
