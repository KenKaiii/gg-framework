import type { StartMode } from "./IconRail";

export type EntryView = "home" | "code-home" | "projects" | "goals" | "play" | "settings";

/** New windows always start at Home; workspace restore may replace this after boot. */
export function initialEntryView(_isSecondaryWindow: boolean): EntryView {
  return "home";
}

/** What a rail mode button does in this window. */
export type RailStart = "return" | "fresh" | "goals" | "code-home" | "play";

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
  // Play opens its room (the Lead's thread) whatever is open.
  if (mode === "play") return "play";
  if (!needsProject && mode === ownMode) return "return";
  // Code's start page lists nothing itself: the sidebar shows the projects.
  return mode === "goal" ? "goals" : mode === "code" ? "code-home" : "fresh";
}

/** The rail mode a session belongs to: Goal and Play sessions run on Code's workspace but aren't Code's. */
export function sessionModeOf(session: {
  readonly goal?: unknown;
  readonly play?: unknown;
  readonly mode: Exclude<StartMode, "play" | "goal">;
}): StartMode {
  return session.goal ? "goal" : session.play ? "play" : session.mode;
}
