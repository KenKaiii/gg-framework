import path from "node:path";
import type { ChatAgentId } from "../chat-agents/index.js";
import type { WorkspaceMode } from "./session-types.js";
import type { BackgroundSession, BackgroundSessionEnd } from "@kenkaiiii/gg-protocol";
export type { BackgroundSession, BackgroundSessionEnd };

/** What the registry needs from a live session. */
export interface DetachableSession {
  id: string;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  sessionPath: () => string | undefined;
  /** The project it belongs to when it works in a GG-made worktree of it. */
  ggWorktreeOf?: () => string | null;
  /** A Play session: kept like any other, but never listed (Code's sidebar would show it). */
  play?: () => boolean;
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
  /** What it waits on is a plan to review, with no question open: listed as `plan`. */
  planReady?: () => boolean;
  /** How its latest run ended, once it has. */
  lastRunOutcome?: () => BackgroundSessionEnd["outcome"] | null;
}

export type KeepReason =
  "working" | "waiting on the user" | "background processes" | "unsaved state";

/** Why it's worth keeping with no window: working, or owning something (a running app, state only in memory) that closing it would lose. Null: close it. */
export function keepReason(s: DetachableSession): KeepReason | null {
  if (s.isBusy()) return "working";
  if (s.sessionPath() === undefined) return null;
  if (s.awaitsUser?.() === true) return "waiting on the user";
  if (s.hasLiveProcesses?.() === true) return "background processes";
  if (s.holdsState?.() === true) return "unsaved state";
  return null;
}

const keep = (s: DetachableSession): boolean => keepReason(s) !== null;

/**
 * Sessions a window switched away from mid-run, or with an app still running. They keep working with no
 * window, every window's sidebar lists them as working, opening one again
 * picks it back up, and each closes once it goes idle (`sweep`).
 */
export function createDetachedSessions(deps: {
  get: (id: string) => DetachableSession | undefined;
  close: (id: string) => void;
  /** `ended`: sessions that just stopped working, and how their run ended. */
  announce: (sessions: BackgroundSession[], ended?: BackgroundSessionEnd[]) => void;
}) {
  const detached = new Set<string>();
  // Working or waiting-on-you sessions are listed (the sidebar marks them so);
  // one kept for its running app waits quietly until it is opened again.
  const list = (): BackgroundSession[] =>
    [...detached].flatMap((id) => {
      const s = deps.get(id);
      if (!s || s.play?.() === true) return [];
      // Waiting on the user wins: a question mid-run blocks the run on them.
      const status = s.awaitsUser?.()
        ? s.planReady?.()
          ? "plan"
          : "ask"
        : s.isBusy()
          ? "run"
          : null;
      const ggWorktreeOf = s.ggWorktreeOf?.() ?? null;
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
              ...(ggWorktreeOf ? { ggWorktreeOf } : {}),
            },
          ]
        : [];
    });
  let shown: BackgroundSession[] = [];
  let announced = "[]";
  const announce = (now = list(), ended: BackgroundSessionEnd[] = []): void => {
    shown = now;
    announced = JSON.stringify(now);
    if (ended.length > 0) deps.announce(now, ended);
    else deps.announce(now);
  };
  return {
    list,
    get size(): number {
      return detached.size;
    },
    /** Why a session would stay alive with no window (null: it would close). */
    reasonFor(id: string): KeepReason | null {
      const s = deps.get(id);
      return s ? keepReason(s) : null;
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
      const closed = new Map<string, BackgroundSessionEnd["outcome"] | null>();
      for (const id of [...detached]) {
        const s = deps.get(id);
        if (s && keep(s)) continue;
        detached.delete(id);
        if (!s) continue;
        closed.set(id, s.lastRunOutcome?.() ?? null);
        deps.close(id);
      }
      const now = list();
      const still = new Set(now.map((b) => b.sessionId));
      // Listed as working last time and not now: its run ended (closed, or kept for its app).
      const ended = shown.flatMap((b): BackgroundSessionEnd[] => {
        if (b.status !== "run" || !b.sessionPath || still.has(b.sessionId)) return [];
        const outcome = closed.has(b.sessionId)
          ? closed.get(b.sessionId)
          : deps.get(b.sessionId)?.lastRunOutcome?.();
        return outcome ? [{ sessionPath: b.sessionPath, outcome }] : [];
      });
      // A session stops working without leaving (its app runs on): say so too.
      if (ended.length > 0 || JSON.stringify(now) !== announced) announce(now, ended);
    },
  };
}

/**
 * Reattach the live session for a conversation a window reopens. Compaction
 * moves a conversation to a new file, so a window holding the old path is
 * matched through its newest checkpoint; missing it would open a second live
 * session on the same file and fork the history.
 */
export async function reattachConversation(
  reg: Pick<ReturnType<typeof createDetachedSessions>, "reattach">,
  sessionPath: string,
  mode: WorkspaceMode,
  chatAgent: ChatAgentId,
  newestCheckpoint: (sessionPath: string) => Promise<string | null>,
): Promise<string | null> {
  const direct = reg.reattach(sessionPath, mode, chatAgent);
  if (direct) return direct;
  const newest = await newestCheckpoint(sessionPath).catch(() => null);
  if (!newest || path.resolve(newest) === path.resolve(sessionPath)) return null;
  return reg.reattach(newest, mode, chatAgent);
}
