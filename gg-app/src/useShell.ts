import { useCallback, useEffect, useState } from "react";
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

const HIDDEN_KEY = "gg-sidebar-hidden";

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** Pure: the layout for a window width and the user's sidebar choice. */
export function shellLayoutFor(width: number, hidden: boolean): ShellLayout {
  if (width < SOLO_BELOW) return "solo";
  if (hidden || width < RAIL_BELOW) return "rail";
  return "open";
}

type WidthBand = "solo" | "rail" | "wide";

function bandOf(width: number): WidthBand {
  return width < SOLO_BELOW ? "solo" : width < RAIL_BELOW ? "rail" : "wide";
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
    const queries = [
      window.matchMedia(`(max-width: ${SOLO_BELOW - 0.02}px)`),
      window.matchMedia(`(max-width: ${RAIL_BELOW - 0.02}px)`),
    ];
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
  // A narrow window's sidebar, opened over the panel for a moment.
  const [peek, setPeek] = useState(false);
  const band = useWidthBand();
  const layout: ShellLayout =
    band === "solo" ? "solo" : band === "rail" ? "rail" : shellLayoutFor(RAIL_BELOW, sidebarHidden);

  const toggleSidebar = useCallback(() => {
    if (window.innerWidth < RAIL_BELOW) {
      setPeek((p) => !p);
      return;
    }
    setPeek(false);
    setSidebarHidden((hidden) => {
      const next = !hidden;
      try {
        localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
      } catch {
        // Unavailable storage: the choice lasts for this window only.
      }
      return next;
    });
  }, []);
  const closePeek = useCallback(() => setPeek(false), []);

  // Widening the window past the breakpoint ends a peek.
  useEffect(() => {
    if (band === "wide") setPeek(false);
  }, [band]);

  // Cmd/Ctrl+B shows or hides the sidebar, as in most editors.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== "b") return;
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  return {
    /** The layout the width alone allows: Settings' list can't be hidden. */
    widthLayout: shellLayoutFor(
      band === "solo" ? 0 : band === "rail" ? SOLO_BELOW : RAIL_BELOW,
      false,
    ),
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
    peek: peek && layout !== "open",
    sidebarHidden,
    toggleSidebar,
    closePeek,
  };
}

export type Shell = ReturnType<typeof useShell>;
