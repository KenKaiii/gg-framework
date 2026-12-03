import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AppWindowIcon,
  ArchiveIcon,
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CaretDownIcon,
  CaretRightIcon,
  CopyIcon,
  EyeIcon,
  EyeSlashIcon,
  FileTextIcon,
  FolderOpenIcon,
  ListBulletsIcon,
  PencilSimpleIcon,
  PlusIcon,
  PushPinIcon,
  PushPinSlashIcon,
  TrashIcon,
} from "@phosphor-icons/react";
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
import { CritterMark } from "./CritterMark";
import { projectCritter } from "./critter-silhouette";
import { StatusGlyph, STATUS_WORD } from "./StatusGlyph";
import { useUnreadSessions } from "./session-unread";
import { StudioIcon } from "./studio-icons";
import type { ModeRow, SidebarProject, SidebarSession, SidebarView } from "./useWindowSessions";
import { RowsSkeleton } from "./Skeleton";
import { workspaceProductName } from "./agent";
import { usePinDrag, type PinHandleProps, type PinItemProps } from "./usePinDrag";
import { useSidebarGlide } from "./sidebar-glide";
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
  /** Home is showing. */
  readonly homeCurrent: boolean;
  readonly onNewSession: () => void;
  readonly onSession: (session: SidebarSession, project: SidebarProject) => void;
  /** Start a new session in this project (its +, its menu, a project with none yet). */
  readonly onProject: (project: SidebarProject) => void;
  /** Every saved session of this project, searchable (the project's session list). */
  readonly onAllSessions?: (project: SidebarProject) => void;
  readonly onAddProject: () => void;
  /** Right-click actions; each item shows only when its handler is given. */
  readonly onSessionNewWindow?: (session: SidebarSession, project: SidebarProject) => void;
  readonly onRenameSession?: (session: SidebarSession) => void;
  readonly onDeleteSession?: (session: SidebarSession) => void;
  readonly onRevealProject?: (project: SidebarProject) => void;
  readonly onHideProject?: (project: SidebarProject) => void;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  /** The search field shows once asked for (here, or from the rail). */
  readonly searchOpen: boolean;
  readonly onSearchOpen: (open: boolean) => void;
  readonly footer?: ReactNode;
}

function SessionRow({
  session,
  hint,
  pin,
  onClick,
  onContextMenu,
}: {
  readonly session: SidebarSession;
  /** Where it belongs, for a row listed away from its project (Pinned). */
  readonly hint?: string;
  /** Listed in Pinned: it can be dragged (or Alt+Up/Down) into a new place. */
  readonly pin?: { readonly item: PinItemProps; readonly handle: PinHandleProps };
  readonly onClick: () => void;
  readonly onContextMenu?: (event: React.MouseEvent) => void;
}): React.ReactElement {
  const meta = session.status === "ask" ? "Needs you" : session.status === "bad" ? "Failed" : null;
  const where = session.opening
    ? "Opening"
    : session.here
      ? "Open here"
      : session.windowLabel
        ? "Open in another window"
        : null;
  const unreadSet = useUnreadSessions();
  const unread =
    (session.status === "ok" || session.status === "bad") &&
    session.path !== null &&
    unreadSet.has(sessionKey(session.path));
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
      title={where ? `${session.title} · ${where}` : session.title}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <StatusGlyph status={session.status} />
      <span className="t trunc">{session.title}</span>
      {meta ? (
        <span className="when" data-tone={session.status}>
          {meta}
        </span>
      ) : (
        hint && <span className="when trunc">{hint}</span>
      )}
      <span className="sr-only">
        {meta ? "" : `${STATUS_WORD[session.status]}. `}
        {unread ? "Unread. " : ""}
        {session.pinned ? "Pinned. " : ""}
        {hint ? `In ${hint}. ` : ""}
        {session.archived ? "Archived. " : ""}
        {where ?? ""}
      </span>
    </button>
  );
}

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
  open,
  controls,
  onToggle,
  children,
}: {
  readonly label: string;
  readonly open: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
  readonly children?: ReactNode;
}): React.ReactElement {
  return (
    <div className="side-label" data-glide={`label:${label}`}>
      <button
        type="button"
        className="side-fold"
        aria-expanded={open}
        aria-controls={controls}
        title={open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        onClick={onToggle}
      >
        <span>{label}</span>
        <span className="side-fold-chev" aria-hidden="true">
          <StudioIcon name="chev" size={12} />
        </span>
      </button>
      {children && <span className="tools">{children}</span>}
    </div>
  );
}

const ICON = { size: 16 } as const;
const isMac = (): boolean => document.documentElement.classList.contains("platform-macos");

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {
    // No clipboard access in this webview: nothing to undo.
  });
}

/** The sidebar's top key, named for the mode it starts. */
const NEW_KEY: Readonly<Record<SidebarView, string>> = {
  code: "New session",
  chat: "New chat",
  goal: "New goal",
  motion: "New video",
};

/** The session list beside the rail: New session, then every project and its sessions. */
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
      icon: <ArrowUpIcon {...ICON} />,
      keyHint: "U",
      onSelect: () => move(key, list[i - 1]!, false),
    });
  }
  if (i < list.length - 1) {
    out.push({
      label: "Move down",
      icon: <ArrowDownIcon {...ICON} />,
      keyHint: "J",
      onSelect: () => move(key, list[i + 1]!, true),
    });
  }
  return out;
}

export function SessionSidebar({
  view = "code",
  modeList,
  projects,
  loading,
  homeCurrent,
  onNewSession,
  onSession,
  onProject,
  onAllSessions,
  onAddProject,
  onSessionNewWindow,
  onRenameSession,
  onDeleteSession,
  onRevealProject,
  onHideProject,
  query,
  onQuery,
  searchOpen,
  onSearchOpen,
  footer,
}: SessionSidebarProps): React.ReactElement {
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Rows glide to their new places instead of jumping; a search just filters.
  useSidebarGlide(scrollRef, query.trim() === "");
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
            icon: marks.showArchived ? <EyeSlashIcon {...ICON} /> : <EyeIcon {...ICON} />,
            keyHint: "V",
            onSelect: () => setShowArchived(!marks.showArchived),
          },
        ]
      : [];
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
            icon: <PencilSimpleIcon {...ICON} />,
            keyHint: "R",
            onSelect: () => onRenameSession(session),
          });
        }
      }
      if (pinKey) {
        entries.push(
          {
            label: session.pinned ? "Unpin" : "Pin",
            icon: session.pinned ? <PushPinSlashIcon {...ICON} /> : <PushPinIcon {...ICON} />,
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
          icon: <ArrowRightIcon {...ICON} />,
          keyHint: "O",
          onSelect: () => onSession(session, project),
        });
      }
      if (onSessionNewWindow && !session.windowLabel && session.path && !session.goal) {
        entries.push({
          label: "Open in new window",
          icon: <AppWindowIcon {...ICON} />,
          keyHint: "W",
          onSelect: () => onSessionNewWindow(session, project),
        });
      }
      if (entries.length > 0 && entries[entries.length - 1] !== "sep") entries.push("sep");
      entries.push({
        label: "Copy title",
        icon: <CopyIcon {...ICON} />,
        keyHint: "C",
        onSelect: () => copyText(session.title),
      });
      if (file) {
        entries.push({
          label: "Copy file path",
          icon: <FileTextIcon {...ICON} />,
          keyHint: "F",
          onSelect: () => copyText(file),
        });
      }
      if (session.goal && onDeleteSession) {
        const blocked = deleteBlocked(session);
        entries.push("sep", {
          label: "Delete\u2026",
          icon: <TrashIcon {...ICON} />,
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
          icon: <ArchiveIcon {...ICON} />,
          keyHint: "A",
          onSelect: () => setArchived(file, !session.archived),
        });
        if (onDeleteSession) {
          entries.push({
            label: "Delete\u2026",
            icon: <TrashIcon {...ICON} />,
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
          icon: <PlusIcon {...ICON} />,
          keyHint: "N",
          onSelect: () => onProject(p),
        },
      ];
      if (onAllSessions) {
        entries.push({
          label: "All sessions",
          icon: <ListBulletsIcon {...ICON} />,
          keyHint: "L",
          onSelect: () => onAllSessions(p),
        });
      }
      if (p.sessions.length > 0 && !query.trim()) {
        entries.push({
          label: open ? "Fold sessions" : "Show sessions",
          icon: open ? <CaretRightIcon {...ICON} /> : <CaretDownIcon {...ICON} />,
          keyHint: "F",
          onSelect: () => toggle(p.path),
        });
      }
      const pinned = marks.pinnedProjects.includes(p.path);
      entries.push({
        label: pinned ? "Unpin" : "Pin",
        icon: pinned ? <PushPinSlashIcon {...ICON} /> : <PushPinIcon {...ICON} />,
        keyHint: "P",
        onSelect: () => setProjectPinned(p.path, !pinned),
      });
      entries.push(...moveEntries(pinList, p.path, moveProjectPinned), "sep");
      if (onRevealProject) {
        entries.push({
          label: isMac() ? "Reveal in Finder" : "Open folder",
          icon: <FolderOpenIcon {...ICON} />,
          keyHint: "R",
          onSelect: () => onRevealProject(p),
        });
      }
      entries.push({
        label: "Copy path",
        icon: <CopyIcon {...ICON} />,
        keyHint: "C",
        onSelect: () => copyText(p.path),
      });
      entries.push(
        ...(archivedToggle().length > 0 ? (["sep", ...archivedToggle()] as MenuEntry[]) : []),
      );
      if (onHideProject) {
        entries.push("sep", {
          label: "Remove from list",
          icon: <EyeSlashIcon {...ICON} />,
          keyHint: "X",
          title: "Its folder and files stay on your computer",
          onSelect: () => onHideProject(p),
        });
      }
      ctx.open(event, p.name, entries);
    };
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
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
  // A search shows every match, folded or not.
  const sectionOpen = (id: string): boolean => searching || !sections.folded.has(id);
  /** `pinList`: the pinned projects in order, when it's listed in Pinned. */
  const renderProject = (p: SidebarProject, pinList?: readonly string[]): React.ReactElement => {
    const open = searching || !folded.has(p.path);
    const listId = `proj-${p.path.replace(/[^\w-]/g, "_")}`;
    // A search lists its matches; "Show more" and "Show fewer" page the usual list.
    const canMore = !searching && p.more === true;
    const canFewer = !searching && depthOf(depths, p.path) > SIDEBAR_SESSIONS;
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
            aria-expanded={p.sessions.length > 0 ? open : undefined}
            aria-controls={p.sessions.length > 0 ? listId : undefined}
            onClick={() => (p.sessions.length > 0 ? toggle(p.path) : onProject(p))}
            onContextMenu={menu}
          >
            <CritterMark critter={projectCritter(p.path)} size={18} walking={p.busy} />
            <span className="trunc">{p.name}</span>
            {p.sessions.length > 0 && (
              <span className="proj-chev" aria-hidden="true">
                <StudioIcon name="chev" size={14} />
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
              <StudioIcon name="dots" size={14} />
            </button>
            <button
              type="button"
              className="ghost"
              aria-label={`New session in ${p.name}`}
              title="New session here"
              onClick={() => onProject(p)}
            >
              <StudioIcon name="plus" size={14} />
            </button>
          </span>
        </div>
        {open && (
          <div id={listId}>
            {p.sessions.map((s) => (
              <SessionRow
                key={s.key}
                session={s}
                onClick={() => onSession(s, p)}
                onContextMenu={sessionMenu(s, p)}
              />
            ))}
            {canMore && (
              <button
                type="button"
                className="srow srow-more"
                data-glide={`more:${p.path}`}
                onClick={() => showMoreSessions(p.path)}
              >
                <span className="g" aria-hidden="true" />
                <span className="t">Show more</span>
              </button>
            )}
            {canFewer && (
              <button
                type="button"
                className="srow srow-more"
                data-glide={`fewer:${p.path}`}
                onClick={() => showFewerSessions(p.path)}
              >
                <span className="g" aria-hidden="true" />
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
        onContextMenu={sessionMenu(session, project, pinList)}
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
              {groups.map((g) => renderProject(g, groupKeys))}
            </div>
          )}
        </>
      )
    );
  };

  return (
    <nav className="side slist" aria-label="Sessions">
      <div className="shead">
        <b>{workspaceProductName(view === "goal" ? "code" : view, view === "goal")}</b>
        {/* Tells a dev build apart from the installed app running beside it. */}
        {import.meta.env.DEV && (
          <span className="dev-pill" title="Development build">
            Dev
          </span>
        )}
        <span className="grow" />
        <button
          type="button"
          className="ghost"
          aria-label="Search sessions"
          title="Search sessions"
          aria-expanded={searchOpen}
          onClick={() => onSearchOpen(!searchOpen)}
        >
          <StudioIcon name="search" />
        </button>
      </div>
      {searchOpen && (
        <label className="side-search">
          <StudioIcon name="search" size={14} />
          <span className="sr-only">Search sessions</span>
          <input
            ref={searchRef}
            type="search"
            placeholder="Search sessions"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              if (query) onQuery("");
              else onSearchOpen(false);
            }}
          />
        </label>
      )}
      <div className="side-scroll" ref={scrollRef}>
        <button
          type="button"
          className="side-row"
          aria-current={homeCurrent ? "true" : undefined}
          onClick={onNewSession}
        >
          <StudioIcon name="plus" />
          <span>{NEW_KEY[view]}</span>
        </button>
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
                <div className="side-skeleton">
                  <RowsSkeleton rows={4} trail={false} />
                </div>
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
            {pinnedSection(pinnedRows, pinnedShown)}
            <SectionLabel
              label="Projects"
              open={sectionOpen("projects")}
              controls="side-projects"
              onToggle={() => sections.toggle("projects")}
            >
              <button
                type="button"
                className="ghost"
                aria-label="Open a project"
                title="Open a project"
                onClick={onAddProject}
              >
                <StudioIcon name="plus" size={14} />
              </button>
            </SectionLabel>
            {sectionOpen("projects") && (
              <div id="side-projects">
                {loading && projects.length === 0 ? (
                  <div className="side-skeleton">
                    <RowsSkeleton rows={4} trail={false} label="Loading projects…" />
                  </div>
                ) : otherShown.length === 0 ? (
                  <p className="side-note">
                    {query
                      ? pinnedShown.length + pinnedRows.length > 0
                        ? "No other matches."
                        : "Nothing matches."
                      : pinnedShown.length > 0
                        ? "Every project is pinned."
                        : "No projects yet."}
                  </p>
                ) : (
                  otherShown.map((p) => renderProject(p))
                )}
              </div>
            )}
          </>
        )}
      </div>
      {footer && <div className="side-foot">{footer}</div>}
      {ctx.menu}
    </nav>
  );
}
