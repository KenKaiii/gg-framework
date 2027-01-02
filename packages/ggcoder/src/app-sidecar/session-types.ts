import type { AgentStream } from "./agent-stream.js";
import type http from "node:http";
import type { AgentSession } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import type { ChatAgentId } from "../chat-agents/index.js";
import type { ChildProcess } from "node:child_process";
import type { RunOutcome } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import type {
  HfPullState,
  SessionPreviewProgress,
  SessionPreviewReadout,
  WorkspaceMode,
} from "@kenkaiiii/gg-protocol";
import type { FixAllRunner } from "./fix-all-runner.js";
import type { LiveShellRun } from "./shell-runs.js";
import type { UnsavedResults } from "./history-routes.js";
import type { AskUserBridge } from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import type { PlayCoderControl, PlayHint } from "./play-mail.js";

export interface SseClient {
  id: number;
  res: http.ServerResponse;
}

export type { WorkspaceMode };

/** Unknown or missing modes fall back to the coding agent. */
export function parseWorkspaceMode(value: unknown): WorkspaceMode {
  return value === "chat" || value === "motion" ? value : "code";
}

export function hasPendingInput(
  session: Pick<AgentSession, "getQueuedCount" | "getPendingUserShellRunIds">,
): boolean {
  return session.getQueuedCount() > 0 || session.getPendingUserShellRunIds().length > 0;
}

export interface SessionContext extends PlayCoderControl {
  id: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  cwd: string;
  sessionPath?: string;
  session: AgentSession;
  clients: Set<SseClient>;
  broadcast: (type: string, data: unknown) => void;
  /** Handle one HTTP request for this session. Owns its own 404 fallthrough. */
  handle: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    url: string,
    method: string,
  ) => void;
  dispose: () => Promise<void>;
  /** Live view of the agent's browser or device (absent in sessions without one). */
  agentStream?: AgentStream;
  /** Synchronously stop this context's background commands (all its sessions). */
  stopBackgroundProcesses: () => void;
  /** Working right now: a run in progress, or a worker still on a task. */
  isBusy: () => boolean;
  previewProgress: () => SessionPreviewProgress | undefined;
  /** The user's own `!` commands still running here. */
  liveShells: () => LiveShellRun[];
  /** Tool results the transcript doesn't have yet: the rest of their step still runs. */
  unsavedResults: UnsavedResults;
  previewReadout: () => SessionPreviewReadout;
  /** How the latest run ended; null before any run, or while one is in progress. */
  lastRunOutcome: () => RunOutcome | null;
  /**
   * Holds state only in memory that closing it would lose: a plan awaiting
   * review, plan mode, an accepted plan in progress, Ken replying, an open
   * question, a paused queue, or `!` output waiting for the next message.
   */
  holdsState: () => boolean;
  /** Waiting on the user: a plan to review or an open question. */
  caption?: () => string | undefined;
  requestAt?: () => number | undefined;
  awaitsUser: () => boolean;
  /** A plan waits for review and no question is open. */
  planReady: () => boolean;
  /**
   * The folder this window reads git state from (a Goal window: its project
   * folder, not the goal folder). Absent for contexts without git state.
   */
  gitDir?: () => string;
  /** The project it belongs to when it works in a GG-made worktree of it, else null. */
  ggWorktreeOf?: () => string | null;
  /** Its Fix all runner (code windows on a project), or null. */
  fixAll?: () => FixAllRunner | null;
  /** Its open ask_user questions (Play's requests tray answers them). */
  asks?: AskUserBridge;
  /** Play sessions: run one delivered message, its bubble marked with the sender. */
  playPrompt?: (text: string, hint: PlayHint) => Promise<void>;
  /** Play sessions: the final assistant text of the latest run. */
  lastAnswer?: () => string;
  /** Apply app-wide TLDR mode; a no-op outside Code sessions (Goals, Play, Chat, Motion). */
  applyTldr: (on: boolean) => void;
}

/** The sidecar's running `ollama pull`: the wire state plus its process. */
export interface HfPullJob extends HfPullState {
  child: ChildProcess | null;
}
