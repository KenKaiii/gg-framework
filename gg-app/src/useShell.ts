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
// Leave room for the rail, the widest saved list and a 390px conversation.
const DOCK_FROM = 860;
/** Below this width the rail goes too, as in tiled windows. */
export const SOLO_BELOW = 640;

const HIDDEN_KEY = "gg-sidebar-hidden";

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function shellLayoutFor(width: number, hidden: boolean): ShellLayout {
  if (width < SOLO_BELOW) return "solo";
  if (hidden || width < RAIL_BELOW) return "rail";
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

function bandOf(width: number): number {
  if (width < SOLO_BELOW) return 0;
  if (width < DOCK_FROM) return SOLO_BELOW;
  return width < RAIL_BELOW ? DOCK_FROM : RAIL_BELOW;
}

/**
 * Which side of the breakpoints the window is on. Re-renders only when a
 * breakpoint is crossed, never per resize frame: re-rendering the whole
 * window on every frame of a drag made resizing lag.
 */
function useWidthBand(): number {
  const [band, setBand] = useState(() => bandOf(window.innerWidth));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      const onResize = (): void => setBand(bandOf(window.innerWidth));
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }
    const queries = [SOLO_BELOW, DOCK_FROM, RAIL_BELOW].map((w) =>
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

/**
 * The window shell's state: which screen the main panel shows before a
 * session is chosen (Home, a picker, Settings), the reopened picker, the
 * workspace mode, and the sidebar. Pulled out of App.tsx; App reads the same
 * names it always did.
 */
export function useShell(projectSelected = false) {
  // Every window chooses a code or chat workspace before connecting. Mode stays
  // separate from picker visibility so restore and reopened pickers are explicit.
  const [needsProject, setNeedsProject] = useState(!projectSelected);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("code");
  // Every window starts from the mode-neutral home screen before choosing Code or Chat.
  const [entryView, setEntryView] = useState<EntryView>(initialEntryView(isSecondaryWindow));
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>("general");
  // Re-open the matching session picker over an already-open workspace.
  const [showPicker, setShowPicker] = useState(false);

  const [sidebarHidden, setSidebarHidden] = useState(readHidden);
  // A new window starts with its sidebar closed (the store outlives a remount).
  useEffect(() => setPeekOpen(false), []);
  const [asideOverlay, setAsideOverlay] = useState(false);
  const band = useWidthBand();
  const [compactOpen, setCompactOpen] = useState(false);
  const compact = band === DOCK_FROM;
  const layout = compact && compactOpen ? "open" : shellLayoutFor(band, sidebarHidden);
  const widthLayout = shellLayoutFor(band, false);

  const toggleSidebar = useCallback(() => {
    if (compact) {
      setCompactOpen((open) => !open);
      return;
    }
    if (widthLayout !== "open") {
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
  }, [compact, widthLayout]);
  const closePeek = useCallback(() => setPeekOpen(false), []);

  useEffect(() => {
    if (band >= DOCK_FROM) setPeekOpen(false);
    if (!compact) setCompactOpen(false);
  }, [band, compact]);

  // Cmd/Ctrl+B shows or hides the sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "b")
        return;
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  return {
    /** The layout the width alone allows: Settings' list can't be hidden. */
    widthLayout,
    asideOverlay,
    setAsideOverlay,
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
