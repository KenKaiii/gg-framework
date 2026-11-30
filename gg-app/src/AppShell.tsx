import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ShellHeadContext } from "./shell-head";
import { IconRail, type IconRailProps } from "./IconRail";
import { SessionSidebar, type SessionSidebarProps } from "./SessionSidebar";
import { StudioIcon } from "./studio-icons";
import type { ShellLayout } from "./useShell";
import { useDust } from "./useDust";

export interface AppShellProps {
  readonly layout: ShellLayout;
  /** A narrow window's sidebar, open over the panel. */
  readonly peek: boolean;
  readonly onToggleSidebar: () => void;
  readonly onClosePeek: () => void;
  readonly rail: IconRailProps;
  readonly sidebar: SessionSidebarProps;
  /** Replaces the session list beside the rail (Settings brings its own). */
  readonly side?: ReactNode;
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
      <StudioIcon name="side" />
    </button>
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
  peek,
  onToggleSidebar,
  onClosePeek,
  rail,
  sidebar,
  side,
  title,
  trail,
  bareHead = false,
  overlayHead = false,
  headSlot = false,
  mainLabel,
  className,
  children,
}: AppShellProps): React.ReactElement {
  useDust();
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

  const left = (
    <div className="lcol">
      <div className="lstrip" data-tauri-drag-region>
        {/* A screen's own list (Settings) stays put: nothing to fold away. */}
        {!side && <SideToggle shown onClick={onToggleSidebar} />}
        <span className="grow" data-tauri-drag-region />
      </div>
      <div className="lbody">
        {/* The rail stays in every screen, so there's always a way back. */}
        <IconRail {...rail} />
        {side ?? <SessionSidebar {...sidebar} />}
      </div>
    </div>
  );

  const head = (
    <div className="studio-head" data-tauri-drag-region>
      <div className="head-title" data-tauri-drag-region ref={headSlot ? setTitleSlot : undefined}>
        {title}
      </div>
      {(trail || headSlot) && (
        <div className="head-trail" ref={headSlot ? setTrailSlot : undefined}>
          {trail}
        </div>
      )}
    </div>
  );

  const open = layout === "open";
  // One tree for every layout: only what's around the panel changes, so a
  // resize across a breakpoint never rebuilds the chat (its scroll, drafts
  // and animations stay put).
  return (
    <div
      className={`studio studio-win${className ? ` ${className}` : ""}`}
      data-layout={layout}
      data-overlay-head={overlayHead || undefined}
    >
      {open ? left : null}
      {!open ? (
        <div className="wtop" data-tauri-drag-region>
          {!side && <SideToggle shown={false} onClick={onToggleSidebar} />}
          <button
            type="button"
            className="ghost"
            aria-label="New session"
            title="New session"
            onClick={rail.onNewSession}
          >
            <StudioIcon name="plus" />
          </button>
          <div className="wtitle" data-tauri-drag-region ref={headSlot ? setTitleSlot : undefined}>
            {title}
          </div>
          {(trail || headSlot) && (
            <div className="wtrail" ref={headSlot ? setTrailSlot : undefined}>
              {trail}
            </div>
          )}
        </div>
      ) : null}
      <div className="wbody">
        {layout === "rail" ? (
          <IconRail {...rail} projects={side ? undefined : sidebar.projects} />
        ) : null}
        <section className="studio-main" aria-label={mainLabel}>
          {open && !bareHead ? head : null}
          <ShellHeadContext.Provider value={slots}>{children}</ShellHeadContext.Provider>
        </section>
      </div>
      {peek && !open ? (
        <>
          <button
            type="button"
            className="peek-scrim"
            aria-label="Close sidebar"
            tabIndex={-1}
            onClick={onClosePeek}
          />
          <div className="peek">{left}</div>
        </>
      ) : null}
    </div>
  );
}
