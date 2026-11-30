import type { SidebarSession, SidebarView } from "./useWindowSessions";

/** What a click on a sidebar session does. */
export type SessionRoute =
  /** It's open in another window: bring that window forward. */
  | { kind: "focus"; label: string }
  /** It's this window's own session: nothing to do. */
  | { kind: "stay" }
  /**
   * Open it here. A run this window is in the middle of keeps going in the
   * background (the daemon detaches it), so switching never stops work.
   */
  | { kind: "here" };

/**
 * Pure: which list the sidebar shows. A picker or Home shows its own mode's;
 * an open workspace shows its mode's. While a workspace is still loading (its
 * state cleared on a switch, so a goal doesn't look like a goal yet) the
 * sidebar keeps the list it's switching to, so it doesn't swap and lose its
 * scroll position.
 */
export function sidebarViewFor(at: {
  picked: SidebarView | null;
  needsProject: boolean;
  loaded: boolean;
  loadingView: SidebarView | null;
  goal: boolean;
  mode: "code" | "chat" | "motion";
}): SidebarView {
  if (at.picked) return at.picked;
  if (at.needsProject) return "code";
  if (!at.loaded && at.loadingView) return at.loadingView;
  if (at.goal) return "goal";
  return at.mode;
}

/** Pure: the list a session's own mode shows it in. */
export function sessionView(session: Pick<SidebarSession, "goal" | "mode">): SidebarView {
  if (session.goal || session.mode === "goal") return "goal";
  return session.mode === "chat" || session.mode === "motion" ? session.mode : "code";
}

/** Pure: where a clicked session should open. */
export function routeSessionClick(
  session: Pick<SidebarSession, "windowLabel" | "here">,
  selfLabel: string,
): SessionRoute {
  if (session.here || session.windowLabel === selfLabel) return { kind: "stay" };
  if (session.windowLabel) return { kind: "focus", label: session.windowLabel };
  return { kind: "here" };
}
