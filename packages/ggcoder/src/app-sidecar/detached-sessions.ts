import path from "node:path";
import type { ChatAgentId } from "../chat-agents/index.js";
import type { WorkspaceMode } from "./session-types.js";
import type { BackgroundSession } from "@kenkaiiii/gg-protocol";
export type { BackgroundSession };

/** What the registry needs from a live session. */
export interface DetachableSession {
  id: string;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  sessionPath: () => string | undefined;
  title?: () => string;
  isBusy: () => boolean;
  /** Something it started is still running (a dev server): kept alive, but not listed as working. */
  hasLiveProcesses?: () => boolean;
  /**
   * It holds state only its memory has (a plan awaiting review, plan mode, an
   * open question...), which closing it would lose: kept alive, not listed.
   */
  holdsState?: () => boolean;
  /** Waiting on the user (a plan to review, an open question): kept and listed as waiting. */
  awaitsUser?: () => boolean;
}

/** Worth keeping with no window: working, or owning something (a running app, state only in memory) that closing it would lose. */
function keep(s: DetachableSession): boolean {
  if (s.isBusy()) return true;
  if (s.sessionPath() === undefined) return false;
  return s.hasLiveProcesses?.() === true || s.holdsState?.() === true || s.awaitsUser?.() === true;
}

/**
 * Sessions a window switched away from mid-run, or with an app still running. They keep working with no
 * window, every window's sidebar lists them as working, opening one again
 * picks it back up, and each closes once it goes idle (`sweep`).
 */
export function createDetachedSessions(deps: {
  get: (id: string) => DetachableSession | undefined;
  close: (id: string) => void;
  announce: (sessions: BackgroundSession[]) => void;
}) {
  const detached = new Set<string>();
  // Working or waiting-on-you sessions are listed (the sidebar marks them so);
  // one kept for its running app waits quietly until it is opened again.
  const list = (): BackgroundSession[] =>
    [...detached].flatMap((id) => {
      const s = deps.get(id);
      if (!s) return [];
      // Waiting on the user wins: a question mid-run blocks the run on them.
      const status = s.awaitsUser?.() ? "ask" : s.isBusy() ? "run" : null;
      return status
        ? [
            {
              sessionId: s.id,
              sessionPath: s.sessionPath() ?? null,
              cwd: s.cwd,
              mode: s.mode,
              chatAgent: s.chatAgent,
              title: s.title?.().trim() || null,
              status,
            },
          ]
        : [];
    });
  let announced = "[]";
  const announce = (): void => {
    const now = list();
    announced = JSON.stringify(now);
    deps.announce(now);
  };
  return {
    list,
    get size(): number {
      return detached.size;
    },
    /** Keep a working session alive with no window. False: it's idle, close it. */
    detach(id: string): boolean {
      const s = deps.get(id);
      if (!s || !keep(s)) return false;
      detached.add(id);
      announce();
      return true;
    },
    /** A window opens this conversation again: hand back the live session. */
    reattach(sessionPath: string, mode: WorkspaceMode, chatAgent: ChatAgentId): string | null {
      const want = path.resolve(sessionPath);
      for (const id of detached) {
        const s = deps.get(id);
        const own = s?.sessionPath();
        if (!s || !own || path.resolve(own) !== want) continue;
        if (s.mode !== mode || (mode === "chat" && s.chatAgent !== chatAgent)) continue;
        detached.delete(id);
        announce();
        return id;
      }
      return null;
    },
    /** Close every detached session that has finished. */
    sweep(): void {
      for (const id of [...detached]) {
        const s = deps.get(id);
        if (s && keep(s)) continue;
        detached.delete(id);
        if (s) deps.close(id);
      }
      // A session stops working without leaving (its app runs on): say so too.
      if (JSON.stringify(list()) !== announced) announce();
    },
  };
}
