import type { SessionPreviewReadout } from "./session.js";
import type { ChatAgentId } from "./chat.js";

/** A store a project or session was found in. `"ggcoder"` is persisted data; never rename it. */
export type ProjectSource = "ggcoder" | "claude-code" | "codex" | "folder";

export interface DiscoveredProject {
  name: string;
  path: string;
  lastActiveMs: number;
  lastActiveDisplay: string;
  /** Sorted, deduped list of stores this project showed up in. */
  sources: ProjectSource[];
}

export interface RecentSession {
  /** Session id. */
  id: string;
  /** Stable across checkpoints. Absent from older sidecars and foreign stores: use the path. */
  conversationId?: string;
  /** Absolute resumable path to a plain or gzip GG Coder session. */
  path: string;
  /** Only a user-chosen name. Absent for automatic previews and on older sidecars. */
  sessionLabel?: string;
  /** Saved label, falling back to the first real user prompt. */
  preview: string;
  /** Relative "3h ago" string from last activity. */
  lastActiveDisplay: string;
  /** Last activity as epoch ms. Absent from older sidecars. */
  lastActiveMs?: number;
  /**
   * When it was started, as epoch ms (a continued conversation's newest
   * checkpoint). Absent from older sidecars and foreign stores.
   */
  createdMs?: number;
  messageCount: number;
  /** First-paint footer. Absent from older sidecars and sessions with no known model. */
  readout?: SessionPreviewReadout;
  /**
   * Which store this row came from. Absent means `ggcoder` — a session that is
   * already resumable as-is. A foreign value means `path` points at that tool's
   * own transcript, which the host imports before opening.
   */
  source?: ProjectSource;
  /** The chat agent a chat session belongs to; absent for coding sessions. */
  chatAgent?: ChatAgentId;
  /**
   * How its last run ended, from the session's run journal: "unfinished" when
   * it started and never finished (stopped by a crash, or still running).
   * Absent when it has never run.
   */
  lastRun?: "completed" | "failed" | "aborted" | "unverified" | "unfinished";
  /** Last branch recorded by the conversation, including ordinary checkouts. */
  recordedBranch?: string;
  /** PR cards and explicit GitHub references in requests, never inferred from digits alone. */
  references?: number[];
  /** The branch of the GG-made worktree it works in; absent for the project's own folder. */
  branch?: string;
}
