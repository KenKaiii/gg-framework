import path from "node:path";
import type { ChatAgentId } from "../chat-agents/index.js";
import type { WorkspaceMode } from "./session-types.js";

/** A session still working after its window switched away (GET /sessions/background). */
export interface BackgroundSession {
  sessionId: string;
  sessionPath: string | null;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  /** Its first prompt (or chosen title), so a sidebar can list it before its file is listed. */
  title: string | null;
}

/** What the registry needs from a live session. */
export interface DetachableSession {
  id: string;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  sessionPath: () => string | undefined;
  title?: () => string;
  isBusy: () => boolean;
}

/**
 * Sessions a window switched away from mid-run. They keep working with no
 * window, every window's sidebar lists them as working, opening one again
 * picks it back up, and each closes once it goes idle (`sweep`).
 */
export function createDetachedSessions(deps: {
  get: (id: string) => DetachableSession | undefined;
  close: (id: string) => void;
  announce: (sessions: BackgroundSession[]) => void;
}) {
  const detached = new Set<string>();
  const list = (): BackgroundSession[] =>
    [...detached].flatMap((id) => {
      const s = deps.get(id);
      return s
        ? [
            {
              sessionId: s.id,
              sessionPath: s.sessionPath() ?? null,
              cwd: s.cwd,
              mode: s.mode,
              chatAgent: s.chatAgent,
              title: s.title?.().trim() || null,
            },
          ]
        : [];
    });
  const announce = (): void => deps.announce(list());
  return {
    list,
    get size(): number {
      return detached.size;
    },
    /** Keep a working session alive with no window. False: it's idle, close it. */
    detach(id: string): boolean {
      const s = deps.get(id);
      if (!s || !s.isBusy()) return false;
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
      let changed = false;
      for (const id of [...detached]) {
        const s = deps.get(id);
        if (s?.isBusy()) continue;
        detached.delete(id);
        changed = true;
        if (s) deps.close(id);
      }
      if (changed) announce();
    },
  };
}
