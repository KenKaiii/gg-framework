import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { WorkspaceMode } from "./agent";
import { isSecondaryWindow } from "./agent";
import { initialEntryView, type EntryView } from "./app-entry-view";
import type { SettingsTabId } from "./SettingsScreen";

/** How the window's chrome is laid out. */
export type ShellLayout =
  /** Icon rail and session sidebar. */
  | "open"
  /** Icon rail only (sidebar hidden, or the window is too narrow for it). */
  | "rail"
  /** Narrow window: just the title row and the panel. */
  | "solo";

/** Below this width the sidebar folds into the rail. */
export const RAIL_BELOW = 1000;
/** Below this width the rail goes too, as in tiled windows. */
export const SOLO_BELOW = 640;
/** With the preview panel open below this width, the sidebar steps aside for it. */
export const ASIDE_RAIL_BELOW = 1280;
/** Below this width the preview panel lies over the chat: there's no room for both (AppShell's minimums). */
export const ASIDE_OVERLAY_BELOW = 960;

const HIDDEN_KEY = "gg-sidebar-hidden";

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** Pure: the layout for a window width, the user's sidebar choice and whether the preview is open. */
export function shellLayoutFor(width: number, hidden: boolean, asideOpen = false): ShellLayout {
  if (width < SOLO_BELOW) return "solo";
  if (hidden || width < RAIL_BELOW) return "rail";
  if (asideOpen && width < ASIDE_RAIL_BELOW) return "rail";
  return "open";
}

/**
 * Whether a narrow window's sidebar is open over the panel. A store of its own,
 * read only by the shell (usePeekOpen), so opening it re-renders the shell and
 * not the whole window: that render is what made the slide start late.
 */
const peekListeners = new Set<() => void>();
let peekOpen = false;
export function setPeekOpen(next: boolean): void {
  if (next === peekOpen) return;
  peekOpen = next;
  for (const fn of peekListeners) fn();
}
const subscribePeek = (fn: () => void): (() => void) => {
  peekListeners.add(fn);
  return () => peekListeners.delete(fn);
};
const readPeek = (): boolean => peekOpen;
export const peekIsOpen = readPeek;
export const usePeekOpen = (): boolean => useSyncExternalStore(subscribePeek, readPeek, readPeek);

/** Pure: whether the preview panel lies over the chat at this width. */
export const asideOverlayAt = (width: number): boolean => width < ASIDE_OVERLAY_BELOW;

type WidthBand = "solo" | "narrow" | "rail" | "mid" | "wide";

// The lowest width in each band: what the pure rules above are asked with.
const BAND_FLOOR: Readonly<Record<WidthBand, number>> = {
  solo: 0,
  narrow: SOLO_BELOW,
  rail: ASIDE_OVERLAY_BELOW,
  mid: RAIL_BELOW,
  wide: ASIDE_RAIL_BELOW,
};

function bandOf(width: number): WidthBand {
  if (width < SOLO_BELOW) return "solo";
  if (width < ASIDE_OVERLAY_BELOW) return "narrow";
  if (width < RAIL_BELOW) return "rail";
  return width < ASIDE_RAIL_BELOW ? "mid" : "wide";
}

/**
 * Which side of the breakpoints the window is on. Re-renders only when a
 * breakpoint is crossed, never per resize frame: re-rendering the whole
 * window on every frame of a drag made resizing lag.
 */
function useWidthBand(): WidthBand {
  const [band, setBand] = useState<WidthBand>(() => bandOf(window.innerWidth));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      const onResize = (): void => setBand(bandOf(window.innerWidth));
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }
    const queries = [SOLO_BELOW, ASIDE_OVERLAY_BELOW, RAIL_BELOW, ASIDE_RAIL_BELOW].map((w) =>
      window.matchMedia(`(max-width: ${w - 0.02}px)`),
    );
    const update = (): void => setBand(bandOf(window.innerWidth));
    for (const q of queries) q.addEventListener("change", update);
    return () => {
      for (const q of queries) q.removeEventListener("change", update);
    };
  }, []);
  return band;
}

export function focusSidebarSearch(hidden: boolean, toggleSidebar: () => void): void {
  const focus = (): void =>
    document.querySelector<HTMLInputElement>("nav.side .side-search input")?.focus();
  if (!hidden) return focus();
  toggleSidebar();
  // Wait for the sidebar to lose its inert attribute.
  requestAnimationFrame(focus);
}

/**
 * The window shell's state: which screen the main panel shows before a
 * session is chosen (Home, a picker, Settings), the reopened picker, the
 * workspace mode, and the sidebar. Pulled out of App.tsx; App reads the same
 * names it always did.
 */
export function useShell() {
  // Every window chooses a code or chat workspace before connecting. Mode stays
  // separate from picker visibility so restore and reopened pickers are explicit.
  const [needsProject, setNeedsProject] = useState(true);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("code");
  // Every window starts from the mode-neutral home screen before choosing Code or Chat.
  const [entryView, setEntryView] = useState<EntryView>(initialEntryView(isSecondaryWindow));
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>("general");
  // Re-open the matching session picker over an already-open workspace.
  const [showPicker, setShowPicker] = useState(false);

  const [sidebarHidden, setSidebarHidden] = useState(readHidden);
  // A new window starts with its sidebar closed (the store outlives a remount).
  useEffect(() => setPeekOpen(false), []);
  // The preview panel is open: under ASIDE_RAIL_BELOW the sidebar steps aside for it.
  const [asideOpen, setAsideOpen] = useState(false);
  const band = useWidthBand();
  const layout: ShellLayout = shellLayoutFor(BAND_FLOOR[band], sidebarHidden, asideOpen);

  const toggleSidebar = useCallback(() => {
    // No room for the sidebar beside the panel: it opens over it for a moment.
    if (shellLayoutFor(window.innerWidth, false, asideOpen) !== "open") {
      setPeekOpen(!readPeek());
      return;
    }
    setPeekOpen(false);
    setSidebarHidden((hidden) => {
      const next = !hidden;
      try {
        localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
      } catch {
        // Unavailable storage: the choice lasts for this window only.
      }
      return next;
    });
  }, [asideOpen]);
  const closePeek = useCallback(() => setPeekOpen(false), []);

  // Room for the sidebar again (a wider window, or the preview closed) ends a peek.
  useEffect(() => {
    if (shellLayoutFor(BAND_FLOOR[band], false, asideOpen) === "open") setPeekOpen(false);
  }, [band, asideOpen]);

  // Cmd/Ctrl+B shows or hides the sidebar, as in most editors. Cmd/Ctrl+K
  // goes to its search, bringing a hidden sidebar out first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        focusSidebarSearch(layout !== "open" && !readPeek(), toggleSidebar);
        return;
      }
      if (key !== "b") return;
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar, layout]);

  return {
    /** The layout the width alone allows: Settings' list can't be hidden. */
    widthLayout: shellLayoutFor(BAND_FLOOR[band], false),
    /** The preview panel lies over the chat: the window is too narrow for both. */
    asideOverlay: asideOverlayAt(BAND_FLOOR[band]),
    setAsideOpen,
    needsProject,
    setNeedsProject,
    workspaceMode,
    setWorkspaceMode,
    entryView,
    setEntryView,
    settingsTab,
    setSettingsTab,
    showPicker,
    setShowPicker,
    layout,
    sidebarHidden,
    toggleSidebar,
    closePeek,
  };
}

export type Shell = ReturnType<typeof useShell>;
