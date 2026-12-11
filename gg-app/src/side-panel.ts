/** The code window's side panel: one panel, four tabs, one shown at a time. */
export type SidePanelTab = "app" | "agent" | "map" | "git";

export const SIDE_PANEL_TABS: readonly SidePanelTab[] = ["app", "agent", "map", "git"];

/** What's open, as App keeps it: the preview (App or GG's view by `agentView`), the map, Git. */
export interface SidePanelOpen {
  preview: boolean;
  agentView: boolean;
  map: boolean;
  git: boolean;
}

/** The tab on show, or null with the panel closed. The preview wins, then the map, then Git. */
export function shownTab(open: SidePanelOpen): SidePanelTab | null {
  if (open.preview) return open.agentView ? "agent" : "app";
  if (open.map) return "map";
  if (open.git) return "git";
  return null;
}

/** Show `tab`, closing the others. App and GG's view share the preview; `agentView` picks one. */
export function openTab(open: SidePanelOpen, tab: SidePanelTab): SidePanelOpen {
  const preview = tab === "app" || tab === "agent";
  return {
    preview,
    agentView: preview ? tab === "agent" : open.agentView,
    map: tab === "map",
    git: tab === "git",
  };
}

/** Close the panel; which preview view was last shown is kept for next time. */
export function closePanel(open: SidePanelOpen): SidePanelOpen {
  return { preview: false, agentView: open.agentView, map: false, git: false };
}

/** A key that opens `tab`: it closes the panel when `tab` already shows. */
export function toggleTab(open: SidePanelOpen, tab: SidePanelTab): SidePanelOpen {
  return shownTab(open) === tab ? closePanel(open) : openTab(open, tab);
}

/** Arrow keys, Home and End across a tab row; null for any other key. */
export function stepTab<T>(tabs: readonly T[], current: T, key: string): T | null {
  const at = tabs.indexOf(current);
  if (tabs.length === 0) return null;
  switch (key) {
    case "ArrowRight":
      return tabs[(at + 1) % tabs.length] ?? null;
    case "ArrowLeft":
      return tabs[(at - 1 + tabs.length) % tabs.length] ?? null;
    case "Home":
      return tabs[0] ?? null;
    case "End":
      return tabs[tabs.length - 1] ?? null;
    default:
      return null;
  }
}
