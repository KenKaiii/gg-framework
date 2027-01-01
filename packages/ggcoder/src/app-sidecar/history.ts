import type { NextStepsSource, TurnReview } from "@kenkaiiii/gg-protocol";
import type { AnsweredQuestion, HistorySubAgent, Proof, VisualMedia } from "@kenkaiiii/gg-protocol";
import type { AppErrorPayload } from "@kenkaiiii/gg-engine/internal/app-error.js";
import type { ToolDetail } from "@kenkaiiii/gg-engine/internal/core/session-export.js";
import type { PlayBubble, PrAnswer, PrCardData } from "@kenkaiiii/gg-protocol";

// item kinds that are reconstructed from persisted session data.
export interface HistoryEntryForWire {
  role: "user" | "assistant";
  text: string;
  /** Epoch ms the message was recorded (user and assistant text rows only). */
  at?: number;
  ask?: AnsweredQuestion;
  images?: string[];
  /** Attached files and videos, by name (images ride `images`). */
  attachments?: Array<{ kind: "file" | "video"; name: string }>;
  hook?: "ideal" | "loop_break" | "regrounding" | null;
  command?: boolean;
  compacted?: boolean;
  /** Persisted counts for a compacted row's "N → M messages" summary. */
  compactionCounts?: { originalCount: number; newCount: number };
  /** True when this entry is a Ken Kai (mentor) turn: a `user` row is the `@Ken`
   *  question, an `assistant` row is Ken's reply. The webview renders these in
   *  Ken's color (user bubble tinted; assistant as a Ken bubble). */
  ken?: boolean;
  kenSource?: NextStepsSource;
  completedReply?: NextStepsSource;
  /** Present when this entry is a persisted autopilot verdict marker (an
   *  `assistant` row with empty `text`). The webview renders it exactly like
   *  the live `autopilot` item — never the raw verdict keyword the model
   *  actually replied with (e.g. `ALL_CLEAR`). */
  autopilot?: {
    phase: "prompted" | "done" | "human" | "capped" | "plan_approved";
    reason?: string;
    body?: string;
    /** Stable seed derived from persisted marker data for deterministic all-clear copy. */
    copySeed?: string;
  };
  /** True when this user prompt came from a Ken "Send to GG Coder" button —
   *  the webview renders the shimmering label instead of the prompt body. */
  kenSent?: boolean;
  /** Enhancer highlight segments for this user prompt (unedited enhanced sends). */
  enhancements?: unknown[];
  /** Plan-mode entry banner (ASCII logo + reason), persisted at plan_enter. */
  plan?: { reason: string };
  /** Task header row (task title), persisted at task_start. */
  task?: { title: string };
  /** Error row (headline/message/guidance), persisted by broadcastError.
   *  `scope` selects the live prefix (ken_error → "Ken: ", autopilot_error →
   *  "Autopilot: "). */
  error?: AppErrorPayload;
  /** Webview-copy info row marker (e.g. the video-capability warning). */
  infoKind?: "video_warning";
  /** Safety-block chat row (persisted `security` app marker). */
  security?: { rule: string; target: string };
  /** A command the user ran themselves (persisted `shell` app marker). */
  shell?: {
    runId: string;
    command: string;
    cwd: string;
    exitCode: number | null;
    durationMs: number;
    cancelled: boolean;
    output: string;
    truncated: boolean;
    error?: string;
    /** Still running: `output` is what it printed so far, up to `outputEnd`. */
    running?: { startedAt: number; outputEnd: number };
  };
  /** Where the conversation reopened for its branch (persisted `checkout` marker). */
  checkoutNotice?: string;
  /** The user stopped the run here (persisted `run_stopped` marker). */
  stopped?: { source: string | null };
  /** The model changed here (persisted `model_switch` marker). */
  modelSwitch?: { from: string; to: string };
  /** A PR card, at the place the live card went (persisted `pr_card` marker). */
  turnReview?: TurnReview;
  prCard?: PrCardData;
  /** On a user row: the PR card this message answered (persisted `user_hint`). */
  prAnswer?: PrAnswer;
  /** On a user row: a Play message or reply, and who sent it (persisted `user_hint`). */
  play?: PlayBubble;
  toolImages?: Array<{ src: string; path?: string }>;
  /** An image being generated right now. */
  generatingImage?: { toolCallId: string; prompt: string; gif: boolean; startedAt: number };
  /** Recordings a browser or device call saved (live `details.videos`), by path. */
  toolVideos?: VisualMedia[];
  /** A Proof card, read from its proof.json as it is now (live `details.proof`). */
  proof?: Proof;
  /** A run of tool calls between reply text (same as live `tools` items). */
  tools?: {
    calls: HistoryToolCall[];
    /** The turn's last block: its time, from the user's message to the turn's last row. */
    turnMs?: number;
    questionWaitMs?: number;
  };
  subagentGroup?: HistorySubAgent[];
}

/** One restored tool call: only the arguments the chat row words itself from. */
export interface HistoryToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  result?: string;
  at?: number;
  /** No result yet while the session is running: the tool is still going. */
  running?: true;
}

// ── Chat attachments (images / videos / files dropped into the input) ──────
// The webview sends base64 payloads; we persist each under .gg/uploads/ so the

/**
 * Detect whether a restored user message is actually an injected self-correction
 * hook prompt, by its distinctive opening phrase. Returns the hook kind so the
 * webview can render the short notice line instead of the full prompt body.
 */
/** `?tools=` on /export. Anything unrecognised (including absent) falls back to
 *  the human-facing `summary` default rather than dumping every payload. */
export function parseToolDetail(value: string | null): ToolDetail {
  return value === "none" || value === "full" ? value : "summary";
}

export function detectHookKind(text: string): "ideal" | "loop_break" | "regrounding" | null {
  const t = text.trimStart();
  if (t.startsWith("Ideal? Review the actual work")) return "ideal";
  if (t.startsWith("Stuck? You've repeated essentially")) return "loop_break";
  if (t.startsWith("Re-ground. The conversation was just compacted")) return "regrounding";
  return null;
}
