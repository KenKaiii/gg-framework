import type { StartMode } from "./IconRail";

export type EntryView = "home" | "projects" | "goals" | "settings";

/** New windows always start at Home; workspace restore may replace this after boot. */
export function initialEntryView(_isSecondaryWindow: boolean): EntryView {
  return "home";
}

/** What a rail mode button does in this window. */
export type RailStart = "return" | "fresh" | "goal-setup" | "code-home";

export function railStart(
  mode: StartMode,
  {
    ownMode,
    needsProject,
  }: {
    /** The open session's own mode; ignored while no session is open. */
    ownMode: StartMode;
    needsProject: boolean;
  },
): RailStart {
  if (!needsProject && mode === ownMode) return "return";
  // Code's start page lists nothing itself: the sidebar shows the projects.
  return mode === "goal" ? "goal-setup" : mode === "code" ? "code-home" : "fresh";
}
