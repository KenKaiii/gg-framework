import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ShellHeadContext } from "./shell-head";
import { IconRail, NEW_LABEL, type IconRailProps, type RailPlace } from "./IconRail";
import { SessionSidebar, type SessionSidebarProps } from "./SessionSidebar";
import type { SidebarView } from "./useWindowSessions";
import { SolarIcon } from "./SolarIcon";
import { AppBrand } from "./AppBrand";
import { workspaceProductName } from "./agent";
import { usePeekOpen, type ShellLayout } from "./useShell";
import { SidebarDivider } from "./SidebarDivider";
import { ProjectStrip } from "./ProjectStrip";
import { useSidebarWidth } from "./sidebar-width";
import { useDust } from "./useDust";

export interface AppShellProps {
  readonly layout: ShellLayout;
  /** A narrow window's sidebar, open over the panel; the shell's own store (useShell) when left out. */
  readonly peek?: boolean;
  readonly onToggleSidebar: () => void;
  readonly onClosePeek: () => void;
  readonly rail: IconRailProps;
  readonly sidebar: SessionSidebarProps;
  /** Replaces the session list beside the rail (Settings brings its own). */
  readonly side?: ReactNode;
  /** Replaces only the session list (Play's team): brand, sidebar key and layout stay as usual. */
  readonly list?: ReactNode;
  /** The panel's title: status glyph, name, project. */
  readonly title: ReactNode;
  /** The panel's actions, right of the title. */
  readonly trail?: ReactNode;
  /** No title row inside the panel: the screen draws its own heading. */
  readonly bareHead?: boolean;
  /** The title row floats, frosted, over a scrolling conversation. */
  readonly overlayHead?: boolean;
  /** The screen fills the title row itself (ScreenHead), like the pickers. */
  readonly headSlot?: boolean;
  readonly mainLabel: string;
  readonly className?: string;
  readonly children: ReactNode;
  /** A panel beside the main one (the app preview). Stays mounted while closed, so it animates. */
  readonly aside?: ReactNode;
  readonly asideOpen?: boolean;
  /** Narrow window: the aside lies over the main panel instead of beside it. */
  readonly asideOverlay?: boolean;
  /** The width the user chose for the aside; null for its default share of the room. */
  readonly asideWidth?: number | null;
  /** The aside's divider set a new width. */
  readonly onAsideWidth?: (width: number) => void;
}

/** The aside never gets narrower than this, nor the chat beside it. */
export const ASIDE_MIN = 440;
export const MAIN_MIN = 460;
/** With no width chosen, the aside takes this share of the room. */
const ASIDE_SHARE = 0.55;

/** Pure: the aside's width and limits in `room` px, from the user's choice (or its default share). */
export function asideWidthFor(
  room: number,
  chosen: number | null,
): { width: number; min: number; max: number } {
  const max = Math.max(ASIDE_MIN, room - MAIN_MIN);
  const min = Math.min(ASIDE_MIN, max);
  const want = chosen ?? Math.round(room * ASIDE_SHARE);
  return { width: Math.round(Math.min(max, Math.max(min, want))), min, max };
}

function SideToggle({
  shown,
  onClick,
}: {
  readonly shown: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  const label = `${shown ? "Hide" : "Show"} sidebar (⌘B)`;
  return (
    <button type="button" className="ghost" aria-label={label} title={label} onClick={onClick}>
      <SolarIcon name="side" />
    </button>
  );
}

const BRAND_NAMES = {
  home: "GG Home",
  code: workspaceProductName("code"),
  chat: workspaceProductName("chat"),
  motion: workspaceProductName("motion"),
  goal: workspaceProductName("code", true),
  play: "GG Play",
};
const RESERVED_NAMES = Object.values(BRAND_NAMES);

// The lit rail key names the logo: the sidebar lags a switch (Home's list read GG Coder on the way to Play).
export function brandView(
  current: RailPlace,
  view: SidebarView = "code",
  list = false,
): keyof typeof BRAND_NAMES {
  switch (current) {
    case "home":
    case "play":
    case "code":
    case "chat":
    case "goal":
    case "motion":
      return current;
    case "new":
      return "code";
    default:
      return list ? "play" : view;
  }
}

function Brand({
  view = "code",
}: {
  readonly view?: keyof typeof BRAND_NAMES;
}): React.ReactElement {
  // One box, so the spacing around it never sits between the name and the Dev pill.
  return (
    <span className="brand" data-home={view === "home" || undefined} data-tauri-drag-region>
      <AppBrand name={BRAND_NAMES[view]} reserve={RESERVED_NAMES} />
      {/* Tells a dev build apart from the installed app running beside it. */}
      {import.meta.env.DEV && (
        <span className="dev-pill" title="Development build">
          Dev
        </span>
      )}
    </span>
  );
}

/**
 * The Studio window: an icon rail and the session sidebar on the glass, and
 * one rounded panel for the screen. With the sidebar hidden the title row runs
 * across the window and the panel takes the chat grey; narrow windows drop
 * the rail too.
 */
export function AppShell({
  layout,
  peek: peekProp,
  onToggleSidebar,
  onClosePeek,
  rail,
  sidebar,
  side,
  list,
  title,
  trail,
  bareHead = false,
  overlayHead = false,
  headSlot = false,
  mainLabel,
  className,
  children,
  aside,
  asideOpen = false,
  asideOverlay = false,
  asideWidth = null,
  onAsideWidth,
}: AppShellProps): React.ReactElement {
  useDust();
  const sideWidth = useSidebarWidth();
  const peekStore = usePeekOpen();
  const peek = (peekProp ?? peekStore) && layout !== "open";
  const bodyRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const hasAside = aside !== undefined;

  // Sized here rather than in a render: a window resize only sets the numbers.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const slot = asideRef.current;
    if (!hasAside || !body || !slot) return;
    const measure = (): void => {
      const rail = body.querySelector<HTMLElement>(":scope > .rail");
      const room = body.clientWidth - (rail?.offsetWidth ?? 0);
      const { width, min, max } = asideWidthFor(room, asideWidth);
      slot.style.setProperty("--aside-w", `${width}px`);
      // The title row reads it too: over a side panel it keeps its title to the chat's width.
      body.parentElement?.style.setProperty("--aside-w", `${width}px`);
      Object.assign(slot.dataset, { width: String(width), min: String(min), max: String(max) });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    return () => ro.disconnect();
  }, [hasAside, asideWidth, layout]);

  useEffect(() => {
    const slot = asideRef.current;
    if (!hasAside || !slot || !onAsideWidth) return;
    const onWidth = (e: Event): void => onAsideWidth((e as CustomEvent<number>).detail);
    slot.addEventListener("gg-aside-width", onWidth);
    return () => slot.removeEventListener("gg-aside-width", onWidth);
  }, [hasAside, onAsideWidth]);
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [trailSlot, setTrailSlot] = useState<HTMLElement | null>(null);
  const slots = useMemo(
    () => (headSlot ? { title: titleSlot, trail: trailSlot } : null),
    [headSlot, titleSlot, trailSlot],
  );

  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClosePeek();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek, onClosePeek]);

  // Beside a list the rail drops its + on every screen, so its keys never shift:
  // the session and Play lists open with New, Settings has ⌘N.
  const sessionList = (
    <SessionSidebar
      {...sidebar}
      onNew={rail.onNewSession}
      newLabel={rail.newLabel ?? NEW_LABEL.code}
      newCurrent={rail.current === "new"}
    />
  );
  const brand = <Brand view={brandView(rail.current, sidebar.view, Boolean(list))} />;
  const left = (
    <div className="lcol">
      <div className="lstrip" data-tauri-drag-region>
        {/* A screen's own list (Settings) stays put: nothing to fold away. */}
        {!side && (
          <>
            <SideToggle shown onClick={onToggleSidebar} />
            {brand}
          </>
        )}
        <span className="grow" data-tauri-drag-region />
      </div>
      <div className="lbody">
        {/* The rail stays in every screen, so there's always a way back. */}
        <IconRail {...rail} showNew={false} />
        {side ?? list ?? sessionList}
      </div>
      <SidebarDivider />
    </div>
  );

  const head = (
    <div className="studio-head" data-tauri-drag-region>
      <div className="head-title" data-tauri-drag-region ref={headSlot ? setTitleSlot : undefined}>
        {title}
      </div>
      {(trail || headSlot) && (
        <div
          className="head-trail"
          data-tauri-drag-region
          ref={headSlot ? setTrailSlot : undefined}
        >
          {trail}
        </div>
      )}
    </div>
  );

  const open = layout === "open";
  const stripShown = layout === "rail" && !side && !list && (sidebar.view ?? "code") === "code";
  const { projects: sideProjects, onSession, onProject } = sidebar;
  // The hidden Code list's projects stay a pointer away; memoized so the rail's own memo holds.
  const strip = useMemo(
    () =>
      stripShown ? (
        <ProjectStrip projects={sideProjects} onSession={onSession} onProject={onProject} />
      ) : undefined,
    [stripShown, sideProjects, onSession, onProject],
  );
  // One tree for every layout: only what's around the panel changes, so a
  // resize across a breakpoint never rebuilds the chat (its scroll, drafts
  // and animations stay put).
  return (
    <div
      className={`studio studio-win${className ? ` ${className}` : ""}`}
      data-layout={layout}
      data-peek={peek || undefined}
      data-overlay-head={overlayHead || undefined}
      data-aside={(asideOpen && !asideOverlay) || undefined}
      style={{ "--side-w": `${sideWidth}px` } as React.CSSProperties}
    >
      {open ? left : null}
      {!open ? (
        <div className="wtop" data-tauri-drag-region>
          {!side && (
            <>
              <SideToggle shown={peek} onClick={onToggleSidebar} />
              {brand}
            </>
          )}
          {/* The rail has its own + beside the panel; only a solo window needs one up here. */}
          {layout === "solo" && (
            <button
              type="button"
              className="ghost"
              aria-label={rail.newLabel ?? NEW_LABEL.code}
              title={rail.newLabel ?? NEW_LABEL.code}
              onClick={rail.onNewSession}
            >
              <SolarIcon name="add" />
            </button>
          )}
          <div className="wtitle" data-tauri-drag-region ref={headSlot ? setTitleSlot : undefined}>
            {title}
          </div>
          {(trail || headSlot) && (
            // It can span the panel beside the chat: its empty space still moves the window.
            <div
              className="wtrail"
              data-tauri-drag-region
              ref={headSlot ? setTrailSlot : undefined}
            >
              {trail}
            </div>
          )}
        </div>
      ) : null}
      <div className="wbody" ref={bodyRef}>
        {layout === "rail" ? <IconRail {...rail} strip={strip} /> : null}
        <section className="studio-main" aria-label={mainLabel}>
          {open && !bareHead ? head : null}
          <ShellHeadContext.Provider value={slots}>{children}</ShellHeadContext.Provider>
        </section>
        {hasAside ? (
          <div
            ref={asideRef}
            id="app-preview"
            className="studio-aside"
            data-open={asideOpen || undefined}
            data-overlay={asideOverlay || undefined}
            inert={!asideOpen}
          >
            <div className="studio-aside-panel">{aside}</div>
          </div>
        ) : null}
      </div>
      {!open ? (
        <>
          <button
            type="button"
            className="peek-scrim"
            aria-label="Close sidebar"
            tabIndex={-1}
            hidden={!peek}
            onClick={onClosePeek}
          />
          {/* Always mounted while there's no sidebar beside the panel: opening only
              flips an attribute, so the slide starts on the next frame. It comes
              out from behind the rail, under the title row, so neither moves. */}
          <div className="peek-clip" data-rail={layout === "rail" || undefined}>
            <div
              className="peek"
              data-open={peek || undefined}
              inert={!peek}
              aria-hidden={!peek || undefined}
            >
              {layout === "rail" ? null : <IconRail {...rail} showNew={false} />}
              {side ?? list ?? sessionList}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
