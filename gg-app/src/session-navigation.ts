import type { AgentState, WorkspaceMode } from "./agent";
import type { StartMode } from "./IconRail";
import { sameConversation } from "./transcript-cache";

export interface LastModeSession {
  conversationId?: string;
  sessionLabel?: string;
  title: string;
  mode: WorkspaceMode;
  cwd: string;
  sessionPath: string;
  chatAgent?: AgentState["chatAgent"];
}

export interface SessionVisit extends LastModeSession {
  view: StartMode;
  playAt?: AgentState["playAt"];
  goalId?: string;
}

export interface SessionNavigation {
  visits: readonly SessionVisit[];
  cursor: number;
  // When the current visit is deleted, the cursor points just before the gap.
  gap?: boolean;
}

export const emptyNavigation: SessionNavigation = { visits: [], cursor: -1 };

function matches(a: SessionVisit, b: SessionVisit): boolean {
  return sameConversation(
    { path: a.sessionPath, conversationId: a.conversationId },
    { path: b.sessionPath, conversationId: b.conversationId },
  );
}

// Only the confirmed snapshot commits a visit. A pending selection never moves the cursor.
export function confirmVisit(
  history: SessionNavigation,
  visit: SessionVisit,
  requested?: SessionVisit,
): SessionNavigation {
  const { visits, cursor } = history;
  const destination = requested && matches(requested, visit) ? visits.indexOf(requested) : -1;
  const at = destination >= 0 ? destination : cursor;
  if ((destination >= 0 || !history.gap) && visits[at] && matches(visits[at], visit)) {
    const updated = [...visits];
    updated[at] = visit;
    return { visits: updated, cursor: at };
  }
  const next = [...visits.slice(0, cursor + 1), visit].slice(-64);
  return { visits: next, cursor: next.length - 1 };
}

export function forgetVisits(
  history: SessionNavigation,
  remove: (visit: SessionVisit) => boolean,
): SessionNavigation {
  let { cursor, gap } = history;
  const visits = history.visits.filter((v, i) => {
    if (!remove(v)) return true;
    if (i === history.cursor) gap = true;
    if (i <= history.cursor) cursor--;
    return false;
  });
  return { visits, cursor, gap };
}

export function adjacentVisit<T>(
  history: SessionNavigation,
  step: -1 | 1,
  resolve: (visit: SessionVisit) => T | null,
) {
  const { visits, cursor, gap } = history;
  const first = gap && step === -1 ? cursor : cursor + step;
  for (let i = first; i >= 0 && i < visits.length; i += step) {
    const visit = visits[i];
    if (!gap && visits[cursor] && matches(visit, visits[cursor])) continue;
    const route = resolve(visit);
    if (route) return { visit, route };
  }
  return null;
}
