import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ShellHeadContext } from "./shell-head";
import { IconRail, NewSessionButton, type IconRailProps, type RailPlace } from "./IconRail";
import { SessionSidebar, type SessionSidebarProps } from "./SessionSidebar";
import type { SidebarView } from "./useWindowSessions";
import { Icon } from "./Icon";
import { modKey, SidebarSearch } from "./SideTop";
import { AppBrand } from "./AppBrand";
import { AppearanceProvider } from "./AppearancePicker";
import { workspaceProductName } from "./agent";
import { usePeekOpen, type ShellLayout } from "./useShell";
import { SidebarDivider } from "./SidebarDivider";
import { ProjectStrip } from "./ProjectStrip";
import { useSidebarWidth } from "./sidebar-width";
import { RowsSkeleton } from "./Skeleton";
import { useDust } from "./useDust";
import { createShellMotion } from "./shell-motion";
import { LIST_FADE_MS } from "./sidebar-glide";
import { prefersReducedMotion } from "./transcript-motion";

export interface AppShellProps {
  readonly layout: ShellLayout;
  readonly panelSession?: string | null;
  /** A narrow window's sidebar, open over the panel; the shell's own store (useShell) when left out. */
  readonly peek?: boolean;
  readonly navigation?: { back?: () => void; forward?: () => void };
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
  readonly controlsPending?: boolean;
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
  readonly openTabs?: ReactNode;
  readonly asideExpanded?: boolean;
  readonly asideOpen?: boolean;
  /** Narrow window: the aside lies over the main panel instead of beside it. */
  readonly asideOverlay?: boolean;
  readonly onAsideOverlay?: (overlay: boolean) => void;
  /** The width the user chose for the aside; null for its default share of the room. */
  readonly asideWidth?: number | null;
  /** The aside's divider set a new width. */
  readonly onAsideWidth?: (width: number) => void;
}

export const ASIDE_MIN = 440;
export const MAIN_MIN = 420;
// Prefer the full reading column, but let the chat wrap before covering it.
const MAIN_PREFERRED = 800;
/** With no width chosen, the aside takes this share of the room. */
const ASIDE_SHARE = 0.55;

/** Pure: the aside's width and limits in `room` px, from the user's choice (or its default share). */
export function asideWidthFor(
  room: number,
  chosen: number | null,
): { width: number; min: number; max: number; overlay: boolean } {
  const min = ASIDE_MIN;
  const max = Math.max(min, room - MAIN_MIN);
  const want = chosen ?? Math.min(room - MAIN_PREFERRED, Math.round(room * ASIDE_SHARE));
  const width = Math.round(Math.min(max, Math.max(min, want)));
  return { width, min, max, overlay: room < MAIN_MIN + min };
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
    <span className="brand sr-only">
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

// Only a class component can end an interrupted move before React swaps the DOM.
class BeforeChange extends Component<{
  readonly of: string;
  readonly scope: string;
  readonly onBefore: () => void;
  readonly onLeave: () => void;
}> {
  getSnapshotBeforeUpdate(prev: { readonly of: string; readonly scope: string }): null {
    if (prev.scope !== this.props.scope) this.props.onLeave();
    else if (prev.of !== this.props.of) this.props.onBefore();
    return null;
  }
  componentDidUpdate(): void {
    // React asks for this beside getSnapshotBeforeUpdate; AppShell's layout effect does the work.
  }
  render(): null {
    return null;
  }
}

/**
 * The Studio window: an icon rail and the session sidebar on the glass, and
 * one full-height panel for the screen. With the sidebar hidden the title row runs
 * across the window and the panel takes the chat grey; narrow windows drop
 * the rail too.
 */
export function AppShell(props: AppShellProps): React.ReactElement {
  return (
    <AppearanceProvider onOpen={props.onClosePeek}>
      <StudioWindow {...props} />
    </AppearanceProvider>
  );
}

// Move the existing buttons and canvases between layouts instead of mounting them on the first frame.
export function useShellHost(className: string) {
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = className;
    return el;
  });
  const attach = useCallback(
    (slot: HTMLElement | null) => {
      slot?.appendChild(host);
    },
    [host],
  );
  return [host, attach] as const;
}

function StudioWindow({
  layout,
  panelSession,
  peek: peekProp,
  onToggleSidebar,
  navigation,
  onClosePeek,
  rail,
  sidebar,
  side,
  list,
  title,
  trail,
  controlsPending = false,
  bareHead = false,
  overlayHead = false,
  headSlot = false,
  mainLabel,
  className,
  children,
  aside,
  openTabs,
  asideExpanded = false,
  asideOpen = false,
  asideOverlay = false,
  onAsideOverlay,
  asideWidth = null,
  onAsideWidth,
}: AppShellProps): React.ReactElement {
  useDust();
  const sideWidth = useSidebarWidth();
  const peekStore = usePeekOpen();
  const peek = (peekProp ?? peekStore) && layout !== "open";
  const winRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const measuredOverlay = useRef<boolean | null>(null);
  const hasAside = aside !== undefined;
  const workspace = !side && !bareHead;
  const search = useMemo(
    () => (workspace ? { reveal: layout === "open" || peek ? null : onToggleSidebar } : null),
    [workspace, layout, peek, onToggleSidebar],
  );
  const expanded = asideOpen && asideExpanded && !asideOverlay;

  // Sized here rather than in a render: a window resize only sets the numbers.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const slot = asideRef.current;
    if (!hasAside || !body || !slot) return;
    let previousRoom: number | undefined;
    const measure = (): void => {
      // Mid-slide the room is still changing: the final width was set as it started.
      if (body.parentElement?.hasAttribute("data-shell-dock")) return;
      const rail = body.querySelector<HTMLElement>(":scope > .rail");
      const room = body.clientWidth - (rail?.offsetWidth ?? 0);
      // The initial ResizeObserver delivery usually repeats the synchronous measurement.
      if (room === previousRoom) return;
      previousRoom = room;
      const { width, min, max, overlay } = asideWidthFor(room, asideWidth);
      measuredOverlay.current = room > 0 ? overlay : null;
      if (room > 0) onAsideOverlay?.(overlay);
      // The covering panel occupies the chat, never the rail.
      slot.style.setProperty("--aside-w", `${overlay && room > 0 ? room : width}px`);
      // The title row reads it too: over a side panel it keeps its title to the chat's width.
      body.parentElement?.style.setProperty("--aside-w", `${width}px`);
      Object.assign(slot.dataset, { width: String(width), min: String(min), max: String(max) });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    return () => ro.disconnect();
  }, [hasAside, asideWidth, layout, onAsideOverlay]);

  useEffect(() => {
    const slot = asideRef.current;
    if (!hasAside || !slot || !onAsideWidth) return;
    const onWidth = (e: Event): void => onAsideWidth((e as CustomEvent<number>).detail);
    slot.addEventListener("gg-aside-width", onWidth);
    return () => slot.removeEventListener("gg-aside-width", onWidth);
  }, [hasAside, onAsideWidth]);

  const [sideHost, holdSide] = useShellHost("side-host");
  const [railHost, holdRail] = useShellHost("rail-host");
  const [motion] = useState(createShellMotion);
  const captureShell = useCallback(() => {
    if (winRef.current) motion.capture(winRef.current);
  }, [motion]);
  const shape = `${layout === "open"} ${expanded} ${asideOpen}`;
  useLayoutEffect(() => {
    // Switching between split and overlay needs one more layout pass before paint.
    const target = measuredOverlay.current;
    if (hasAside && onAsideOverlay && target !== null && target !== asideOverlay) return;
    if (winRef.current) motion.play(winRef.current);
  }, [motion, shape, hasAside, onAsideOverlay, asideOverlay]);
  useEffect(() => motion.cancel, [motion]);
  // Settings' pages or Play's channels in the list's place: they fade in, as another mode's list does.
  const sideKind = side ? "settings" : list ? "play" : "sessions";
  const shownKind = useRef(sideKind);
  useLayoutEffect(() => {
    if (shownKind.current === sideKind) return;
    shownKind.current = sideKind;
    const el = sideHost.firstElementChild;
    if (typeof el?.animate === "function" && !prefersReducedMotion())
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LIST_FADE_MS });
  }, [sideKind, sideHost]);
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

  const sessionList = <SessionSidebar {...sidebar} />;
  const open = layout === "open";
  useEffect(() => {
    if (!workspace || !navigation) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        e.shiftKey ||
        !(e.metaKey || e.ctrlKey)
      )
        return;
      const run = e.key === "[" ? navigation.back : e.key === "]" ? navigation.forward : undefined;
      if (!run || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      if (
        e.target instanceof Element &&
        e.target.closest('input, select, [contenteditable="true"], [role="dialog"], [role="menu"]')
      )
        return;
      if (
        e.target instanceof HTMLTextAreaElement &&
        (e.target.value || !e.target.closest(".inputrow"))
      )
        return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [workspace, navigation]);
  const mod = modKey();
  const sidebarShown = open || peek;
  const toggleLabel = `${sidebarShown ? "Hide" : "Show"} sidebar (${mod.glyph}B)`;
  const sidebarKeys = !side && (
    <>
      <button
        type="button"
        className="ghost"
        aria-label={toggleLabel}
        title={toggleLabel}
        aria-expanded={sidebarShown}
        aria-keyshortcuts={`${mod.aria}+B`}
        onClick={onToggleSidebar}
      >
        <Icon name="side" />
      </button>
      {workspace && navigation && (
        <div className="session-nav" role="group" aria-label="Session history">
          {(["back", "forward"] as const).map((direction) => {
            const back = direction === "back";
            const key = back ? "[" : "]";
            const label = back ? "Back" : "Forward";
            return (
              <button
                key={direction}
                type="button"
                className="ghost"
                aria-label={label}
                title={`${label} (${mod.glyph}${key})`}
                aria-keyshortcuts={`${mod.aria}+${key}`}
                disabled={!navigation[direction]}
                onClick={navigation[direction]}
              >
                <Icon name={back ? "back" : "chevr"} size={14} />
              </button>
            );
          })}
        </div>
      )}
      <Brand view={brandView(rail.current, sidebar.view, Boolean(list))} />
      {layout === "solo" && workspace && <NewSessionButton {...rail} compact />}
    </>
  );
  const railSlot = <nav className="rail" aria-label="Sections" ref={holdRail} />;
  const left = (
    <div className="lcol">
      <div className="lstrip" data-tauri-drag-region>
        {sidebarKeys}
      </div>
      <div className="lbody">
        {/* The rail stays in every screen, so there's always a way back. */}
        {railSlot}
        <div className="side-slot" ref={holdSide} />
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
          inert={controlsPending}
          data-tauri-drag-region
          ref={headSlot ? setTrailSlot : undefined}
        >
          {trail}
        </div>
      )}
    </div>
  );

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
      ref={winRef}
      className={`studio studio-win${className ? ` ${className}` : ""}`}
      data-layout={layout}
      data-workspace={workspace || undefined}
      data-expanded={expanded || undefined}
      data-peek={peek || undefined}
      data-overlay-head={overlayHead || undefined}
      data-aside={(asideOpen && !asideOverlay) || undefined}
      data-panel-title={
        (workspace && overlayHead && layout === "rail" && asideOpen && asideOverlay) || undefined
      }
      style={{ "--side-w": `${sideWidth}px` } as React.CSSProperties}
    >
      <div className="shell-shade" aria-hidden="true" />
      {open ? left : null}
      {!open ? (
        <div className="wtop" data-tauri-drag-region>
          {sidebarKeys}
          <div className="wtitle" data-tauri-drag-region ref={headSlot ? setTitleSlot : undefined}>
            {title}
          </div>
          {(trail || headSlot) && (
            // It can span the panel beside the chat: its empty space still moves the window.
            <div
              className="wtrail"
              inert={controlsPending}
              data-tauri-drag-region
              ref={headSlot ? setTrailSlot : undefined}
            >
              {trail}
            </div>
          )}
        </div>
      ) : null}
      <div className="wbody" ref={bodyRef}>
        {layout === "rail" ? railSlot : null}
        <section
          className="studio-main"
          aria-label={mainLabel}
          hidden={expanded}
          inert={expanded || (asideOpen && asideOverlay)}
        >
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
            inert={!asideOpen || controlsPending}
          >
            <div className="studio-aside-panel">
              {openTabs}
              <Suspense fallback={<RowsSkeleton label="Opening panel…" />}>{aside}</Suspense>
            </div>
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
            inert={!peek}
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
              {layout === "rail" ? null : railSlot}
              <div className="side-slot" ref={holdSide} />
            </div>
          </div>
        </>
      ) : null}
      {/* Place the hosts before their children measure themselves. */}
      {createPortal(
        <IconRail {...rail} showNew={workspace && layout !== "solo"} strip={strip} />,
        railHost,
      )}
      {createPortal(
        <SidebarSearch.Provider value={search}>
          {side ?? list ?? sessionList}
        </SidebarSearch.Provider>,
        sideHost,
      )}
      {/* A different list or session owns its layout from its first frame. */}
      <BeforeChange
        of={shape}
        scope={`${sideKind}:${panelSession ?? ""}`}
        onBefore={captureShell}
        onLeave={motion.cancel}
      />
    </div>
  );
}
