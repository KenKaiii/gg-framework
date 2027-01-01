import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dotLookFor } from "./CritterMark";
import { DotCritter } from "./DotCritter";
import { useSessionMarks } from "./session-marks";
import { tileStatus } from "./session-status";
import { shortWhen } from "./SessionSidebar";
import { Icon } from "./Icon";
import { StatusGlyph, STATUS_LONG, STATUS_WORD } from "./StatusGlyph";
import type { SidebarProject, SidebarSession } from "./useWindowSessions";

/** The most projects the strip shows. */
export const STRIP_MAX = 8;
/** The pointer rests this long on a tile before its flyout opens. */
export const OPEN_DELAY_MS = 250;
/** Leaving a tile or its flyout, this long to reach the other before it closes. */
export const CLOSE_GRACE_MS = 150;
/** A flyout closed this recently: the next tile pointed at opens at once. */
const WARM_MS = 400;
/** The recent sessions a flyout lists. */
const FLYOUT_ROWS = 6;
const EDGE = 8;

/** Pure: the projects the strip shows: pinned ones first, in their order, then the rest as listed. */
export function stripProjects(
  projects: readonly SidebarProject[],
  pinned: readonly string[],
): SidebarProject[] {
  const at = (p: SidebarProject): number => pinned.indexOf(p.path);
  return [
    ...projects.filter((p) => at(p) >= 0).sort((a, b) => at(a) - at(b)),
    ...projects.filter((p) => at(p) < 0),
  ].slice(0, STRIP_MAX);
}

const items = (el: HTMLElement | null): HTMLElement[] =>
  [...(el?.querySelectorAll<HTMLButtonElement>("button") ?? [])].filter((b) => !b.disabled);
/** Read only from event handlers and timers. */
const clock = (): number => Date.now();

/**
 * The hidden sidebar's projects, in the rail: one critter per project (it
 * walks while one of its sessions works, and wears its most urgent mark).
 * Pointing at one, or focusing it, opens a flyout of its recent sessions and
 * "New session here".
 */
export function ProjectStrip({
  projects,
  onSession,
  onProject,
}: {
  readonly projects: readonly SidebarProject[];
  readonly onSession: (session: SidebarSession, project: SidebarProject) => void;
  readonly onProject: (project: SidebarProject) => void;
}): React.ReactElement | null {
  const marks = useSessionMarks();
  const shown = stripProjects(projects, marks.pinnedProjects);
  const [open, setOpen] = useState<{ path: string; top: number; left: number } | null>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const closedAt = useRef(0);
  const focusFirst = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const flyId = useId();
  const project = open ? shown.find((p) => p.path === open.path) : undefined;

  const stopTimers = (): void => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  };
  const tileOf = (path: string): HTMLElement | null =>
    stripRef.current?.querySelector<HTMLElement>(`[data-strip="${CSS.escape(path)}"]`) ?? null;
  const show = (p: SidebarProject, tile: HTMLElement, focus = false): void => {
    stopTimers();
    const r = tile.getBoundingClientRect();
    focusFirst.current = focus;
    setOpen({ path: p.path, top: r.top - 6, left: r.right + EDGE });
  };
  const hide = (refocus = false): void => {
    stopTimers();
    if (!open) return;
    closedAt.current = clock();
    if (refocus) tileOf(open.path)?.focus();
    setOpen(null);
  };
  const leave = (): void => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => hide(), CLOSE_GRACE_MS);
  };

  // Kept inside the window, and its first row focused when opened from the keyboard.
  useLayoutEffect(() => {
    const fly = flyRef.current;
    if (!open || !fly) return;
    const { height } = fly.getBoundingClientRect();
    const top = Math.max(EDGE, Math.min(open.top, window.innerHeight - height - EDGE));
    if (top !== open.top) fly.style.top = `${top}px`;
    if (focusFirst.current) {
      focusFirst.current = false;
      items(fly)[0]?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent): void => {
      const t = e.target as Node;
      if (!flyRef.current?.contains(t) && !stripRef.current?.contains(t)) hide();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", outside as unknown as EventListener);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", outside as unknown as EventListener);
    };
  });
  useEffect(() => stopTimers, []);

  if (shown.length === 0) return null;

  const onTileKey = (p: SidebarProject) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const tiles = items(stripRef.current);
    const i = tiles.indexOf(e.currentTarget);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      show(p, e.currentTarget, true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      tiles[(i + (e.key === "ArrowDown" ? 1 : -1) + tiles.length) % tiles.length]?.focus();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      hide();
    }
  };
  const onFlyKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const rows = items(flyRef.current);
    const i = rows.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      rows[(i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
    } else if (e.key === "Escape" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    }
  };

  return (
    <div
      ref={stripRef}
      className="proj-strip"
      role="group"
      aria-label="Projects"
      onScroll={(event) => {
        if (!project) return;
        const tile = tileOf(project.path);
        const bounds = event.currentTarget.getBoundingClientRect();
        const rect = tile?.getBoundingClientRect();
        if (!rect || rect.bottom <= bounds.top || rect.top >= bounds.bottom) hide();
        else setOpen({ path: project.path, top: rect.top - 6, left: rect.right + EDGE });
      }}
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null;
        if (to && (stripRef.current?.contains(to) || flyRef.current?.contains(to))) return;
        if (to) hide();
      }}
    >
      {shown.map((p) => {
        const urgent = tileStatus(p.sessions.map((s) => s.status));
        const expanded = open?.path === p.path;
        return (
          <button
            key={p.path}
            type="button"
            className="rbtn strip-tile"
            data-strip={p.path}
            data-busy={p.busy || undefined}
            aria-label={`${p.name}${urgent ? `. ${STATUS_LONG[urgent]}` : ""}`}
            aria-expanded={expanded}
            aria-controls={expanded ? flyId : undefined}
            onPointerEnter={(e) => {
              const tile = e.currentTarget;
              window.clearTimeout(closeTimer.current);
              if (expanded) return;
              window.clearTimeout(openTimer.current);
              // One is open or just closed: moving along the strip swaps at once.
              if (open || clock() - closedAt.current < WARM_MS) show(p, tile);
              else openTimer.current = window.setTimeout(() => show(p, tile), OPEN_DELAY_MS);
            }}
            onPointerLeave={leave}
            onFocus={(e) => {
              if (!expanded) show(p, e.currentTarget);
            }}
            onClick={(e) => show(p, e.currentTarget, e.detail === 0)}
            onKeyDown={onTileKey(p)}
          >
            <DotCritter
              critter={dotLookFor(p.path)}
              size={20}
              fill
              seed={p.path}
              mood={urgent === "ask" || urgent === "plan" ? "needs" : p.busy ? "working" : "idle"}
            />
            {urgent && <span className="proj-tile-mark" data-status={urgent} />}
          </button>
        );
      })}
      {open &&
        project &&
        createPortal(
          <div
            ref={flyRef}
            id={flyId}
            className="ctx-menu strip-fly"
            role="group"
            aria-label={project.name}
            style={{ top: open.top, left: open.left }}
            onPointerEnter={() => window.clearTimeout(closeTimer.current)}
            onPointerLeave={leave}
            onKeyDown={onFlyKey}
          >
            <div className="strip-fly-head">
              <span className="trunc">{project.name}</span>
            </div>
            {project.sessions.length === 0 ? (
              <p className="strip-fly-note">No sessions yet.</p>
            ) : (
              project.sessions.slice(0, FLYOUT_ROWS).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="strip-fly-row"
                  data-state={s.status}
                  aria-current={s.here ? "true" : undefined}
                  title={s.title}
                  onClick={() => {
                    hide();
                    onSession(s, project);
                  }}
                >
                  <StatusGlyph status={s.status} size={10} />
                  <span className="trunc">{s.title}</span>
                  <span className="strip-fly-when" aria-hidden="true">
                    {shortWhen(s.when)}
                  </span>
                  <span className="sr-only">{`. ${STATUS_WORD[s.status]}${s.when ? `, ${s.when}` : ""}`}</span>
                </button>
              ))
            )}
            <button
              type="button"
              className="strip-fly-row strip-fly-new"
              onClick={() => {
                hide();
                onProject(project);
              }}
            >
              <Icon name="add" size={12} />
              <span className="trunc">New session here</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
