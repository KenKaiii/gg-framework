import type { ChatAgentId } from "./chat.js";
import type { PrAnswer } from "./pr.js";

export interface ConversationReference {
  source: string;
  turn: string;
}

export interface ConversationTurn extends ConversationReference {
  role: "user" | "assistant";
  text: string;
}

export type ConversationPreview =
  | { conversations: { source: string; title: string }[] }
  | { selection: ConversationTurn; previous: string | null; next: string | null };

export interface SendNextModel {
  model: string;
  confirmPaid?: boolean;
}

export interface QueuedNextEdit {
  // Omit to keep the selection, null to return to the session model.
  model?: string | null;
  confirmPaid?: boolean;
  text?: string;
}

export interface QueuedMessage {
  id: string;
  text: string;
  // Keep the card answer if the window rejoins while the message is still queued.
  prAnswer?: PrAnswer;
  delivering?: boolean;
  next?: boolean;
  // Absent on older sidecars and when using the session model.
  model?: string;
  // A paused head stays queued until retry, reselection or cancellation.
  modelError?: string;
  // Resume snapshots include the bubble media; ordinary queue updates stay small.
  images?: string[];
  attachments?: Array<{ kind: "file" | "video"; name: string }>;
}

export interface StoppedDraft {
  ids: string[];
  // Already validated previews for restoring chips; resubmission still checks their identities.
  conversationTurns?: ConversationTurn[];
  attachments: Array<{
    kind: "image" | "file" | "video";
    name: string;
    mediaType: string;
    chunks: string[];
  }>;
}

export interface AnsweredQuestion {
  prompt: {
    id: string;
    questions: Array<{
      id: string;
      question: string;
      kind: "text" | "confirm" | "choice" | "multi";
    }>;
  };
  answers: Record<string, string>;
  answeredBy?: "ken";
}

// A compaction changes the file, not the conversation, in every window.
export interface SessionContinuation {
  from: string;
  to: string;
}

export type WorkspaceMode = "code" | "chat" | "motion";

/** A session still working after its window switched away (GET /sessions/background). */
export interface BackgroundSession {
  /** When the current question or plan first blocked the run. */
  requestAt?: number;
  /** Last reported activity; absent before a working update. */
  caption?: string;
  sessionId: string;
  sessionPath: string | null;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  /** Its first prompt (or chosen title), so a sidebar can list it before its file is listed. */
  title: string | null;
  /**
   * Working, waiting on an answer (`ask`), or a plan waiting for review
   * (`plan`). Absent from older sidecars: working; they send `ask` for plans too.
   */
  status?: "run" | "ask" | "plan";
  /** The project it belongs to when it works in a GG-made worktree of it (a Fix all run). */
  ggWorktreeOf?: string | null;
}

/** How a background session's run ended, sent once as it leaves the list (`ended` on background_sessions). */
export interface BackgroundSessionEnd {
  sessionPath: string;
  outcome: "completed" | "failed" | "unverified" | "aborted";
}

export type PullPhase = "preparing" | "downloading" | "verifying" | "success" | "error";

/** Live state of the one `ollama pull` the sidecar runs at a time. */
export interface HfPullState {
  repo: string;
  /** Full local model id once pulled, e.g. `hf.co/org/repo:Q4_K_M`. */
  model: string;
  tag: string | null;
  file: string;
  sizeBytes: number;
  phase: PullPhase;
  percent: number;
  detail?: string;
  error?: string;
}

/** This window's live preview: the running web app in the browser, with the chat on it. */
export interface LivePreviewStatus {
  running: boolean;
  /** The link to open in the browser. */
  url: string | null;
  /** The dev server it shows. */
  target: string | null;
  /** No dev server runs for this project: start one, or type its address. */
  needsUrl?: boolean;
  /** The window shows the preview in its own panel, so nothing opens a browser for it. */
  inApp?: boolean;
  /** From the status check only: whether the dev server still answers. */
  up?: boolean;
  error?: string;
  /** The latest automatic refresh: the page reloaded, an app is rebuilding, or it failed (with why). */
  activity?: LivePreviewActivity;
}

export interface LivePreviewActivity {
  state: "reloaded" | "rebuilding" | "failed";
  /** For "failed": the page error, or the last lines of a failed build. */
  message?: string;
  /** Unix epoch ms. */
  at: number;
}

/** A `!` picker entry: a command the user ran here, or one that fits the project. */
export interface ShellSuggestion {
  command: string;
  /** Times the user ran it in this project; 0 for a project suggestion. */
  count: number;
  /** Where a never-run suggestion comes from, e.g. "package.json". */
  source?: string;
}

/** A skill that discovery refused to load because the safety scan caught it. */
export interface BlockedSkill {
  name: string;
  /** The skill's file (flat layout) or folder (SKILL.md layout). */
  path: string;
  /** Where it came from: "project", "global", "bundled" or "motion". */
  scope: string;
  /** Plain words: what the skill tried to do. */
  reason: string;
  /** Content hash of what was scanned; "" when the block isn't about content. */
  hash: string;
}

/** One entry of GET /commands: a built-in prompt template or a `.gg/commands` file. */
export interface SlashCommandInfo {
  name: string;
  aliases: string[];
  description: string;
  source: "built-in" | "custom";
}

/** One entry of GET /skills: a skill the user can ask the agent to use. */
export interface SkillInfo {
  name: string;
  description: string;
}

export interface RadioStation {
  /** Stable identifier used by the picker + state. */
  id: string;
  /** Display name in the picker. */
  name: string;
  /** Short subtitle shown next to the name. */
  description: string;
  /** Direct stream URL — must be MP3/AAC/Ogg, anything mpv handles. */
  url: string;
}

/**
 * One piece of an enhanced prompt. A `text` segment is verbatim prose; a `term`
 * segment is a corrected technical term the model swapped in, carrying the
 * user's `original` phrasing (and an optional `note`) so the UI can teach the
 * difference via a tooltip.
 */
export type PromptSegment =
  { kind: "text"; text: string } | { kind: "term"; text: string; original: string; note?: string };

export interface EnhanceResult {
  /** The plain rewritten prompt — exactly what gets sent to the agent. */
  enhanced: string;
  /** The same prompt split into prose + corrected-term segments for the UI. */
  segments: PromptSegment[];
}

/** One configured MCP server joined with its live connection status. */
export interface McpServerRow {
  name: string;
  scope: "global" | "project";
  ok: boolean;
  toolCount: number;
  error?: string;
  /** "http" for http/sse transports, "stdio" for spawned processes. */
  kind: "stdio" | "http";
  /** Transport summary for display (URL or command+args). */
  summary: string;
  /** True when the server needs an interactive OAuth login before it connects. */
  requiresAuth?: boolean;
  /** gg-safe: one line per tool the guard hid from the model. */
  warning?: string;
}

/** Outcome of saving one MCP server from a paste or an import. */
export interface McpAddedServer {
  name: string;
  /** False when it couldn't be saved; `error` says why. */
  ok: boolean;
  /** Whether the probe connection succeeded (the config is saved regardless). */
  connected: boolean;
  toolCount: number;
  error?: string;
  /** True when the server needs an interactive OAuth login before it connects. */
  requiresAuth?: boolean;
}

/** An MCP server found in another app's config, offered for import. */
export interface McpImportSource {
  /** The app to import it from (first one it was found in). */
  app: string;
  /** Every app it was found in, by display name. */
  apps: string[];
  name: string;
  kind: "stdio" | "http";
  /** What will run or be reached: URL, or command and args. */
  summary: string;
  /** A server with this name is already configured. */
  added: boolean;
}

export type SubscriptionUsageProvider = "anthropic" | "moonshot";

export interface SubscriptionUsageWindow {
  durationMs?: number;
  kind: "current" | "weekly";
  label: string;
  usedPercent: number;
  /** Unix epoch milliseconds. */
  resetsAt?: number;
}

export interface HistoryPage<Row> {
  /** Complete turns in display order. */
  history: Row[];
  /** Exclusive cursor for the previous page. Absent at the start or on older sidecars. */
  before?: number;
  /** Goal workers before the opening page, absent on older sidecars and non-goal sessions. */
  earlierWorkers?: { key: string; phase: "working" | "done" | "failed" }[];
}

// Display only: a preview never enables the session's controls.
export interface SessionPreviewReadout {
  provider: string;
  model: string;
  /** Friendly name before the picker loads. Older sidecars supply only the id. */
  modelName?: string;
  thinkingLevel: string | null;
  supportedThinkingLevels: readonly string[];
  planMode: boolean;
  // Only live previews know which Stop action to show. Older sidecars omit these.
  running?: boolean;
  kenRunning?: boolean;
  reviewPending?: boolean;
  contextTokens: number;
  contextWindow: number;
}

// Optional on history previews: only a live Code session has progress to show.
export interface SessionPreviewProgress {
  runProgress: RunProgress;
  planProgress: { total: number; completed: number[]; steps: string[] };
}

export interface WorkUpdate {
  /** When the agent reported this update, in ms since the epoch. */
  at: number;
  /** The last confirmed result, if any. */
  done?: string;
  /** The activity in progress. */
  now: string;
  /** The next action, when known. */
  next?: string;
  /** Completed plan steps at reporting time, to retire stale descriptions. */
  planDone?: number;
}

/**
 * The run in progress, as the activity bar shows it: sent with `/state` and the events stream's
 * `ready` frame so a window that switches back to a working session picks up where it is.
 */
export interface RunProgress {
  /** When the run started (ms since the epoch); a Ken review's follow-up keeps its run's start. */
  startedAt: number;
  /** Output tokens so far. */
  outputTokens: number;
  /** Recent agent updates, absent on older sidecars and before the first update. */
  updates?: WorkUpdate[];
  /** What it's doing now: a tool (with a bash command, for its wording), thinking, or writing. */
  step:
    | { kind: "tool"; name: string; command?: string }
    | { kind: "thinking" }
    | { kind: "writing" }
    | null;
}

/**
 * A chat's prompt cache keeps missing for no reason GG Coder knows about: the
 * `cache_warning` event, sent at most once per chat per model.
 */
export interface CacheWarning {
  /** Provider id of the model whose cache is missing. */
  provider: string;
  /** Model id. */
  model: string;
  /** The model's display name, for the warning text. */
  modelName: string;
  /** Share of the last `turns` requests' prompt tokens read from cache, 0-100 (rounded). */
  reusePercent: number;
  /** How many requests in a row missed. */
  turns: number;
  /** Prompt size of the latest request, in tokens. */
  promptTokens: number;
}
