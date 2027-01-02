import type {
  ConversationTurn,
  PrAnswer,
  QueuedMessage,
  QueuedNextEdit,
} from "@kenkaiiii/gg-protocol";
import {
  agentLoop,
  isAbortError,
  isTerminalTransportError,
  isUsageLimitError,
  repairToolPairingAdjacent,
  type AgentEvent,
  type AgentTool,
  type AgentTurnEndEvent,
  type SteeringPollContext,
  type ToolExecuteResult,
} from "@kenkaiiii/gg-agent";
import {
  ProviderConnection,
  ProviderError,
  resolveToolSchema,
  stream,
  type Message,
  type MessageProvenance,
  type Provider,
  type Usage,
  type ThinkingLevel,
  type TextContent,
  type ImageContent,
  type VideoContent,
  type ToolCall,
  type ToolResult,
  preconnectProvider,
} from "@kenkaiiii/gg-ai";
import { AUDIO_MEDIA_TYPES } from "../utils/image.js";
import { EventBus } from "./event-bus.js";
import { flagUntrustedToolResult } from "./injection-detect.js";
import {
  sameStamp,
  scanProjectLockfiles,
  stampProjectLockfiles,
  type InstalledThreat,
  type LockfileStamp,
} from "./installed-threats.js";
import { onThreatFeedUpdated } from "./threat-feed.js";
import type { PackageCheckOptions } from "./package-threats.js";
import { parseSafetyBlock } from "./action-threats.js";
import { recordBlockedPackages } from "./blocked-packages-file.js";
import type { BlockedPackage } from "./shell-threats.js";
import {
  COMPLETION_REVIEW_STATE_KIND,
  type CompletionReview,
  type CompletionReviewRequest,
  type CompletionReviewResponse,
} from "./completion-review.js";
import {
  SlashCommandRegistry,
  createBuiltinCommands,
  type SlashCommandContext,
} from "./slash-commands.js";
import { PROMPT_COMMANDS, getPromptCommand } from "./prompt-commands.js";
import { loadWorkspaceCustomCommands, type CustomCommand } from "./custom-commands.js";
import { expandPromptCommand } from "./prompt-command-expansion.js";
import { SettingsManager } from "./settings-manager.js";
import {
  AuthStorage,
  apiKeyStorageKeys,
  claudeCodeConfigDir,
  dualAuthProvider,
  getAuthStorageKeys,
  getContextWindow,
  usesOpenAICodexTransport,
  getListedModels,
  getModel,
  getModelMedia,
  getRequiredThinkingLevel,
  log,
  clampThinkingForPlanMode,
} from "@kenkaiiii/gg-core";
import {
  claudeCodeTranscriptExists,
  holdClaudeCodeTranscript,
  pruneClaudeCodeTranscriptsDaily,
} from "./claude-code/transcripts.js";
import {
  runChatGPTWebSearch,
  runSideWebSearch,
  runSideWebSearchViaClaudeCode,
  SIDE_SEARCH_MODEL,
  type SideSearchRequest,
  type SideSearchResult,
} from "../tools/side-web-search.js";
import {
  SessionManager,
  type SessionHeader,
  labelEntry,
  latestSessionLabel,
  messageTime,
  processIsAlive,
  stampMessage,
  type MessageEntry,
  type BranchInfo,
  type CustomEntry,
  type KenTurnPayload,
  type AutopilotMarkerPayload,
  type AppMarkerPayload,
  type RunJournalEntry,
  type RunOutcome,
  type TurnMetricPayload,
} from "./session-manager.js";
import { ExtensionLoader } from "./extensions/loader.js";
import type { ExtensionContext } from "./extensions/types.js";
import {
  shouldCompact,
  compact,
  type CompactionAnchorRemap,
  type CompactionContextSelection,
  type CompactionResult,
} from "./compaction/compactor.js";
import { restoreDisplayHistory, type TranscriptSource } from "./session-transcript.js";
import {
  sourceFingerprint as computeSourceFingerprint,
  visibleRetainedCount,
} from "./session-compaction.js";
import {
  discoverSkillsWithBlocked,
  type BlockedSkill,
  type Skill,
  type SkillDiscovery,
} from "./skills.js";
import { ensureAppDirs, getAppPaths, loadSavedSettings, projectScopeAllowed } from "../config.js";
import { liveGoalDirs } from "./goals-store.js";
import { trashFor } from "./trash.js";
import {
  buildSubAgentSystemPrompt,
  buildSystemPrompt,
  readKnowledgeIndex,
  type SystemPromptEnvironment,
  type UserAwayReason,
  TLDR_REMINDER,
} from "../system-prompt.js";
import {
  createSkillTool,
  createTools,
  type LspManager,
  type ProcessManager,
} from "../tools/index.js";
import { autoBackgroundedId } from "../tools/bash.js";
import { partitionToolsByTier } from "../tools/tool-tiers.js";
import type { BackgroundProcess } from "./process-manager.js";
import type { DebugManager } from "../tools/debug.js";
import type { BrowserManager } from "../tools/browser.js";
import {
  budgetGateTurn,
  buildProcessCompletionFollowUp,
  mergeCompletionGateFollowUps,
  newGateTurnBudget,
} from "./process-gate.js";
import { PLAN_SUBMISSION_NUDGE, shouldNudgePlanSubmission } from "./plan-submission-gate.js";
import {
  buildSubAgentCompletionFollowUp,
  type ChildModelPick,
  type SubAgentManager,
  type SubAgentSnapshot,
} from "./subagent-manager.js";
import { applyAsyncSubagentPolicy } from "./subagent-policy.js";
import { resolveStrictTools, type CodexShapeSetting } from "./codex-request-shape.js";
import { subAgentDescription } from "../tools/subagent.js";
import { getAllMcpServers, globalMcpPath, projectMcpPath, usesZaiMcpServers } from "./mcp/index.js";
import type { MCPElicitHandler } from "./mcp/index.js";
import type { MCPServerConfig } from "./mcp/types.js";
import {
  CONTEXT_LIMITS,
  resolveSessionContextLimits,
  type ContextLimits,
} from "./context-limits.js";
import {
  describeDropped,
  importForeignSession,
  type ImportForeignTranscriptResult,
} from "./foreign-session-import.js";
import { createSessionStatsTool } from "../tools/session-stats.js";
import {
  createDiagnoseCommand,
  isInternalDiagnosticsEnabled,
  SessionDiagnosticsRecorder,
} from "./internal-diagnostics.js";
import { CacheDiagnostics, type CacheUsageReport } from "./cache-diagnostics.js";
import { CacheWatch } from "./cache-watch.js";
import {
  assessCacheExpiry,
  CLAUDE_CODE_CACHE_TTL,
  resolveCacheTtl,
  type CacheExpiryStatus,
} from "./cache-expiry.js";
import {
  setEstimatorModel,
  calibrateEstimatorFromUsage,
  estimateConversationTokens,
} from "./compaction/token-estimator.js";
import { calculateActiveContextTokens } from "./compaction/active-context.js";
import { outputCapForRequest, resolveCompactionPolicy } from "./compaction/policy.js";
import {
  decidePlanStepCompaction,
  DEFAULT_CACHE_WRITE_READ_RATIO,
  PLAN_STEP_KEEP_TOKENS,
  type PlanStepCompactionDecision,
} from "./compaction/plan-step-policy.js";
import { extractPlanSteps, findCompletedMarkers } from "../utils/plan-steps.js";
import { readFileSync } from "node:fs";
import {
  pruneMinimumTokens,
  pruneStaleToolResults,
  shouldPruneToolResults,
  stablePrefixEnd,
} from "./compaction/tool-result-pruner.js";
import { discoverAgents, type AgentDefinition } from "./agents.js";
import { enhancePrompt, type EnhanceResult } from "../utils/prompt-enhancer.js";
import { writeCommitMessage, type CommitMessage } from "../utils/commit-message.js";
import { assistantText, renderTranscript } from "./claude-code/events.js";
import { ClaudeCodeLiveSession, systemPrompt } from "./claude-code/live-session.js";
import {
  CLAUDE_CODE_SEED_CHARS,
  CLAUDE_CODE_SESSION_KIND,
  claudeCodeResumeId,
  claudeCodeSessionEntryData,
  parseClaudeCodeSessionState,
  type ClaudeCodeSessionState,
} from "./claude-code/session-sync.js";
import {
  claudeCodeComplete,
  resolveClaudeCodeProcess,
  type ClaudeCodeProcess,
} from "./claude-code/complete.js";
import { detectLanguages, detectProjectStack, type LanguageId } from "./language-detector.js";
import { buildLoopBreakMessage } from "./loop-breaker.js";
import {
  buildRegroundingMessage,
  recordUserDecision,
  requestTextForRegrounding,
} from "./regrounding.js";
import {
  buildSemanticLoopJudgePrompt,
  buildSemanticLoopMessage,
  parseSemanticLoopVerdict,
  SEMANTIC_LOOP_JUDGE_TIMEOUT_MS,
  withJudgeTimeout,
} from "./semantic-loop-check.js";
import {
  buildEnvDeltaMessage,
  toldByNotes,
  buildKnowledgeUpdateMessage,
  buildLanguageUpdateMessage,
  buildPhonePromptNote,
} from "./env-delta.js";
import { buildUserShellContextText } from "./user-shell-context.js";
import { buildPlanStateMessage, samePlanState, type PlanPromptState } from "./plan-delta.js";
import { listProjectFiles, type ProjectFileList } from "./project-files.js";
import {
  wrapSteeringText,
  buildNotificationSteeringText,
  buildIdleWakeNotificationText,
  STEERING_PREFIX,
} from "./steering.js";
import { AgentNotificationQueue } from "./agent-notifications.js";
import { VerificationGate, VERIFICATION_STATE_KIND } from "./verification-gate.js";
import {
  CHECKOUT_RECORD_KIND,
  latestCheckoutRecord,
  type CheckoutRecord,
} from "./checkout-record.js";
import type { VerificationEvidence } from "./verification-evidence.js";

import { findUserSessionPrompt, getUserSessionPrompt } from "./session-preview.js";
import { normalizeMessageImages } from "./message-images.js";
import { loadStreamRules } from "./stream-rules.js";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import type { Stats } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  resolveSessionToolResultCharLimit,
  resolveSessionTurnToolResultCharLimit,
  hasUnresolvedToolCalls,
  resolveHomePath,
} from "./agent-session/helpers.js";
import { RunLoopMonitor } from "./agent-session/run-loop-monitor.js";
import { VerificationTracker } from "./agent-session/verification-tracker.js";
import { McpToolRegistry } from "./agent-session/mcp-tools.js";
import { TranscriptMarkers } from "./agent-session/transcript-markers.js";

/** Tools that change files in place: a preview rebuild waits until none is mid-call. */
const FILE_WRITE_TOOLS = new Set(["edit", "write", "ui_adopt"]);

// ── Paid models ────────────────────────────────────────────

/**
 * Reply for chat bridges (Telegram, agent home) that have no confirmation step.
 * Generic on purpose: every paid model (Claude fast mode, MiMo UltraSpeed) is
 * refused here, so the reason must not name one of them.
 */
export function paidModelRefusal(modelName: string): string {
  return `${modelName} spends real money, so it can't be switched to from chat. Switch to it in the GG Coder app or CLI, where you confirm it.`;
}

/**
 * Thrown by {@link AgentSession.switchModel} when the target model spends real
 * money and the caller didn't pass the user's explicit confirmation.
 */
export class PaidModelConfirmationError extends Error {
  readonly modelName: string;
  readonly detail: string;
  constructor(modelName: string, detail: string) {
    super(`${modelName} spends real money. ${detail} Confirm before switching to it.`);
    this.name = "PaidModelConfirmationError";
    this.modelName = modelName;
    this.detail = detail;
  }
}

// ── Options ────────────────────────────────────────────────

/** A chat attachment (image / video / other file) prepared for the model. The
 *  raw base64 `data` rides native blocks; `path` (when persisted to disk) lets
 *  the agent's tools open the file directly. */
/** What applying one MCP config change did in a session. */
export interface McpServerChange {
  name: string;
  removed: boolean;
  connected: boolean;
  toolCount: number;
  error?: string;
  requiresAuth?: boolean;
}

export interface SessionAttachment {
  kind: "image" | "video" | "file";
  mediaType: string;
  data: string;
  name: string;
  path?: string;
}

interface QueueOptions {
  // Keep validated context separate so queue edits cannot replace it or expose it as draft text.
  conversationContext?: { turns: ConversationTurn[]; text: string };
  answeredAsk?: boolean;
  next?: boolean;
  model?: string;
  confirmPaid?: boolean;
  fromPhone?: boolean;
  prAnswer?: PrAnswer;
  onDispatch?: () => void;
}

interface QueuedEntry extends QueueOptions {
  modelError?: string;
  id: string;
  text: string;
  attachments: SessionAttachment[];
}

export interface PromptRunOptions {
  fromPhone?: boolean;
  userHint?: Record<string, unknown>;
  /** Offer the model no tools for this prompt. */
  disableTools?: boolean;
  /** Hold reasoning effort at the plan-mode ceiling for this prompt. */
  capThinking?: boolean;
}

export const PROJECT_READER_TOOLS = ["read", "ls", "find", "grep"] as const;

export function isIssueConversation(id?: string): boolean {
  return !!id?.startsWith("github-issue-");
}

export interface AgentSessionOptions {
  investigationId?: string;
  provider: Provider;
  model: string;
  cwd: string;
  baseUrl?: string;
  /**
   * Who else works in the git checkout rooted at a path: other app windows, or
   * a worker's parent agent. Lets the bash tool refuse a branch switch that
   * would move them too (core/shared-checkout-guard.ts). Unset in a lone CLI.
   */
  getCheckoutSharers?: (root: string) => Promise<string | null>;
  /** Replaces the whole system prompt — nothing else is rendered. */
  systemPrompt?: string;
  /**
   * A sub-agent definition's body, COMPOSED with the standard scaffolding
   * (Tools, project context, return contract, Environment) instead of replacing
   * it — see `buildSubAgentSystemPrompt`.
   *
   * Prefer this over `systemPrompt` for delegated children: a bare replacement
   * leaves the child with no Tools section and no Environment facts, which is
   * precisely how a sub-agent ends up misusing tools it was never told it had.
   * Ignored when `systemPrompt` is set.
   */
  agentPrompt?: string;
  /** Whether `agentPrompt` composition includes project instruction files. Default `"project"`. */
  agentContext?: "project" | "none";
  /**
   * Who `agentPrompt` speaks to. `"subagent"` (default) appends the delegated
   * child's return contract; `"primary"` is a user-facing specialist (Motion)
   * that keeps the Tools/Environment scaffolding but answers the user directly.
   */
  agentRole?: "subagent" | "primary";
  /** Synchronous volatile prompt suffix, refreshed immediately before every run. */
  getSystemPromptTail?: () => string;
  sessionId?: string;
  continueRecent?: boolean;
  maxTokens?: number;
  maxTurns?: number;
  /**
   * How many times the turn budget may be extended when the agent is still
   * making progress. Defaults to the agent-loop default (2); sub-agents pass a
   * stricter cap because a child's extensions multiply against the parent's
   * own budget.
   */
  maxTurnExtensions?: number;
  thinkingLevel?: ThinkingLevel;
  /**
   * Whether Claude Code sessions return a readable summary of the model's
   * thinking ("summarized") or none ("omitted", Claude Code's default). For
   * hosts that show reasoning; GG Coder's own UI doesn't.
   */
  thinkingDisplay?: "summarized" | "omitted";
  signal?: AbortSignal;
  /** Prefix used for provider prompt-cache routing keys. */
  promptCacheKeyPrefix?: string;
  /**
   * Explicit prompt-cache routing key. When set, overrides the
   * `${promptCacheKeyPrefix}:${sessionId}` default so spawned sub-agents can
   * inherit a stable parent-scoped key — without this, each sub-agent process
   * generates a fresh sessionId and starts with a cold cache.
   */
  promptCacheKey?: string;
  /**
   * If true, this session does NOT create a `.jsonl` session file or persist
   * any messages. Used by subagent spawns (`--json` mode) so their transcripts
   * don't leak into `ggcoder continue` for the parent project. Subagent runs
   * are one-shot, NDJSON-streamed to the parent over stdout, and have no
   * resumable identity.
   */
  transient?: boolean;
  /** Pre-open the provider connection at session start / model switch / prewarm.
   *  Default: on, except transient sessions and under the test runner. */
  preconnect?: boolean;
  /**
   * Told when an agent loop starts (true) and when the outermost one ends
   * (false), however it ended. Nested loops (a template prompt inside a run)
   * don't repeat it. GG Goals uses it to tell other processes the goal is
   * being worked on (`core/goal-run-marker.ts`). A throwing listener is
   * ignored: it must never fail or wedge a run.
   */
  onRunActive?: (active: boolean) => void;
  /**
   * If true, `initialize()` returns WITHOUT waiting for MCP servers to connect —
   * the connection runs in the background and tools are appended when ready.
   * Hosts whose readiness is gated on `initialize()` (the gg-app sidecar, which
   * can't emit its listening handshake until init resolves) set this so a slow
   * or hanging stdio MCP server (e.g. a first-run `npx -y …` download) can't
   * delay the session from becoming usable. Default (false) keeps the CLI's
   * connect-before-ready behavior so MCP tools are present on the first turn.
   */
  backgroundMcpConnect?: boolean;
  /**
   * Handler for a server-initiated MCP `elicitation/create` — a request for user
   * input in the middle of a tool call. Hosts that can render a form (the
   * gg-app sidecar) supply this; without it the session declares no elicitation
   * capability and servers fall back to their no-input behavior.
   */
  onMcpElicit?: MCPElicitHandler;
  /**
   * If true, an over-context restored session is NOT compacted inline during
   * `loadExistingSession()` — the existing pre-run auto-compaction in
   * `runLoop()` handles it on the first prompt instead (with proper
   * compaction_start/_end events). The inline load compaction makes a summary
   * LLM call with a 30s timeout, and hosts whose readiness is gated on
   * `initialize()` (the gg-app sidecar: waitForReady blocks the whole webview)
   * would freeze the UI for that entire call. Default (false) keeps the
   * compact-on-load behavior for CLI resume/`ggcoder continue`.
   */
  deferLoadCompaction?: boolean;
  /**
   * Awaited before each API run sizes its context, so a host can correct the
   * model's registered limits first (a cold local model's are a guess).
   */
  prepareModel?: (modelId: string, signal?: AbortSignal) => Promise<void>;
  /**
   * Plan-mode callbacks. When provided, the `enter_plan`/`exit_plan` tools are
   * registered and the session manages plan-mode restrictions + system-prompt
   * rebuilds. Hosts (e.g. the gg-app sidecar) use these to surface plan-mode
   * UI. Omitted by callers that don't want plan mode (CLI wires its own).
   */
  onEnterPlan?: (reason?: string) => void | Promise<void>;
  /**
   * Built-in tools to keep in the core set instead of the deferred
   * tool_search catalog: for a specialist whose job is a deferred tool (GG
   * Goals orchestrates with spawn_agent and friends). Fixed for the session.
   */
  coreTools?: readonly string[];
  /**
   * Default provider/model for the workers this session spawns, when their
   * agent names no model of its own. Read at spawn time.
   */
  getChildModel?: () => ChildModelPick | undefined;
  /**
   * Extra environment for the workers this session spawns. `wrapTool` can't
   * reach them: they are processes of their own.
   */
  childEnv?: Readonly<Record<string, string>>;
  /**
   * Wrap each built-in tool once, at registration. Must keep the tool's name,
   * description and parameters (only `execute` may change), so the tool block
   * stays prompt-cache stable. Used by GG Goals to gate its own editing.
   */
  wrapTool?: (tool: AgentTool) => AgentTool;
  /**
   * Built-in tools this session never has, removed at registration (before
   * tiering) and left out of the system prompt's Tools section. Unlike
   * `allowedTools`, the rest of the tool set and its tiering are untouched.
   * Fixed for the session, so the cached tool block never changes. Used by
   * GG Goals, which never edits or runs anything itself.
   */
  withoutTools?: readonly string[];
  /**
   * A fixed team of sub-agents, replacing agent discovery (project, global
   * and bundled): the only agents spawn_agent and subagent can start. Used by
   * GG Goals, whose workers follow their own rules (goals-agent/goal-team.ts).
   */
  subAgents?: readonly AgentDefinition[];
  /**
   * Start every spawned child with this session's extra workspace roots too
   * (less the folder it works in), so it can read and change all of them.
   * GG Goals' workers work across all of a goal's attached folders.
   */
  shareRootsWithSubAgents?: boolean;
  /** The sub-agent a spawned child is when the spawn names none (one of `subAgents`). */
  defaultSubAgent?: string;
  onExitPlan?: (planPath: string) => Promise<ToolExecuteResult>;
  /**
   * If provided, the session's tool set is filtered to ONLY these tool names
   * after `createTools()` runs, and the system prompt's Tools section lists only
   * them. Used by read-only advisory sessions (e.g. the Ken mentor agent) to
   * register a safe subset — excluded mutating tools (write/edit/bash/…) are
   * never registered, so a hallucinated call can't change the repo. Default
   * (undefined) = all tools, preserving every existing caller's behavior.
   */
  allowedTools?: string[];
  /**
   * MCP server names whose tools are allowed in an allow-listed session. Only
   * meaningful alongside `allowedTools`. With it set, the session connects ONLY
   * these named MCP servers (not the full configured set) and every tool they
   * expose (`mcp__<server>__*`) passes the allow-list, so a read-only agent can
   * be handed one research server while still being barred from every mutating
   * tool. Empty/undefined → an allow-listed session skips
   * MCP entirely (its dynamic tool names could never match a fixed allow-list).
   */
  allowedMcpServers?: string[];
  /**
   * Force 1-h prompt-cache TTL + pre-warm regardless of the user's global
   * `speedProfile` setting. Bursty read-only advisory sessions (the Ken
   * mentor + autopilot reviewer) call the same static system prompt on a
   * schedule that routinely exceeds the default 5-min cache window — a
   * dropped cache there resends the whole cached prefix at full price right
   * when it matters most, independent of whatever the user picked for the
   * main build session. Default (undefined) = follow `speedProfile`.
   */
  forceLongCacheRetention?: boolean;
  /** Hidden persistent subagent workers omit the async orchestration tool suite. */
  subagentWorker?: boolean;
  /** Session storage root override. Chat agents use a dedicated namespace. */
  sessionRootDir?: string;
  /** Register GG Coder built-in/prompt/custom slash commands. Defaults to true. */
  coderSlashCommands?: boolean;
  /** Enable loop-break and re-grounding hooks. Defaults to true. */
  selfCorrectionHooks?: boolean;
  /** Override the semantic-loop judge LLM call (tests). Receives the finished
   *  prompt, returns the model's raw reply. Default: one-shot `stream()` call
   *  on the session's ACTIVE model. */
  semanticLoopJudge?: (prompt: string) => Promise<string>;
  /** Load project skills/agents and create local .gg directories. Defaults to true. */
  projectCustomization?: boolean;
  /**
   * Use exactly this skill set instead of discovering bundled/global/project
   * skills. A mode with a private skill bundle (Motion) passes its own list so
   * its skills stay invisible to every other mode, and vice versa.
   */
  skills?: readonly Skill[];
  /** Skills the caller's own discovery refused, shown alongside `skills`. */
  blockedSkills?: readonly BlockedSkill[];
  /** With `skills`: reread them for each new chat, so skills added since start show up. */
  reloadSkills?: () => Promise<SkillDiscovery>;
  /**
   * Background check of the project's lockfiles for packages flagged as
   * malware after install. Default on, except under vitest.
   */
  installedPackageWatch?: boolean;
  /** Delay before the first installed-package check (default 5 s). */
  installedPackageWatchDelayMs?: number;
  /** Options for the installed-package check (tests inject fetch/feed). */
  installedPackageCheck?: PackageCheckOptions;
  /**
   * Record refused packages in the project's instruction file (AGENTS.md /
   * CLAUDE.md) so later sessions know them. Default on for project sessions,
   * except under vitest.
   */
  blockedPackagesFile?: boolean;
  /**
   * Mode-specific defaults for prompt byte budgets. The user's `contextLimits`
   * setting still overrides these. Motion raises its skill-catalog budget
   * because its skill set is a fixed, bundled one (never untrusted files).
   */
  contextLimits?: Partial<ContextLimits>;
  /** Register global + bundled subagents without loading project customization. */
  globalSubagents?: boolean;
  /** Load GG Coder extensions. Defaults to true. */
  loadExtensions?: boolean;
  /** Inject GG Coder's model-specific subagent orchestration prompt. Defaults to true. */
  orchestrationPrompt?: boolean;
  /** Host-provided tools appended to this session only (for example, chat delegation). */
  additionalTools?: AgentTool[];
  /** Mode-owned completion policy; absent in Coder/chat/worker sessions. */
  completionReview?: CompletionReview;
  /** Remind the agent to submit its plan (exit_plan) when a run is about to
   *  stop still in plan mode. Desktop only: an unsubmitted plan there leaves
   *  nothing to review. See plan-submission-gate.ts. */
  planSubmissionGate?: boolean;
}

export {
  resolveSessionToolResultCharLimit,
  resolveSessionTurnToolResultCharLimit,
} from "./agent-session/helpers.js";

// ── State ──────────────────────────────────────────────────

export interface AgentSessionState {
  provider: Provider;
  model: string;
  cwd: string;
  sessionId: string;
  conversationId: string;
  sessionPath: string;
  sessionLabel?: string;
  messageCount: number;
  planMode: boolean;
  supportsVideo: boolean;
  /** accountId from the most recently resolved credentials, if any — lets
   *  callers compute the transport-specific context window (e.g. OpenAI Codex
   *  OAuth) without re-resolving credentials. */
  accountId?: string;
}

// ── Agent Session ──────────────────────────────────────────

/** True when the transcript holds a native (server-side) `web_search` call. */
export function historyUsesNativeWebSearch(messages: readonly Message[]): boolean {
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (part.type === "server_tool_call" && part.name === "web_search") return true;
      if (part.type === "raw") {
        const data = part.data as { type?: unknown; name?: unknown } | undefined;
        if (data?.type === "server_tool_use" && data.name === "web_search") return true;
      }
    }
  }
  return false;
}

const WEB_INTENT =
  /\b(?:web|internet|online|google|googling|website|look (?:it |this |that )?up|(?:latest|newest|current) (?:version|release|news|docs?|documentation)|release notes|news)\b/i;

/** Distinct security rows one run may add to the chat (and session file). */
const MAX_SECURITY_ROWS_PER_RUN = 20;

/** How long dispose waits for a post-turn compaction before aborting it. */
export const DISPOSE_COMPACTION_WAIT_MS = 2_500;
/** Grace after aborting it, for the compaction to unwind. */
const DISPOSE_COMPACTION_ABORT_GRACE_MS = 500;

/** Resolves true if `promise` settles within `ms`, else false. Never rejects. */
async function settleWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([
      promise.then(
        () => true,
        () => true,
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A chat row's target: first line, no control or bidi-override characters
 * (they could make a command look like another), at most 120 chars.
 */
export function securityRowTarget(raw: string): string {
  const first = (raw.slice(0, 1024).split(/\r?\n/, 1)[0] ?? "")
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
  return first.length > 120 ? `${first.slice(0, 119)}\u2026` : first;
}

/** Not the home folder or a filesystem root (those are never a project). */
export function isScannableProjectDir(dir: string, home: string = os.homedir()): boolean {
  const resolved = path.resolve(dir);
  if (path.parse(resolved).root === resolved) return false;
  const norm = (p: string): string => (process.platform === "win32" ? p.toLowerCase() : p);
  return !home || norm(path.resolve(home)) !== norm(resolved);
}

/**
 * Windows on the same project in this process share one in-flight scan
 * (session start and a feed update otherwise fire N identical scans).
 */
const inflightLockfileScans = new Map<
  string,
  Promise<{ stamp: LockfileStamp; found: InstalledThreat[] }>
>();

function sharedLockfileScan(
  cwd: string,
  options: PackageCheckOptions | undefined,
): Promise<{ stamp: LockfileStamp; found: InstalledThreat[] }> {
  const run = async (): Promise<{ stamp: LockfileStamp; found: InstalledThreat[] }> => {
    const stamp = await stampProjectLockfiles(cwd);
    const found = stamp.size === 0 ? [] : await scanProjectLockfiles(cwd, options);
    return { stamp, found };
  };
  // Test-specific check options are never shared.
  if (options) return run();
  const key = path.resolve(cwd);
  const existing = inflightLockfileScans.get(key);
  if (existing) return existing;
  const promise = run().finally(() => inflightLockfileScans.delete(key));
  inflightLockfileScans.set(key, promise);
  return promise;
}

export class AgentSession {
  readonly eventBus = new EventBus();
  readonly slashCommands = new SlashCommandRegistry();

  private settingsManager!: SettingsManager;
  private authStorage!: AuthStorage;
  private sessionManager!: SessionManager;
  private extensionLoader = new ExtensionLoader();

  private messages: Message[] = [];
  // Display-only transcript history (Ken turns, autopilot verdicts, app markers,
  // turn metrics). NEVER part of `messages` (GG Coder must not see them), but
  // persisted alongside the session and reloaded on resume.
  private readonly markers = new TranscriptMarkers(
    () => this.sessionManager,
    () => this.sessionPath,
  );
  private readonly cacheDiagnostics = new CacheDiagnostics();
  private readonly cacheWatch = new CacheWatch();
  /** Claude Code is sending this run's requests (no cache diagnostics report). */
  private claudeCodeRunActive = false;
  /** Internal-only (GG_INTERNAL): live per-session cost/reliability recorder.
   * Absent entirely in public builds — see core/internal-diagnostics.ts. */
  private diagnosticsRecorder?: SessionDiagnosticsRecorder;
  private tools: AgentTool[] = [];
  /** Rebuilds the read tool for a new model (video byte cap is baked in at
   *  creation). Called from switchModel so video-capable models get the
   *  read-tool's native-video path after a mid-session model change. */
  private rebuildReadTool: ((model: string) => AgentTool) | undefined;
  /** Forgets every file read; called whenever the conversation is replaced or
   *  rewound, so the model must re-read a file before changing it. */
  private clearReadTracker: (() => void) | undefined;
  private recordBashReads:
    | ((toolCalls: readonly ToolCall[], toolResults: readonly ToolResult[]) => Promise<void>)
    | undefined;
  private skills: Skill[] = [];
  /** Skills discovery refused to load (safety scan); shown to the user, named by the skill tool. */
  private blockedSkills: BlockedSkill[] = [];
  /** Rereads this session's skills; a new chat calls it. */
  private reloadSkills: (() => Promise<SkillDiscovery>) | undefined;
  /** Lockfile entries now known to be malware (background check), for the app/CLI to show. */
  private installedThreats: InstalledThreat[] = [];
  private installedWatchStop: (() => void) | undefined;
  private installedStamp: LockfileStamp | undefined;
  private installedScanRunning = false;
  private installedWatchStopped = false;
  /** rule\0target of the security rows already shown this run. */
  private securityRowsThisRun = new Set<string>();
  /** Project session (code mode): the only kind that writes the "don't install" list. */
  private projectSession = false;
  private cacheKeyLogged = false;
  // ── Self-correction hook state (mirrors the TUI's useAgentLoop refs) ──
  // Reset at the start of every run; observed from the event stream; read by
  // the loop-break (mid-loop) callback.
  private readonly loopMonitor = new RunLoopMonitor();
  private regroundingInjected = false;
  /**
   * The environment as the cached system prompt currently describes it.
   * Re-recorded on every prompt build, so a rebuild (e.g. `/add-dir`) needs no
   * delta; anything that changes WITHOUT one is caught by the hook below.
   */
  private renderedEnvironment: SystemPromptEnvironment = {};
  /** What the system prompt alone states, without later env-delta notes. */
  private promptedEnvironment: SystemPromptEnvironment = {};
  private userAway: UserAwayReason | undefined;
  private tldr = false;
  /** Project files as of the first prompt build (undefined until then). */
  private projectFiles: ProjectFileList | null | undefined;
  /** `git ls-files` started at the top of initialize(), overlapping the rest of setup. */
  private projectFilesPending?: Promise<ProjectFileList | null>;
  /** The knowledge index the model has been told (prompt or update note); undefined until the first build. */
  private knowledgeIndex: string | null | undefined;
  /** Wall-clock start of the current run; scopes the background-process gate. */
  private runStartedAt = 0;
  private progressDueAt = Infinity;
  /** Gate injections spent this run, capped by MAX_PROCESS_GATE_INJECTIONS. */
  private processGateInjected = 0;
  /** Plan-submission reminders spent this run (plan-submission-gate.ts). */
  private planSubmissionNudges = 0;
  /** Tool calls this run, so the pre-stop gates can tell acting from replying. */
  private runToolCalls = 0;
  /** Forced pre-stop turns this run (process-gate.ts budgetGateTurn). */
  private readonly gateTurns = newGateTurnBudget();
  /** Verification evidence: code edited this run, and what has proved it since.
   *  Passive tracking only — it feeds run status and autopilot, never a turn. */
  private readonly verificationGate = new VerificationGate();
  /** Host-observed evidence (edited files, in-flight and background checks) feeding the gate. */
  private readonly verificationTracker: VerificationTracker;
  /** Mirror of the last `hook_armed` value, so the event fires only on an edge. */
  private preFinalArmed = false;
  private compactionOccurred = false;
  /**
   * Re-grounding carry-over for post-turn compaction. `resetHookState` clears
   * `compactionOccurred` at run start — before the injection point — so a
   * background compaction that finished after the final response parks its
   * "re-ground next turn" signal here for pickup at the next run start.
   */
  private compactionArmedForNextRun = false;
  /** In-flight post-turn (background) compaction, if any. */
  private postTurnCompaction?: Promise<void>;
  /** Aborts the in-flight post-turn compaction (dispose caps its wait). */
  private postTurnCompactionAbort?: AbortController;
  private lastCompactionCompacted = false;
  private compactionRetryAfter = 0;
  /**
   * SoL-Pi plan-step compaction bookkeeping (see compaction/plan-step-policy.ts).
   * Step progress comes from `[DONE:n]` markers in assistant text — the same
   * contract the approved-plan UI tracks.
   */
  private planStepState = {
    planPath: undefined as string | undefined,
    scanIndex: 0,
    doneSteps: new Set<number>(),
    requestsInCompletedSteps: 0,
    requestsThisStep: 0,
    requests: 0,
    grownTokens: 0,
    lastContextTokens: 0,
    compactions: 0,
    writeCostBalance: 0,
    savingPerRequest: 0,
    requestsSinceLastCompaction: 0,
  };
  /** A restored oversized checkpoint must be canonicalized before its first prompt is persisted. */
  private deferredCompactionPending = false;
  /** Latest provider count, anchored to the assistant response it measured. */
  private providerContext: { usage: Usage; anchor: Message } | null = null;
  /** Where the last prune made history stable; becomes the cache anchor on the next step. */
  private pendingCacheAnchor: Message | null = null;
  /** The message currently carrying `cacheAnchor` (see applyPendingCacheAnchor). */
  private cacheAnchored: Message | null = null;
  /** See {@link toolDefinitionChars}. */
  private toolCharsCache: { count: number; chars: number } | null = null;
  private originalRequest = "";
  /** The user's own ask_user answers this run; they scope the pinned request. */
  private runUserDecisions: string[] = [];
  // Messages queued by the user while a run is in flight. Drained at the
  // mid-loop steering boundary (user steering wins over the hooks), mirroring
  // the TUI's getSteeringMessages. Each entry carries its own attachments so a
  // user can queue media (images/video/files) mid-run, not just plain text.
  // Each entry carries a stable id so a client can cancel one specific pending
  // message by identity. Index-based removal would race: the queue drains at
  // every turn boundary, so an index captured by the UI can point at a
  // different message (or past the end) by the time the cancel arrives.
  private userQueue: QueuedEntry[] = [];
  // Match the delivered object, not its text: a typed prompt may say the very same thing.
  private steeringAnswers = new WeakMap<Message, PrAnswer>();
  // Steering whose text the model already read in an ask_user result.
  private askAnswerSteering = new WeakSet<Message>();
  // Taken into the run but not yet in the transcript. Claude Code takes queued
  // messages at once but reads them at its next turn, so they still show as queued.
  private deliveringQueue: Array<{
    id: string;
    text: string;
    content: unknown;
    attachments: SessionAttachment[];
    prAnswer?: PrAnswer;
    conversationContext?: QueueOptions["conversationContext"];
  }> = [];
  private queueSeq = 0;
  /** Monotonic count of human-originated prompts; idle-wake budgets reset on it. */
  private humanPromptSeq = 0;
  /** Instant interrupt: the running loop's preempt listeners, fired on queueMessage. */
  private steeringListeners = new Set<() => void>();
  private processManager?: ProcessManager;
  private lspManager?: LspManager;
  private debugManager?: DebugManager;
  private browserManager?: BrowserManager;
  private subAgentManager?: SubAgentManager;
  /**
   * Out-of-band push notifications (finished children, background-process
   * progress). Producers enqueue; `getHookSteeringMessages` drains into the
   * live turn so the agent never has to spend a turn asking.
   */
  private readonly notifications = new AgentNotificationQueue();
  private managerAbortSignal?: AbortSignal;
  private readonly managerAbortHandler = () => {
    this.lspManager?.clearPendingDiagnostics();
    void this.subAgentManager?.interruptAll();
  };
  /** Set once the startup MCP connect settles; a config resync waits for it. */
  private mcpStartupDone = false;
  // Set first by dispose: a background MCP connect still resolving config must not start children after it.
  private disposed = false;
  /** mtimes of the mcp.json and settings files when they were last read. */
  private mcpConfigStamp: string | undefined;
  private readonly mcpChanges = new Map<string, Promise<McpServerChange | null>>();
  /** MCP client, deferred tool_search catalog and cached-stub reconcile state. */
  private readonly mcp = new McpToolRegistry(
    () => this.tools,
    () => this.contextLimits,
  );
  /** Resolved prompt-injection byte budgets (contextLimits setting). */
  private contextLimits: ContextLimits = CONTEXT_LIMITS;
  /**
   * Built-in tools held in the catalog instead of the live toolset. Their names
   * still render as one-line hints in the prompt's Tools section, so the model
   * can discover and promote them; a promoted name drops out of this list.
   */
  private deferredBuiltinToolNames: string[] = [];
  /** Deferred built-ins in tier order, fixed at session start. Sent as the
   * provider's on-demand catalog (see gg-ai `deferredTools`) so promoting one
   * loads it through the transcript and the cached tools block stays put. */
  private deferredToolCatalog: AgentTool[] = [];
  private provider: Provider;
  private model: string;
  private cwd: string;
  /** accountId from the most recently resolved credentials — cached so sync
   *  callers (e.g. the app-sidecar's context-window footer stat) can reflect
   *  transport-specific windows (e.g. OpenAI Codex OAuth's smaller window)
   *  without re-resolving credentials on every poll. */
  private lastAccountId?: string;
  /** The branch and checkout this conversation is on (core/checkout-record.ts). */
  private checkoutRecord: CheckoutRecord | null = null;
  private baseUrl?: string;
  private thinkingLevel?: ThinkingLevel;
  private readonly thinkingDisplay?: "summarized" | "omitted";
  private customSystemPrompt?: string;
  /** Sub-agent definition body composed into the standard prompt scaffolding. */
  private agentPrompt?: string;
  /** Stable prompt prefix retained separately from the volatile uncached tail. */
  private baseSystemPrompt = "";
  /** Plan state rendered into the cached system prompt. */
  private promptPlanState: PlanPromptState = { planMode: false, approvedPlanPath: undefined };
  /** Plan state the model has been told (prompt or appended notice). */
  private seenPlanState: PlanPromptState = { planMode: false, approvedPlanPath: undefined };
  /** Plan notice waiting for the next request, with the state it describes. */
  private pendingPlanNotice: { message: Message; state: PlanPromptState } | null = null;
  /** Latest plan notice appended — re-announced if compaction drops it. */
  private lastPlanNotice: Message | null = null;
  /**
   * Project languages whose verify commands are in the standard prompt.
   * Only ever grows within a session (same policy as the terminal UI): a
   * section disappearing mid-task would rewrite the cached prefix
   * for no benefit.
   */
  private activeLanguages = new Set<LanguageId>();
  /** Languages the model has already been given guidance for, via the system
   *  prompt or an appended language update. */
  private announcedLanguages = new Set<LanguageId>();
  /** Shared with the tool layer so plan-mode restrictions read live state. */
  private planModeRef = { current: false };
  /** Path of the approved plan currently being implemented, or undefined. When
   *  set, the system prompt carries the `[DONE:n]` progress contract so the
   *  model emits step-completion markers the UI's plan-progress widget reads. */
  private approvedPlanPath?: string;
  /** Extra workspace roots added with `/add-dir` (resolved, de-duplicated). */
  private additionalRoots: string[] = [];

  private sessionId = "";
  private checkpointGeneration = 0;
  /** Stable identity shared by compaction and approved-plan checkpoint files. */
  private conversationId = "";
  /** Original user-authored prompt, retained when internal messages replace history. */
  private sessionPreview = "";
  private sessionLabel?: string;
  /** Runtime conversation identity for provider transport headers. Transient
   *  children need one even though they intentionally have no persisted session. */
  private transportSessionId = crypto.randomUUID();
  private providerConnection = new ProviderConnection();
  private sessionPath = "";
  private sessionHeader?: SessionHeader;
  private lastPersistedIndex = 0;
  // Step-boundary flushes follow the loop's array even when compact() temporarily rebinds this.messages.
  private activeLoopMessages: Message[] | null = null;

  /**
   * Number of non-system messages guaranteed to be in the session file — the
   * anchor base for transcript markers (Ken turns, autopilot verdicts, app
   * markers). `this.messages` can run ahead of the file: the agent loop
   * appends assistant/tool/steering messages in place but they are only
   * persisted when the run SUCCEEDS, so after a failed run the in-memory list
   * carries an unpersisted tail. Markers anchored against that tail point past
   * their real position on resume — the row (notably an error) renders lower
   * in the transcript than it happened, bunching at the bottom, or gets
   * dropped as out-of-range. Anchoring to the persisted prefix keeps resume
   * placement 1:1 with where the row appeared live.
   */
  /** Commands the user ran themselves, held until their next message. */
  private pendingUserShell: Array<{ runId: string; text: string }> = [];
  /** MCP servers the user added or removed mid-session, not yet told to the model. */
  private pendingMcpNotices: string[] = [];

  private persistedTranscriptCount(): number {
    return this.messages.slice(0, this.lastPersistedIndex).filter((m) => m.role !== "system")
      .length;
  }
  /** Current leaf entry ID in the session DAG — used to chain parentIds for branching. */
  private currentLeafId: string | null = null;

  private opts: AgentSessionOptions;

  constructor(options: AgentSessionOptions) {
    if (options.investigationId) {
      if (!isIssueConversation(options.investigationId)) throw new Error("Invalid investigation");
      options = {
        ...options,
        allowedTools: [...PROJECT_READER_TOOLS],
        agentContext: "none",
        allowedMcpServers: [],
        additionalTools: [],
        skills: [],
        subAgents: [],
        projectCustomization: false,
        loadExtensions: false,
        coderSlashCommands: false,
        orchestrationPrompt: false,
        selfCorrectionHooks: false,
        maxTurns: 12,
        maxTurnExtensions: 0,
      };
    }
    this.opts = options;
    this.verificationTracker = new VerificationTracker(
      this.verificationGate,
      options.cwd,
      () => this.processManager?.list() ?? [],
    );
    this.provider = options.provider;
    this.model = options.model;
    this.cwd = options.cwd;
    this.baseUrl = options.baseUrl;
    this.thinkingLevel = options.thinkingLevel ?? getRequiredThinkingLevel(options.model);
    this.thinkingDisplay = options.thinkingDisplay;
    this.customSystemPrompt = options.systemPrompt;
    this.agentPrompt = options.agentPrompt;
  }

  /**
   * Derive the output-token cap for a model. Follows the active model's
   * `maxOutputTokens` so a session booted on a large-output model (e.g. Kimi's
   * 256K) doesn't carry that cap to a smaller one (e.g. Opus's 128K) after a
   * model switch — that mismatch surfaces from the provider as
   * `max_tokens: 262144 > 128000, which is the maximum allowed …`. An explicit
   * `maxTokens` override is honored but clamped to the model's ceiling. Read
   * live: a local model's ceiling changes once its real context is known.
   */
  private get maxTokens(): number {
    const modelInfo = getModel(this.model);
    if (this.opts.maxTokens) {
      return modelInfo
        ? Math.min(this.opts.maxTokens, modelInfo.maxOutputTokens)
        : this.opts.maxTokens;
    }
    return modelInfo?.maxOutputTokens ?? 16384;
  }

  private compactionSettings() {
    return {
      threshold: this.settingsManager.get("compactThreshold"),
      compactAtTokens: this.settingsManager.get("compactAtTokens"),
    };
  }

  private currentMedia() {
    return getModelMedia(
      this.model,
      this.lastAccountId,
      this.baseUrl ?? this.authStorage?.getStoredBaseUrl(this.provider),
    );
  }

  private compactionPolicy(accountId?: string, claudeCode = false) {
    const route = { provider: this.provider, accountId, claudeCode };
    const contextWindow = getContextWindow(this.model, route);
    const policy = resolveCompactionPolicy({
      ...route,
      ...this.compactionSettings(),
      model: this.model,
      contextWindow,
      approvedPlanPath: this.approvedPlanPath,
    });
    return { contextWindow, ...policy };
  }

  private requestMaxTokens(accountId?: string): number {
    return outputCapForRequest({
      provider: this.provider,
      model: this.model,
      maxTokens: this.maxTokens,
      ...this.compactionSettings(),
      accountId,
    });
  }

  async initialize(checkpoint?: Awaited<ReturnType<SessionManager["load"]>>): Promise<void> {
    // Set model for accurate token estimation
    setEstimatorModel(this.model);
    // The prompt's file list is a `git ls-files` (~30 ms on a mid-size repo)
    // that nothing before buildBasePrompt depends on: start it now so it runs
    // alongside settings/auth/skills/tools instead of after them.
    if (!this.customSystemPrompt && this.projectFiles === undefined) {
      this.projectFilesPending = listProjectFiles(this.cwd);
    }

    const paths = await ensureAppDirs();

    // Load settings & auth
    this.settingsManager = new SettingsManager(paths.settingsFile);
    await this.settingsManager.load();
    this.contextLimits = resolveSessionContextLimits(
      this.opts.contextLimits,
      this.settingsManager.get("contextLimits"),
    );

    this.authStorage = new AuthStorage(paths.authFile);
    await this.authStorage.load();
    this.lastAccountId = this.authStorage.getStoredAccountId(this.provider);

    // Session manager. Agent-specific roots keep chat and coder histories isolated.
    this.sessionManager = new SessionManager(this.opts.sessionRootDir ?? paths.sessionsDir);

    const projectCustomization = this.opts.projectCustomization !== false;
    // A real project folder: not Motion (own skills), not GG Goals (goal notes
    // folder, agentContext "none"), not chat (no project customization).
    this.projectSession =
      projectCustomization &&
      !this.opts.skills &&
      (this.opts.agentContext ?? "project") === "project";
    // A sub-agent worker never creates them: the session that owns the
    // project does. GG Goals' workers work in the user's attached folders,
    // which mustn't gain empty .gg folders as a side effect.
    if (projectCustomization && !this.opts.subagentWorker) {
      // Ensure project-local .gg directories exist.
      const localGGDir = path.join(this.cwd, ".gg");
      await fs.mkdir(path.join(localGGDir, "skills"), { recursive: true });
      await fs.mkdir(path.join(localGGDir, "commands"), { recursive: true });
      await fs.mkdir(path.join(localGGDir, "agents"), { recursive: true });
    }
    if (this.opts.skills) {
      this.skills = [...this.opts.skills];
      this.blockedSkills = [...(this.opts.blockedSkills ?? [])];
      this.reloadSkills = this.opts.reloadSkills;
    } else if (projectCustomization) {
      this.reloadSkills = () =>
        discoverSkillsWithBlocked({ globalSkillsDir: paths.skillsDir, projectDir: this.cwd });
      const discovery = await this.reloadSkills();
      this.skills = discovery.skills;
      this.blockedSkills = discovery.blocked;
      this.startInstalledPackageWatch();
    } else {
      this.skills = [];
    }

    // Discover agents and create tools (with sub-agent support). Chat sessions
    // can retain bundled workers without loading project/global customization.
    const agents = this.opts.subAgents
      ? [...this.opts.subAgents]
      : projectCustomization
        ? await discoverAgents({
            globalAgentsDir: paths.agentsDir,
            projectDir: this.cwd,
          })
        : this.opts.globalSubagents
          ? await discoverAgents({ globalAgentsDir: paths.agentsDir })
          : [];
    const {
      tools: builtInTools,
      processManager,
      rebuildReadTool,
      clearReadTracker,
      recordBashReads,
      lspManager,
      debugManager,
      browserManager,
      subAgentManager,
    } = await createTools(this.cwd, {
      agents,
      shareWorkspaceRoots: this.opts.shareRootsWithSubAgents,
      defaultSubAgent: this.opts.defaultSubAgent,
      skills: this.skills,
      blockedSkills: this.blockedSkills,
      contextLimits: this.contextLimits,
      provider: this.provider,
      model: this.model,
      lspDiagnostics: this.settingsManager.get("lspDiagnostics"),
      deferLspDiagnostics: true,
      getWriteGuardSettings: () => ({
        allowOutsideWorkspaceWrites: this.settingsManager.get("allowOutsideWorkspaceWrites"),
        additionalRoots: this.additionalRoots,
      }),
      getPackageCooldownDays: () => this.settingsManager.get("packageCooldownDays"),
      getBashPath: () => this.settingsManager.get("bashPath"),
      canReadTasks: this.isToolAllowed("task_output"),
      getCheckoutSharers: this.opts.getCheckoutSharers,
      getNetworkPolicy: () => ({
        mode: this.settingsManager.get("networkMode"),
        allow: this.settingsManager.get("networkAllow"),
      }),
      getSandboxPolicy: () => ({
        mode: this.settingsManager.get("sandboxMode"),
        // networkAllow always applies. Choosing "allowlist" is the user taking
        // over network policy, so the built-in developer defaults drop out and
        // only their hosts remain reachable.
        allowedDomains: this.settingsManager.get("networkAllow"),
        strictDomains: this.settingsManager.get("networkMode") === "allowlist",
        // Same source of truth as getWriteGuardSettings, so bash and the write
        // tool agree on which roots are writable.
        additionalRoots: this.additionalRoots,
        allowOutsideWorkspaceWrites: this.settingsManager.get("allowOutsideWorkspaceWrites"),
        allowUnixSockets: this.settingsManager.get("sandboxAllowUnixSockets"),
      }),
      getUseExternalGrep: () => this.settingsManager.get("grepUseRipgrep"),
      sideWebSearch: (request) => this.runSideWebSearch(request),
      authStorage: this.authStorage,
      onFileMutated: (filePath) => {
        const relative = path.relative(this.cwd, filePath) || path.basename(filePath);
        this.verificationTracker.recordFileMutated(relative);
      },
      onShellEdits: (files) =>
        this.verificationTracker.recordShellEdits(
          files.map((file) => path.relative(this.cwd, file) || path.basename(file)),
        ),
      // Lazy — sessionId/model/provider can change after createTools() runs, so
      // sub-agent spawns read the current parent state at execution time.
      getProvider: () => this.provider,
      getModel: () => this.model,
      getThinkingLevel: () => this.thinkingLevel,
      getBaseUrl: () => this.baseUrl,
      getCacheKey: () => this.getPromptCacheKey(),
      getMaxPerModel: () => this.settingsManager.get("subagentMaxPerModel"),
      getChildModel: this.opts.getChildModel,
      childEnv: this.opts.childEnv,
      // A persistent child is already the single allowed fan-out level. Blocking
      // `subagent` here created a timeout sandwich: the nested call could consume
      // the child's entire 10-minute turn budget, discarding all nested results.
      disableSubagents: !!this.opts.investigationId || this.opts.subagentWorker,
      onSubAgentState: (snapshot) => this.eventBus.emit("subagent_state", snapshot),
      notifications: this.notifications,
      getSessionPath: () => this.sessionPath || undefined,
      // Plan mode: only wired when the host supplies callbacks. The ref is
      // shared so bash/edit/write enforce read-only restrictions live.
      ...(this.opts.onEnterPlan || this.opts.onExitPlan
        ? {
            planModeRef: this.planModeRef,
            onEnterPlan: this.opts.onEnterPlan,
            onExitPlan: this.opts.onExitPlan,
          }
        : {}),
    });
    // Withheld names drop built-ins only: a host's own tool may take a withheld name (Play's Lead
    // has its own send_message in place of the sub-agent one).
    const without = new Set(this.opts.withoutTools ?? []);
    const tools = [
      ...builtInTools.filter((t) => !without.has(t.name)),
      ...(this.opts.additionalTools ?? []),
    ];
    // Internal-only tool, appended last so public sessions keep a
    // byte-identical tool block (prefix-cache stability).
    if (isInternalDiagnosticsEnabled()) {
      tools.push(createSessionStatsTool(() => this.diagnosticsRecorder));
    }
    // Apply the optional tool allow-list (read-only advisory sessions). Filtering
    // here means the excluded tools are never registered with the agent loop, so
    // a hallucinated call can't mutate the repo — and buildSystemPrompt below is
    // fed the same filtered names so the Tools section matches exactly.
    this.tools = this.opts.allowedTools ? tools.filter((t) => this.isToolAllowed(t.name)) : tools;
    // A host may wrap built-ins (GG Goals holds back its own editing once a
    // goal is underway). Same names and schemas, so the cached tool block and
    // the system prompt's Tools section are unchanged.
    if (this.opts.wrapTool) {
      const wrap = this.opts.wrapTool;
      this.tools = this.tools.map((t) => wrap(t));
    }
    // Both delegation tools carry the agent roster; when both survive the
    // allow-list, `subagent` points at `spawn_agent`'s copy instead.
    if (this.tools.some((t) => t.name === "spawn_agent")) {
      this.tools = this.tools.map((t) =>
        t.name === "subagent" ? { ...t, description: subAgentDescription(agents, true) } : t,
      );
    }
    // Tier the built-ins: rarely reached schemas move into the tool_search
    // catalog and cost one hint line each instead of a full parameter schema on
    // every request. Allow-listed sessions keep the eager path — their fixed
    // tool expectations predate the catalog, and tool_search isn't allow-listed.
    if (!this.opts.allowedTools && this.settingsManager.get("deferredBuiltinTools")) {
      // Wrap before partitioning: spawn_agent itself may be deferred, and the
      // catalog must hold the wrapped tool so a promoted spawn still loads
      // wait_agent.
      this.promoteFollowUpTools();
      const partition = partitionToolsByTier(this.tools);
      // A session can keep chosen built-ins in its core set (GG Goals
      // orchestrates, so its agent tools are always at hand). Fixed for the
      // session, so the cached tool block stays byte-stable.
      const keep = new Set(this.opts.coreTools ?? []);
      const deferred = partition.deferred.filter((t) => !keep.has(t.name));
      // Everything not deferred, in the original relative order.
      const core = keep.size > 0 ? this.tools.filter((t) => !deferred.includes(t)) : partition.core;
      if (deferred.length > 0) {
        // Append-only: `core` preserves the original relative order and
        // tool_search is pushed after it, so the serialized tool block that
        // sits inside the cached prefix stays byte-stable across turns.
        this.tools = core;
        this.deferredBuiltinToolNames = deferred.map((t) => t.name);
        this.deferredToolCatalog = [...deferred];
        this.mcp.addDeferred(deferred, { builtin: true });
      }
    }
    this.rebuildReadTool = rebuildReadTool;
    this.clearReadTracker = clearReadTracker;
    this.recordBashReads = recordBashReads;
    this.processManager = processManager;
    this.lspManager = lspManager;
    this.debugManager = debugManager;
    this.browserManager = browserManager;
    this.subAgentManager = subAgentManager;
    this.bindManagerCancellation(this.opts.signal);

    // Connect MCP servers. The connect attempt itself can block for up to the
    // per-server connect timeout (~30s) — a slow stdio server such as a
    // first-run `npx -y @playwright/mcp` download stalls here. When the host
    // gates its own readiness on initialize() (the gg-app sidecar can't emit
    // its listening handshake until this resolves), `backgroundMcpConnect`
    // moves the connect off the critical path so the session becomes usable
    // immediately and tools are appended whenever the servers come up.
    this.mcp.createManager({
      modernProtocol: this.settingsManager.get("mcpModernProtocol"),
      onElicit: this.opts.onMcpElicit,
    });
    if (this.opts.backgroundMcpConnect) {
      void this.connectMcpServers();
    } else {
      await this.connectMcpServers();
    }

    // Detect languages before the first render so the opening prompt already
    // carries their packs and only a genuinely new language needs an update.
    this.refreshActiveLanguages();
    const basePrompt = await this.buildBasePrompt(false, undefined);
    this.baseSystemPrompt = basePrompt;
    this.messages = [{ role: "system", content: this.withSystemPromptTail(basePrompt) }];

    // Load or create session. Transient sessions (subagent spawns) never
    // touch the session store — sessionPath stays empty and persistMessage
    // is a no-op so their transcripts can't pollute `ggcoder continue`.
    if (this.opts.transient) {
      this.lastPersistedIndex = this.messages.length;
    } else if (this.opts.sessionId) {
      // Desktop already read this checkpoint to choose the model before building the tools.
      if (checkpoint?.path === this.opts.sessionId) await this.restoreSession(checkpoint);
      else await this.loadExistingSession(this.opts.sessionId);
    } else if (this.opts.continueRecent) {
      const recentPath = await this.sessionManager.getMostRecent(this.cwd);
      if (recentPath) {
        await this.loadExistingSession(recentPath);
      } else {
        await this.createNewSession();
      }
    } else {
      await this.createNewSession();
    }
    if (this.sessionId) await this.subAgentManager?.hydrate(this.sessionId);

    // Maintenance is deliberately queued after initialization work and never
    // awaited, so retention/compression cannot delay sidecar or CLI readiness.
    if (!this.opts.transient) {
      const retentionDays = this.settingsManager.get("sessionRetentionDays");
      const sessionsRoot = this.opts.sessionRootDir ?? paths.sessionsDir;
      void liveGoalDirs(paths.agentDir)
        .then((keepCwds) =>
          this.sessionManager.runMaintenance({
            retentionDays,
            keepPaths: this.sessionPath ? [this.sessionPath] : [],
            keepCwds,
            trashDir: trashFor(paths.agentDir, sessionsRoot),
          }),
        )
        .then((metrics) => {
          if (metrics.deletedFiles > 0 || metrics.archivedFiles > 0 || metrics.failures > 0) {
            log("INFO", "session", "Session maintenance complete", {
              deletedFiles: String(metrics.deletedFiles),
              deletedMB: (metrics.deletedBytes / 1024 / 1024).toFixed(1),
              archivedFiles: String(metrics.archivedFiles),
              savedMB: (metrics.bytesSaved / 1024 / 1024).toFixed(1),
              failures: String(metrics.failures),
            });
          }
        })
        .catch((error) => {
          log("WARN", "session", "Session maintenance failed", {
            message: error instanceof Error ? error.message : String(error),
          });
        });
      void pruneClaudeCodeTranscriptsDaily(claudeCodeConfigDir());
    }
    // GG Coder owns its command registry. Other agents start with an isolated
    // empty registry and can register their own commands in their own file.
    if (this.opts.coderSlashCommands !== false) {
      const builtins = createBuiltinCommands();
      for (const cmd of builtins) this.slashCommands.register(cmd);

      // Internal-only diagnostics: recorder + /diagnose exist exclusively when
      // the internal flag is on. Public sessions never see either, so the
      // command list and prompt stay identical to a build without this code.
      if (isInternalDiagnosticsEnabled()) {
        this.diagnosticsRecorder = new SessionDiagnosticsRecorder({
          // Lazy: the session id is assigned at first prompt, not init.
          sessionId: () => this.sessionId,
          cwd: this.cwd,
          provider: this.provider,
          model: this.model,
        });
        this.diagnosticsRecorder.attach(this.eventBus);
        this.slashCommands.register(createDiagnoseCommand());
      }

      // Wire up /help to show all registered + prompt + custom commands.
      const helpCmd = this.slashCommands.get("help");
      if (helpCmd) {
        const registry = this.slashCommands;
        helpCmd.execute = async () => {
          const all = registry.getAll();
          const lines = all.map(
            (c) =>
              `  /${c.name}${c.aliases.length ? ` (${c.aliases.map((a) => "/" + a).join(", ")})` : ""} — ${c.description}`,
          );

          if (PROMPT_COMMANDS.length > 0) {
            lines.push("", "Prompt commands:");
            for (const cmd of PROMPT_COMMANDS) {
              lines.push(
                `  /${cmd.name}${cmd.aliases.length ? ` (${cmd.aliases.map((a) => "/" + a).join(", ")})` : ""} — ${cmd.description}`,
              );
            }
          }

          const customCmds = await this.loadCustomCommands();
          if (customCmds.length > 0) {
            lines.push("", "Custom commands:");
            for (const cmd of customCmds) lines.push(`  /${cmd.name} — ${cmd.description}`);
          }
          return "Available commands:\n" + lines.join("\n");
        };
      }
    }

    if (this.opts.loadExtensions !== false) {
      const extContext: ExtensionContext = {
        eventBus: this.eventBus,
        registerTool: (tool) => this.tools.push(tool),
        registerSlashCommand: (cmd) => this.slashCommands.register(cmd),
        cwd: this.cwd,
        settingsManager: this.settingsManager,
      };
      await this.extensionLoader.loadAll(paths.extensionsDir, extContext);
    }

    this.eventBus.emit("session_start", { sessionId: this.sessionId });
    this.preconnect();
  }

  /**
   * Whether a tool name is permitted for this session. With no `allowedTools`
   * everything passes (default behavior). Otherwise a tool is allowed when its
   * name is in `allowedTools`, OR it's an MCP tool (`mcp__<server>__<tool>`)
   * whose `<server>` is in `allowedMcpServers`. The MCP-prefix rule lets a
   * whitelisted research server expose all its tools
   * without hard-coding each one, while every other tool stays blocked.
   */
  private isToolAllowed(name: string): boolean {
    const allowed = this.opts.allowedTools;
    if (!allowed) return true;
    if (allowed.includes(name)) return true;
    const mcpWhitelist = this.opts.allowedMcpServers;
    if (mcpWhitelist && name.startsWith("mcp__")) {
      const server = name.slice("mcp__".length).split("__")[0];
      return mcpWhitelist.includes(server);
    }
    return false;
  }

  /**
   * The servers this session should have now, from provider defaults and the
   * mcp.json files; null when this session takes no MCP servers at all.
   */
  private async resolveMcpServers(fromDisk = false): Promise<MCPServerConfig[] | null> {
    // Allow-listed (read-only advisory) sessions enforce a fixed tool set by
    // name. An MCP server is only connected when its name is explicitly
    // whitelisted via `allowedMcpServers`. With no whitelist, skip
    // MCP entirely — dynamic `mcp__server__tool` names could never match a fixed
    // allow-list, and connecting would waste resources spawning stdio servers.
    const mcpWhitelist = this.opts.allowedMcpServers;
    if (this.opts.allowedTools && (!mcpWhitelist || mcpWhitelist.length === 0)) return null;
    let apiKey: string | undefined;
    if (usesZaiMcpServers(this.provider, this.model)) {
      try {
        const glmCreds = await this.authStorage.resolveCredentials("glm", {
          storageKeys: apiKeyStorageKeys("glm"),
        });
        apiKey = glmCreds.accessToken;
      } catch {
        // GLM not configured — skip Z.AI MCP servers
      }
    }
    // Stamped before reading, so an edit made during the read is seen next time.
    this.mcpConfigStamp = await this.readMcpConfigStamp();
    // A resync reads trust from disk: another window may have trusted this
    // project since, and the app's own live sync already reads it that way.
    const saved = fromDisk ? loadSavedSettings() : undefined;
    const allowProjectScope = saved
      ? projectScopeAllowed(saved.trustProjectMcpServers, saved.trustedProjects, this.cwd)
      : this.settingsManager.isProjectTrusted(this.cwd);
    const servers = await getAllMcpServers(this.provider, apiKey, this.cwd, {
      allowProjectScope,
    });
    // Whitelisted allow-listed session: connect ONLY the named servers, never
    // the user's full configured set (which could include mutating tools). The
    // whitelist only restricts in allow-list mode (the documented contract) so
    // a normal session is never affected by a stray allowedMcpServers.
    return this.opts.allowedTools && mcpWhitelist
      ? servers.filter((s) => mcpWhitelist.includes(s.name))
      : servers;
  }

  private async readMcpConfigStamp(): Promise<string> {
    const files = [globalMcpPath(), projectMcpPath(this.cwd), getAppPaths().settingsFile];
    const times = await Promise.all(
      files.map((file) =>
        fs.stat(file).then(
          (st) => `${st.mtimeMs}:${st.size}`,
          () => "-",
        ),
      ),
    );
    return times.join("|");
  }

  // Recheck trust and config before retrying even when no file was edited.
  private async syncMcpConfigIfChanged(): Promise<void> {
    // Never wait on the startup connect: a slow server must not hold up a message.
    if (!this.mcp.manager || !this.mcpStartupDone || this.disposed) return;
    const due = new Set(
      this.mcp
        .serverNames()
        .filter((name) => !this.mcpChanges.has(name) && this.mcp.retryDue(name)),
    );
    if (!due.size && (await this.readMcpConfigStamp()) === this.mcpConfigStamp) return;
    try {
      const servers = await this.resolveMcpServers(true);
      if (!servers) return;
      const wanted = new Map(servers.map((s) => [s.name, s]));
      const retries: MCPServerConfig[] = [];
      for (const name of new Set([...wanted.keys(), ...this.mcp.serverNames()])) {
        const config = wanted.get(name);
        if (config && this.mcp.serverState(name)?.config === JSON.stringify(config)) {
          if (due.has(name)) retries.push(config);
          continue;
        }
        await this.applyMcpServerChange(name, config);
      }
      // Let fast local handshakes make this prompt; slow ones deliver a live notice later.
      if (retries.length) {
        await settleWithin(Promise.all(retries.map((config) => this.retryMcpServer(config))), 250);
      }
    } catch (err) {
      log("WARN", "mcp", "MCP config resync failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Connect all configured MCP servers and append their tools to `this.tools`.
   * Resolves the GLM api key first (Z.AI's bundled servers need it). Never
   * throws — a failed connect is logged and skipped — so it is safe to either
   * `await` (CLI: tools ready before the first turn) or fire-and-forget
   * (sidecar: `backgroundMcpConnect`, so a slow stdio server can't stall
   * startup). Tools are pushed onto the live array the agent loop reads each
   * turn, so background-connected servers become available on the next prompt.
   */
  private async connectMcpServers(): Promise<void> {
    const mcpManager = this.mcp.manager;
    if (!mcpManager) return;
    try {
      const servers = await this.resolveMcpServers();
      if (!servers) return;
      // Seed the catalog from the on-disk cache BEFORE connecting. With
      // `backgroundMcpConnect` the first turns would otherwise run against an
      // empty catalog and tool_search would answer "the catalog is empty" for
      // capabilities that genuinely exist — a wrong answer, not a slow one.
      await this.seedMcpCatalogFromCache(servers);
      if (this.disposed) return;

      const results = await mcpManager.connectAllDetailed(servers);
      this.mcp.recordServers(servers, results);
      const connected = results.flatMap((r) => r.tools);
      // Defense-in-depth: even from a whitelisted server, only push tools that
      // pass the allow-list (no-op when there's no allow-list).
      const mcpTools = this.opts.allowedTools
        ? connected.filter((t) => this.isToolAllowed(t.name))
        : connected;
      this.addMcpTools(mcpTools);
      // Background connect resolves AFTER initialize() has already built the
      // system prompt (the default path awaits this before buildSystemPrompt,
      // so its prompt already lists the tools). Refresh messages[0] so the
      // model is also told about the MCP tools by name on its next turn —
      // mirrors the TUI's replaceSystemPrompt after connectInitialMcpTools.
      // Safe ordering: this method's first await yields before initialize()
      // sets `messages`, and connectAll (process spawn / network) always
      // resolves long after the local-only remainder of init has finished.
      if (this.opts.backgroundMcpConnect && mcpTools.length > 0) {
        await this.rebuildSystemPromptInPlace();
      }
      // Detect project-scope servers excluded because the repo isn't trusted,
      // so the host can offer a per-repo "Trust" button. Computed after the
      // connect so the blocked list reflects the same connect attempt.
    } catch (err) {
      log(
        "WARN",
        "mcp",
        `MCP initialization failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.mcpStartupDone = true;
    }
  }

  needsMcpRetry(name: string): boolean {
    return (
      !this.disposed && (this.mcpChanges.has(name) || this.mcp.serverState(name)?.ok === false)
    );
  }

  async retryMcpServer(config: MCPServerConfig): Promise<McpServerChange | null> {
    const { name } = config;
    const pending = this.mcpChanges.get(name);
    if (pending) return pending;
    const state = this.mcp.serverState(name);
    if (!state || state.ok || state.config !== JSON.stringify(config) || config.enabled === false) {
      return null;
    }
    return this.applyMcpServerChange(name, config);
  }

  /**
   * The user added, changed or removed one MCP server mid-session: connect,
   * reconnect or drop just that server, without a restart. `config` is its
   * current effective config, or undefined when it is gone (or not allowed).
   *
   * Append-only for the prompt cache: new tools go into the tool_search
   * catalog (or are appended when deferral is off), and the model learns about
   * the change from a hidden note with the next message, never from a
   * re-rendered system prompt. Returns null when nothing changed here.
   */
  async applyMcpServerChange(
    name: string,
    config: MCPServerConfig | undefined,
  ): Promise<McpServerChange | null> {
    // Serialize changes per server without making a slow retry block other servers.
    const previous = this.mcpChanges.get(name);
    const run = (previous ?? Promise.resolve())
      .catch(() => {})
      .then(() => this.applyMcpServerChangeNow(name, config));
    this.mcpChanges.set(name, run);
    try {
      return await run;
    } finally {
      if (this.mcpChanges.get(name) === run) this.mcpChanges.delete(name);
    }
  }

  private async applyMcpServerChangeNow(
    name: string,
    config: MCPServerConfig | undefined,
  ): Promise<McpServerChange | null> {
    const manager = this.mcp.manager;
    if (!manager || this.disposed) return null;
    const whitelist = this.opts.allowedMcpServers;
    if (this.opts.allowedTools && !whitelist?.includes(name)) return null;
    const wanted = config && config.enabled !== false ? config : undefined;
    const previous = this.mcp.serverState(name);
    // Same config still connected: nothing to do. Same config that failed
    // (e.g. before an OAuth sign-in) is retried.
    const unchanged = wanted && previous?.config === JSON.stringify(wanted);
    if (unchanged && previous?.ok) return null;
    if (!wanted && !previous) return null;

    if (previous) {
      this.mcp.removeServer(name, { keepConfig: !!unchanged });
      await manager.disconnect(name);
      if (this.disposed) return null;
    }
    if (!wanted) {
      this.pendingMcpNotices.push(
        `- MCP server "${name}" was removed by the user. Its mcp__${name}__* tools no longer work; don't call them.`,
      );
      log("INFO", "mcp", `Removed MCP server "${name}" mid-session`);
      return { name, removed: true, connected: false, toolCount: 0 };
    }

    const [result] = await manager.connectAllDetailed([wanted]);
    if (this.disposed) return null;
    const ok = result?.ok ?? false;
    this.mcp.recordServers([wanted], result ? [result] : [], unchanged);
    const tools = (result?.tools ?? []).filter(
      (t) => !this.opts.allowedTools || this.isToolAllowed(t.name),
    );
    this.addMcpTools(tools);
    if (ok) {
      const deferred = !this.opts.allowedTools && this.settingsManager.get("deferredMcpTools");
      const names = tools.map((t) => t.name);
      const shown = names.slice(0, 20).join(", ") + (names.length > 20 ? ", …" : "");
      this.pendingMcpNotices.push(
        `- MCP server "${name}" ${unchanged ? "reconnected" : "connected"} with ${tools.length} tool${tools.length === 1 ? "" : "s"}` +
          (names.length > 0 ? `: ${shown}.` : ".") +
          (deferred
            ? " Load them with tool_search (e.g. by capability or the server name) when they help."
            : " They are in your tool list now."),
      );
    }
    log("INFO", "mcp", `Applied MCP server "${name}" mid-session`, {
      ok: String(ok),
      tools: String(tools.length),
    });
    return {
      name,
      removed: false,
      connected: ok,
      toolCount: tools.length,
      ...(result?.error ? { error: result.error } : {}),
      ...(result?.requiresAuth ? { requiresAuth: true } : {}),
    };
  }

  private takeMcpNotice(): Message | null {
    if (this.pendingMcpNotices.length === 0) return null;
    const lines = this.pendingMcpNotices.splice(0);
    return {
      role: "user",
      provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
      content:
        "MCP update. Server availability changed during this session:\n" +
        lines.join("\n") +
        "\nTrust this over anything earlier that disagrees. Do not restate this note; just proceed.",
    };
  }

  /** Persist `cwd` as a trusted project for project-scope MCP. Called by the
   *  sidecar's `/mcp/add` handler when a user adds a project-scope server via
   *  the MCP modal — the explicit add is itself the trust signal. The next
   *  session load connects its `.gg/mcp.json` servers. */
  async trustProject(cwd: string): Promise<void> {
    await this.settingsManager.trustProject(cwd);
  }

  /**
   * Route freshly connected MCP tools: deferred into the tool_search catalog
   * (default — keeps ~8k tokens of schema out of every cache-miss turn) or
   * pushed eagerly when the user opted out.
   * Allow-listed sessions (Ken) always get the eager path — their fixed tool
   * expectations predate the catalog, and tool_search isn't allow-listed.
   */
  private addMcpTools(mcpTools: AgentTool[]): void {
    const defer = !this.opts.allowedTools && this.settingsManager.get("deferredMcpTools");
    this.mcp.addMcpTools(mcpTools, defer);
  }

  /**
   * Deferred follow-up tools whose need is certain once a trigger succeeds.
   * `wait_agent` follows nearly every `spawn_agent`, and loading it through
   * `tool_search` cost a whole turn (bench 41: ~6 s per fan-out). Likewise a
   * background `bash` is always followed by `task_output` (and sometimes
   * `task_send`/`task_stop`). Promote them as soon as the trigger succeeds: the
   * tool list grows exactly as it would after that `tool_search`, one turn
   * earlier, and sessions that never trigger keep the smaller prefix.
   * Call before tier partitioning so a deferred trigger is wrapped too.
   */
  private promoteFollowUpTools(): void {
    this.wrapToPromote("spawn_agent", ["wait_agent"]);
    this.wrapToPromote("bash", ["task_output", "task_send", "task_stop"], (result) => {
      const text = typeof result === "string" ? result : result.content;
      return (
        typeof text === "string" &&
        (text.startsWith("Background process started.\n") || autoBackgroundedId(text) !== undefined)
      );
    });
  }

  private nativeWebSearchOn(): boolean {
    if (this.opts.investigationId) return false;
    if (this.provider === "openai") {
      return (
        !!this.lastAccountId &&
        this.settingsManager.get("networkMode") === "off" &&
        !this.opts.withoutTools?.includes("web_search") &&
        this.tools.some((t) => t.name === "web_search")
      );
    }
    if (this.provider !== "anthropic") return true;
    // Anthropic search runs inside the client web_search tool as a side
    // request (runSideWebSearch): its result pages cost 11–20k cache-write
    // tokens each in the main context. A restored, branched or compacted conversation can already hold native
    // `web_search` blocks from when the tool was attached. Anthropic rejects
    // any request whose history references a server tool that is not declared
    // (400 "`server_tool_use` block references `web_search`…"), so the history
    // itself keeps native search on.
    return historyUsesNativeWebSearch(this.messages);
  }

  // Skip a discovery turn on explicit requests, without growing the prefix for ordinary chats.
  private attachWebSearchIfAsked(content: unknown): void {
    if (this.provider !== "anthropic" && !(this.provider === "openai" && this.lastAccountId))
      return;
    if (this.tools.some((t) => t.name === "web_search")) return;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map((part) =>
                part && typeof part === "object" && "text" in part ? String(part.text) : "",
              )
              .join(" ")
          : "";
    if (WEB_INTENT.test(text) || /\bweb_search\b/i.test(text))
      this.promoteDeferredBuiltin("web_search");
  }

  private async runSideWebSearch(request: SideSearchRequest): Promise<SideSearchResult | null> {
    if (this.provider === "openai") {
      return runChatGPTWebSearch(request, this.model, this.authStorage, this.baseUrl);
    }
    if (this.provider !== "anthropic") return null;
    const claudeCode = await this.claudeCodeProcess();
    if (claudeCode) return await runSideWebSearchViaClaudeCode(request, claudeCode);
    const creds = await this.authStorage.resolveCredentials("anthropic", {
      storageKeys: getAuthStorageKeys("anthropic", SIDE_SEARCH_MODEL),
    });
    return await runSideWebSearch(request, {
      apiKey: creds.accessToken,
      baseUrl: this.baseUrl ?? creds.baseUrl,
    });
  }

  // No creds = Claude subscription route; compact() then summarizes through Claude Code.
  private async maybeCompactPreRun(creds?: {
    accessToken: string;
    accountId?: string;
    baseUrl?: string;
  }): Promise<void> {
    if (this.settingsManager.get("autoCompact") && Date.now() >= this.compactionRetryAfter) {
      // A post-turn compaction may still be running in the background. Let it
      // settle first: it usually already compacted this history, so the
      // decision below turns into a no-op instead of duplicate work.
      if (this.postTurnCompaction) await this.postTurnCompaction;
      const policy = this.compactionPolicy(creds?.accountId, !creds);
      const { contextWindow } = policy;
      const activeTokens = this.idleActiveContextTokens();
      log("INFO", "compaction", "Pre-run compaction decision", {
        provider: this.provider,
        model: this.model,
        transport: this.compactionTransport(creds),
        contextWindow: String(contextWindow),
        activeTokens: activeTokens === undefined ? "estimated" : String(activeTokens),
        triggerLimit: String(policy.targetTokens),
      });
      if (
        shouldCompact(
          this.messages,
          contextWindow,
          policy.threshold,
          activeTokens,
          policy.targetTokens,
        )
      ) {
        await this.runAutomaticCompaction(creds, "Pre-run");
      }
    }
  }

  /** An automatic compaction between runs: arms re-grounding on success, else starts the cooldown. */
  private async runAutomaticCompaction(
    creds: { accessToken: string; accountId?: string; baseUrl?: string } | undefined,
    where: string,
  ): Promise<void> {
    try {
      await this.compact(creds, "automatic");
      if (this.lastCompactionCompacted) {
        this.markCompacted();
        this.compactionRetryAfter = 0;
      } else {
        this.compactionRetryAfter = Date.now() + 30_000;
      }
    } catch (error) {
      this.compactionRetryAfter = Date.now() + 30_000;
      if (isAbortError(error) || this.opts.signal?.aborted) throw error;
      log(
        "WARN",
        "compaction",
        `${where} compaction failed; cooling down for 30s: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Every run ends here, whatever its route or outcome: resync and persist what it appended. */
  private async finishRun(loopMessages: Message[]): Promise<void> {
    // A stopped run records unplaced messages without an event.
    this.settleDeliveredMessages(() => true);
    this.messages = loopMessages;
    // Backstop. Step-boundary flushes (checkpoint / turn_end) normally leave
    // nothing here, but this still catches messages appended after the last
    // checkpoint — an aborted final step, or a flush that failed mid-run.
    for (let i = this.lastPersistedIndex; i < this.messages.length; i++) {
      await this.persistTurnMessage(this.messages, i);
    }
    this.lastPersistedIndex = this.messages.length;
  }

  private compactionTransport(creds?: { accountId?: string }): string {
    if (!creds) return "claude_code";
    return usesOpenAICodexTransport({ provider: this.provider, accountId: creds.accountId })
      ? "codex_oauth"
      : "public_api";
  }

  /** One run on the Claude subscription route: Claude Code drives the loop with our prompt and tools. */
  private async runClaudeCodeLoop(
    process: ClaudeCodeProcess,
    options: PromptRunOptions,
  ): Promise<void> {
    let loopMessages = await this.prepareDynamicContext();
    let resume = claudeCodeResumeId(this.claudeCodeSession, loopMessages);
    // Claude Code fails a resume whose transcript is gone (retention pass, or
    // removed by hand); our history can seed a fresh session instead.
    if (
      resume &&
      !(await claudeCodeTranscriptExists(
        process.env.CLAUDE_CONFIG_DIR ?? claudeCodeConfigDir(),
        resume,
      ))
    ) {
      log("INFO", "claude-code", "Transcript missing; seeding a fresh session from history");
      resume = undefined;
    }
    // A fresh Claude Code session gets our history as text; summarize it first
    // when it would not fit.
    if (
      !resume &&
      renderTranscript(loopMessages, Number.MAX_SAFE_INTEGER).length > CLAUDE_CODE_SEED_CHARS
    ) {
      await this.runAutomaticCompaction(undefined, "Claude Code seed");
      loopMessages = await this.prepareDynamicContext();
    }
    let sessionId = resume;
    const title = this.getSessionPreview().trim().slice(0, 80);
    const thinking =
      this.planModeRef.current || options.capThinking
        ? clampThinkingForPlanMode(this.thinkingLevel)
        : this.thinkingLevel;
    const live = await this.claudeCodeLiveFor(process, loopMessages, resume, thinking, options);
    const generator = live.run(loopMessages, {
      provider: this.provider,
      model: this.model,
      tools: options.disableTools ? [] : this.tools,
      maxTurns: this.opts.maxTurns,
      thinking,
      signal: this.opts.signal,
      maxToolResultChars: resolveSessionToolResultCharLimit(this.model, this.provider, undefined),
      transformToolResult: flagUntrustedToolResult,
      ...(options.disableTools
        ? {}
        : { resolveTool: (name: string) => this.promoteDeferredBuiltin(name) }),
      getSteeringMessages: (context) => {
        // After the tool result the reminder can miss the final turn and get a reply of its own.
        if (!context?.toolRunning) return this.collectSteeringMessages(context);
        const reminder = this.takeProgressReminder();
        return reminder ? [reminder] : null;
      },
      steeringAlreadyRead: (message) => this.askAnswerSteering.has(message),
      onSteeringAvailable: (listener) => {
        this.steeringListeners.add(listener);
        return () => this.steeringListeners.delete(listener);
      },
      getFollowUpMessages: () => this.getHookFollowUpMessages(),
      claudeCode: {
        ...process,
        maxSeedChars: CLAUDE_CODE_SEED_CHARS,
        ...(this.thinkingDisplay ? { thinkingDisplay: this.thinkingDisplay } : {}),
        ...(resume ? { resume } : {}),
        ...(title ? { title } : {}),
        onSessionId: (id) => {
          sessionId = id;
        },
      },
    });

    this.activeLoopMessages = loopMessages;
    this.claudeCodeRunActive = true;
    try {
      for await (const event of generator) {
        await this.trackHookEvent(event);
        // Claude Code sends the requests, so the cache-diagnostics pass never
        // sees them; without a touch every idle chat read as an expired cache.
        if (event.type === "turn_end" && event.stopReason !== "error") {
          this.cacheDiagnostics.noteCacheTouch({
            at: Date.now(),
            provider: this.provider,
            model: this.model,
            policy: CLAUDE_CODE_CACHE_TTL,
          });
        }
        // Same line names as the public-API route, which logs them from the agent loop.
        if (event.type === "turn_end") {
          const cacheRead = event.usage.cacheRead ?? 0;
          const cacheWrite = event.usage.cacheWrite ?? 0;
          const promptTokens = event.usage.inputTokens + cacheRead + cacheWrite;
          log("INFO", "stream", "cache_health", {
            promptTokens,
            cacheRead,
            cacheWrite,
            ...(promptTokens > 0
              ? { ratio: Math.round((cacheRead / promptTokens) * 100) / 100 }
              : {}),
            ...(event.timing.ttftMs !== undefined ? { ttftMs: event.timing.ttftMs } : {}),
            providerDurationMs: event.timing.providerDurationMs,
            outputTokens: event.usage.outputTokens,
            provider: this.provider,
            model: this.model,
            transport: "claude_code",
          });
        } else if (event.type === "retry") {
          log("INFO", "stream", "retry", {
            reason: event.reason,
            attempt: event.attempt,
            maxAttempts: event.maxAttempts,
            delayMs: event.delayMs,
            transport: "claude_code",
          });
        }
        this.eventBus.forwardAgentEvent(event);
      }
    } finally {
      this.claudeCodeRunActive = false;
      // The SDK counts maxTurns per process, so a capped session runs one process per run.
      if (live !== this.claudeCodeLive?.session) live.close("one-shot");
      this.activeLoopMessages = null;
      await this.finishRun(loopMessages);
      if (sessionId) await this.recordClaudeCodeSession(sessionId);
    }
  }

  /**
   * The Claude Code process for this run: the chat's live one when it holds
   * exactly our history with the same settings, else a new one (the old one is
   * closed first, so a chat never keeps two).
   */
  private async claudeCodeLiveFor(
    process: ClaudeCodeProcess,
    messages: readonly Message[],
    resume: string | undefined,
    thinking: ThinkingLevel | undefined,
    options: PromptRunOptions,
  ): Promise<ClaudeCodeLiveSession> {
    const hash = (value: unknown) =>
      crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
    const key: Record<string, string> = {
      executable: process.executable,
      cwd: process.cwd,
      model: this.model,
      system: hash(systemPrompt(messages, undefined)),
      thinking: thinking ? "on" : "off",
      tools: options.disableTools ? "off" : "on",
    };
    // Per variable, so a restart log names what moved (names only, never values).
    for (const [name, value] of Object.entries(process.env)) {
      // The SDK writes this into the daemon's env on its first query(); it sets it for the child anyway.
      if (name !== "CLAUDE_AGENT_SDK_VERSION") key[`env:${name}`] = hash(value);
    }
    const current = this.claudeCodeLive;
    const changed = current
      ? [...new Set([...Object.keys(key), ...Object.keys(current.key)])].filter(
          (name) => current.key[name] !== key[name],
        )
      : [];
    if (
      current &&
      changed.length === 0 &&
      current.session.alive &&
      !current.session.busy &&
      resume !== undefined &&
      resume === current.session.sessionId &&
      (await current.session.setEffort(thinking))
    ) {
      return current.session;
    }
    this.closeClaudeCodeLive(
      changed.length > 0 ? `changed: ${changed.join(",")}` : "history or effort changed",
    );
    const session = new ClaudeCodeLiveSession();
    if (!this.opts.maxTurns) this.claudeCodeLive = { session, key };
    return session;
  }

  private closeClaudeCodeLive(reason: string): void {
    this.claudeCodeLive?.session.close(reason);
    this.claudeCodeLive = null;
  }

  private async recordClaudeCodeSession(sessionId: string): Promise<void> {
    const history = this.messages.filter((m) => m.role !== "system");
    const state = { sessionId, messageCount: history.length, anchor: history.at(-1) };
    this.claudeCodeSession = state;
    this.holdClaudeCodeTranscript();
    if (!this.sessionPath) return;
    await this.sessionManager.appendEntry(this.sessionPath, {
      type: "custom",
      kind: CLAUDE_CODE_SESSION_KIND,
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      data: claudeCodeSessionEntryData(state),
    });
  }

  /** Claude Code settings when this session runs on a Claude subscription, else null. */
  private claudeCodeProcess(): Promise<ClaudeCodeProcess | null> {
    return resolveClaudeCodeProcess(this.authStorage, this.provider, this.cwd);
  }

  /** Append a deferred built-in to the live tool list (append-only). */
  private promoteDeferredBuiltin(name: string): AgentTool | undefined {
    if (!this.deferredBuiltinToolNames.includes(name)) return undefined;
    const live = this.tools.find((t) => t.name === name);
    if (live) return live;
    const [tool] = this.mcp.promote([name]);
    if (tool) this.tools.push(tool);
    return tool;
  }

  // A restored conversation still calls the on-demand tools it used; Claude
  // Code refuses any name missing from the list this process gives it.
  private reloadUsedTools(messages: readonly Message[]): void {
    if (this.deferredBuiltinToolNames.length === 0) return;
    for (const message of messages) {
      if (message.role === "assistant" && Array.isArray(message.content)) {
        for (const part of message.content) {
          if (part.type === "tool_call") this.promoteDeferredBuiltin(part.name);
        }
      } else if (message.role === "tool") {
        for (const result of message.content) {
          for (const name of result.loadedTools ?? []) this.promoteDeferredBuiltin(name);
        }
      }
    }
  }

  private wrapToPromote(
    trigger: string,
    followUps: readonly string[],
    when: (result: ToolExecuteResult) => boolean = () => true,
  ): void {
    const index = this.tools.findIndex((t) => t.name === trigger);
    const tool = index >= 0 ? this.tools[index] : undefined;
    if (!tool) return;
    this.tools[index] = {
      ...tool,
      execute: async (args, context) => {
        const result = await tool.execute(args, context);
        if (when(result)) {
          const missing = followUps.filter((name) => !this.tools.some((t) => t.name === name));
          const promoted = missing.length > 0 ? this.mcp.promote(missing) : [];
          if (promoted.length > 0) {
            this.tools.push(...promoted);
            // The trigger's result is where the follow-ups load (cache-safe
            // transports load them in the transcript, not the tools block).
            const structured = typeof result === "string" ? { content: result } : result;
            return {
              ...structured,
              loadedTools: [...(structured.loadedTools ?? []), ...promoted.map((t) => t.name)],
            };
          }
        }
        return result;
      },
    };
  }

  /**
   * Publish cached tool definitions into the deferred catalog so `tool_search`
   * answers correctly on turn 1 (see {@link McpToolRegistry.seedFromCache}).
   */
  private async seedMcpCatalogFromCache(servers: MCPServerConfig[]): Promise<void> {
    if (!this.opts.backgroundMcpConnect) return;
    if (this.opts.allowedTools || !this.settingsManager.get("deferredMcpTools")) return;
    await this.mcp.seedFromCache(servers);
  }

  /**
   * Resolve a `/name [args]` input to the prompt template it expands into, or
   * null when it isn't a prompt-template command for THIS session (an ordinary
   * message, a registry/action command, or any slash input on a non-coder
   * agent). Shared by {@link prompt} and {@link willExpandPromptTemplate} so
   * callers can't drift from the expansion that actually happens.
   */
  private async resolveSlashInput(
    content: string,
  ): Promise<{ kind: "template"; fullPrompt: string } | { kind: "command" } | null> {
    const parsedInput = this.slashCommands.parse(content);
    const coderCommands = this.opts.coderSlashCommands !== false;
    // Non-coder agents only intercept commands registered in their own registry.
    // Unknown `/text` stays a normal conversational prompt.
    const parsed =
      parsedInput && (coderCommands || this.slashCommands.get(parsedInput.name))
        ? parsedInput
        : null;
    if (!parsed) return null;
    // GG Coder alone can resolve its prompt-template and project commands.
    const builtinPromptCmd = coderCommands ? getPromptCommand(parsed.name) : undefined;
    const customCmds = coderCommands ? await this.loadCustomCommands() : [];
    const customPromptCmd = !builtinPromptCmd
      ? customCmds.find((c) => c.name === parsed.name)
      : undefined;
    const promptText = builtinPromptCmd?.prompt ?? customPromptCmd?.prompt;
    // No template body — a registry/action command that runs and returns text
    // instead of becoming a user message.
    if (!promptText) return { kind: "command" };
    return {
      kind: "template",
      fullPrompt: expandPromptCommand(promptText, parsed.args),
    };
  }

  /**
   * Whether {@link prompt} would expand this input into a template body and
   * persist it as a user message. Hosts use it to record the typed `/name` for
   * transcript restore — gating on anything looser risks tagging an unrelated
   * message when the command turns out NOT to expand.
   */
  async willExpandPromptTemplate(content: string): Promise<boolean> {
    return (await this.resolveSlashInput(content))?.kind === "template";
  }

  /**
   * Process user input. Handles slash commands or runs agent loop.
   * `capThinking` holds reasoning effort at the plan-mode ceiling for this
   * prompt — for turns that must answer quickly from what is already known.
   */
  async prompt(
    content: string,
    provenance: MessageProvenance = {
      source: "human",
      kind: "prompt",
      visibility: "transcript",
    },
    options: PromptRunOptions = {},
  ): Promise<void> {
    this.prewarmController?.abort();
    if (provenance.source === "human") this.humanPromptSeq += 1;
    await this.settlePostTurnCompaction();
    await this.adoptDeferredCheckpointBeforePrompt();
    if (this.opts.investigationId && /^\s*[!/]/.test(content))
      throw new Error("Read-only investigation");
    const slash = await this.resolveSlashInput(content);
    if (slash?.kind === "template") {
      // Keep the invocation as the preview, not the expanded template sent to the model.
      if (provenance.source === "human" && !this.sessionPreview)
        this.sessionPreview = content.trim();
      const userMessage: Message = { role: "user", content: slash.fullPrompt, provenance };
      await this.announceNewLanguages();
      if (provenance.source === "human") await this.deliverUserShellContext();
      await this.appendPrompt(userMessage, options);
      await this.runLoop(options);
      return;
    }
    if (slash?.kind === "command") {
      const cmdContext = this.createSlashCommandContext();
      const result = await this.slashCommands.execute(content, cmdContext);
      if (result) {
        this.eventBus.emit("text_delta", { text: result + "\n" });
      }
      return;
    }

    // Push user message
    const userMessage: Message = { role: "user", content, provenance };
    await this.announceNewLanguages();
    if (provenance.source === "human") await this.deliverUserShellContext();
    await this.appendPrompt(userMessage, options);
    if (provenance.source === "human" && !options.disableTools)
      this.attachWebSearchIfAsked(content);

    await this.runLoop(options);
  }

  /**
   * Prompt with multimodal attachments (images / videos) alongside optional
   * text. Images and videos become native content blocks the model can see;
   * non-media files are surfaced as a text note with their saved path so the
   * agent can open them with its tools. Slash-command parsing is skipped —
   * attachments are always a direct conversational turn.
   */
  async promptWithAttachments(
    text: string,
    attachments: SessionAttachment[],
    options: PromptRunOptions = {},
  ): Promise<void> {
    this.prewarmController?.abort();
    this.humanPromptSeq += 1;
    await this.settlePostTurnCompaction();
    await this.adoptDeferredCheckpointBeforePrompt();
    const parts = this.buildAttachmentParts(text, attachments);
    if (parts.length === 0) return;
    if (!options.disableTools) this.attachWebSearchIfAsked(text);
    const userMessage: Message = {
      role: "user",
      content: parts,
      provenance: { source: "human", kind: "prompt", visibility: "transcript" },
    };
    await this.announceNewLanguages();
    await this.deliverUserShellContext();
    await this.appendPrompt(userMessage, options);
    await this.runLoop(options);
  }

  /** A typed reply's attachments as blocks for the question it answers (ask_user). */
  askReplyAttachmentParts(
    attachments: SessionAttachment[],
  ): Array<TextContent | ImageContent | VideoContent> {
    return this.buildAttachmentParts("", attachments);
  }

  /**
   * Build the native content blocks (text + image/video notes + file notes) for
   * a user message with attachments. Shared by {@link promptWithAttachments} and
   * the mid-run steering drain so queued media is delivered identically.
   */
  private buildAttachmentParts(
    text: string,
    attachments: SessionAttachment[],
  ): Array<TextContent | ImageContent | VideoContent> {
    const parts: Array<TextContent | ImageContent | VideoContent> = [];
    const fileNotes: string[] = [];
    const modelInfo = getModel(this.model);
    const media = this.currentMedia();
    // GLM only: GLM models have no native image input, but the GLM session is
    // the only one with the zai_vision MCP server connected (core/mcp/defaults.ts).
    // Point at the real tool instead of an inline image the provider layer would
    // blank into a placeholder. Every other provider keeps inline images.
    const glmImageHint = this.provider === "glm" && modelInfo?.supportsImages === false;
    for (const a of attachments) {
      if (a.kind === "image") {
        if (glmImageHint && a.path) {
          parts.push({
            type: "text",
            text:
              `[User attached an image saved at: ${a.path} — analyze it with the ` +
              `mcp__zai_vision__analyze_image tool (if that tool is not available yet, ` +
              `call tool_search with "analyze image" to unlock it first, then call it with image_source=${a.path})]`,
          });
        } else {
          parts.push({ type: "image", mediaType: a.mediaType, data: a.data });
          if (a.path) {
            parts.push({ type: "text", text: `[Image saved at ${a.path}]` });
          }
        }
      } else if (a.kind === "video") {
        // Mirror the CLI's buildUserContentWithAttachments: never send inline
        // VideoContent in the user message. Video-capable models (Kimi/Gemini/
        // MiniMax) watch video via the read tool, which auto-compresses to the
        // model's byte cap and delivers it in the provider's required shape.
        // Non-video models get a plain note so they know to use ffmpeg. The file
        // was already saved to disk by prepareAttachments in the sidecar.
        if (media.supportsVideo && a.path) {
          parts.push({
            type: "text",
            text:
              `The user attached a video at ${a.path}. You CAN watch it: call the read tool ` +
              `on this exact path now, then answer based on what you see. Do not say you ` +
              `cannot watch video — reading the file lets you analyze it.`,
          });
        } else if (a.path) {
          parts.push({
            type: "text",
            text:
              `[User attached a video file at ${a.path}. You cannot watch video directly; ` +
              `if needed, use ffmpeg to extract frames or audio.]`,
          });
        } else {
          parts.push({
            type: "text",
            text: `[User attached a video file but it could not be saved for analysis.]`,
          });
        }
      } else if (a.path) {
        fileNotes.push(`- ${a.name} (saved at ${a.path})`);
      } else {
        // Never drop a file silently: a file-only prompt would otherwise build no
        // parts and never run.
        parts.push({
          type: "text",
          text: `[User attached a file "${a.name}" but it could not be saved, so it can't be opened.]`,
        });
      }
    }
    const textParts: string[] = [];
    if (text.trim()) textParts.push(text.trim());
    if (fileNotes.length > 0) {
      // Without this the model unzips/greps documents through bash instead.
      const docHint = attachments.some(
        (a) => a.kind === "file" && a.path && /\.(pdf|epub)$/i.test(a.path),
      )
        ? "\nThe read tool opens PDF and EPUB files as text."
        : "";
      const hasAudio = attachments.some(
        (a) => a.kind === "file" && a.path && AUDIO_MEDIA_TYPES[path.extname(a.path).toLowerCase()],
      );
      const audioHint =
        hasAudio && media.supportsAudio
          ? "\nUse the read tool on the attached audio to listen to it directly."
          : hasAudio && modelInfo?.supportsAudio
            ? "\nThis connection cannot listen to audio directly. Use local tools if available."
            : "";
      textParts.push(
        `Attached files (inspect with your tools):\n${fileNotes.join("\n")}${docHint}${audioHint}`,
      );
    }
    if (textParts.length > 0) parts.unshift({ type: "text", text: textParts.join("\n\n") });
    return parts;
  }

  /**
   * Reset per-run self-correction hook state. Mirrors the TUI's run_start
   * resets so each run evaluates the hooks from a clean slate. `originalRequest`
   * is the verbatim user ask, pinned for post-compaction re-grounding.
   */
  private resetHookState(originalRequest: string): void {
    this.opts.completionReview?.begin(originalRequest);
    this.lspManager?.clearPendingDiagnostics();
    this.loopMonitor.reset();
    this.securityRowsThisRun.clear();
    this.verificationTracker.resetRun();
    this.regroundingInjected = false;
    this.runStartedAt = Date.now();
    this.progressDueAt = this.tools.some((tool) => tool.name === "update_progress")
      ? this.runStartedAt + 30_000
      : Infinity;
    this.processGateInjected = 0;
    this.planSubmissionNudges = 0;
    this.runToolCalls = 0;
    this.verificationGate.beginRun();
    const processes = new Set(this.processManager?.list().map((p) => p.id) ?? []);
    this.verificationTracker.pruneBackground(processes);
    this.compactionOccurred = false;
    // Post-turn compaction may have landed between runs — adopt its armed
    // signal so the re-grounding hook fires for this run exactly as it would
    // after a pre-run compaction.
    if (this.compactionArmedForNextRun) {
      this.compactionArmedForNextRun = false;
      this.compactionOccurred = true;
    }
    this.originalRequest = originalRequest;
    this.runUserDecisions = [];
  }

  /** The context was just summarized: arm a fresh re-ground note, even if one already ran this run. */
  private markCompacted(): void {
    this.compactionOccurred = true;
    this.regroundingInjected = false;
  }

  /**
   * Fold one agent event into the hook stat accumulators. Pure bookkeeping —
   * the same signals the TUI's useAgentLoop collects, so loop-break decisions
   * match across the CLI and the app.
   */
  private async trackHookEvent(event: AgentEvent): Promise<void> {
    if (this.opts.completionReview) {
      await this.opts.completionReview.track(event);
      if (event.type === "checkpoint") await this.persistCompletionReviewState();
    }
    switch (event.type) {
      case "text_delta":
        this.loopMonitor.recordText(event.text);
        break;
      case "tool_call_start": {
        if (event.name !== "update_progress") this.runToolCalls += 1;
        if (FILE_WRITE_TOOLS.has(event.name)) this.writingToolCalls.add(event.toolCallId);
        if (await this.verificationTracker.recordToolCallStart(event)) {
          await this.persistVerificationState();
        }
        break;
      }
      case "tool_call_end": {
        this.writingToolCalls.delete(event.toolCallId);
        const call = this.verificationTracker.getToolCall(event.toolCallId);
        const name = call?.name ?? "";
        const args = call?.args;
        const safetyRule = parseSafetyBlock(event.result);
        if (safetyRule) this.recordSafetyBlock(safetyRule, name, args, event.details);
        // A status report is not evidence that a failing or repeated action made progress.
        if (name === "update_progress") {
          if (!event.isError) this.progressDueAt = Date.now() + 60_000;
        } else {
          this.loopMonitor.recordToolEnd(name, args, event.result, event.isError);
        }
        if (name === "ask_user" && !event.isError) {
          this.runUserDecisions = recordUserDecision(this.runUserDecisions, event.result);
        }
        const verificationChanged = await this.verificationTracker.recordToolCallEnd(
          event,
          call,
          this.planModeRef.current,
        );
        if (verificationChanged) await this.persistVerificationState();
        // Tool results are what push the run over the review gate, and they all
        // land before the model writes its candidate final answer — so this is
        // the point where arming still beats the draft's first token.
        this.refreshHookArming();
        break;
      }
      case "turn_end":
        this.loopMonitor.recordTurn(event.turn);
        this.refreshHookArming();
        for (let index = this.messages.length - 1; index >= 0; index--) {
          const anchor = this.messages[index];
          if (anchor?.role === "assistant") {
            this.providerContext = { usage: { ...event.usage }, anchor };
            break;
          }
        }
        await this.persistTurnMetric(event);
        // The assistant message for this turn is now in the array.
        await this.flushPendingMessages();
        break;
      case "steering_message":
        this.settleDeliveredMessages((m) => m.content === event.content);
        break;
      case "checkpoint":
        // Tool results for this step are in the array and their side effects
        // already hit the filesystem. Flushing here is what makes a crash lose
        // at most the in-flight step instead of the entire turn.
        await this.creditBashReads();
        await this.flushPendingMessages();
        break;
    }
  }

  /** Drop delivered queued messages and announce the new queue depth. */
  private settleDeliveredMessages(delivered: (m: { content: unknown }) => boolean): void {
    const before = this.deliveringQueue.length;
    this.deliveringQueue = this.deliveringQueue.filter((m) => !delivered(m));
    if (this.deliveringQueue.length !== before) {
      this.eventBus.emit("queue_drained", { count: this.userQueue.length });
    }
  }

  /**
   * Count full-file `cat` output from the step that just finished as reads, so
   * an edit after `cat` does not cost a second read. Uses the step's results as
   * stored in the transcript (after per-turn trimming): only bytes the model
   * actually received count.
   */
  private async creditBashReads(): Promise<void> {
    if (!this.recordBashReads) return;
    const messages = this.activeLoopMessages ?? this.messages;
    const toolMessage = messages.at(-1);
    const assistant = messages.at(-2);
    if (toolMessage?.role !== "tool" || assistant?.role !== "assistant") return;
    if (typeof assistant.content === "string") return;
    const calls = assistant.content.filter((part): part is ToolCall => part.type === "tool_call");
    try {
      await this.recordBashReads(calls, toolMessage.content);
    } catch (err) {
      log("WARN", "agent-session", "Crediting bash reads failed", { error: String(err) });
    }
  }

  /**
   * Append every message added since the last flush to the session file.
   *
   * Safe to call mid-run: `agentLoop` mutates its message array in place, so
   * the slice from `lastPersistedIndex` is always exactly the new tail.
   * Transient sessions (subagent spawns) have no session file and
   * `persistMessage` no-ops for them.
   *
   * Persistence failures must never take down a live run — the post-loop flush
   * retries the same range.
   */
  private async flushPendingMessages(): Promise<void> {
    const messages = this.activeLoopMessages ?? this.messages;
    if (this.lastPersistedIndex >= messages.length) return;
    const target = messages.length;
    try {
      for (let i = this.lastPersistedIndex; i < target; i++) {
        await this.persistTurnMessage(messages, i, { strict: true });
        this.lastPersistedIndex = i + 1;
      }
    } catch (err) {
      log("WARN", "session", "Failed to flush messages at a step boundary", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Mid-loop steering hook: delivers pushed notifications and queued user
   * steering, fires the loop-breaker when the agent looks stuck, then
   * post-compaction re-grounding. At most one loop-break/re-grounding per run.
   * Mirrors the TUI's getSteeringMessages ordering.
   */
  private getHookSteeringMessages(context?: SteeringPollContext): Message[] | null {
    const steering = this.collectSteeringMessages(context);
    // Only piggyback on a turn that will run anyway. Never wake an idle or finishing agent.
    const reminder = context?.atStop ? null : this.takeProgressReminder();
    return reminder ? [...(steering ?? []), reminder] : steering;
  }

  private takeProgressReminder(): Message | null {
    if (this.runToolCalls === 0 || Date.now() < this.progressDueAt) return null;
    this.progressDueAt = Date.now() + 60_000;
    return {
      role: "user",
      content:
        "If work remains, call update_progress alongside your next tools. Report the latest confirmed result, current activity and next action. If nothing finished, omit done. Don't delay a final answer." +
        (this.tldr ? ` ${TLDR_REMINDER}` : ""),
      provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
    };
  }

  private collectSteeringMessages(context?: SteeringPollContext): Message[] | null {
    // Environment drift: settings can move the network allowlist mid-session,
    // and `/add-dir` can widen the workspace, with no prompt rebuild — leaving
    // the cached Environment section describing facts that are no longer real.
    // Correcting it by appending is ~30 tokens; re-rendering the prompt would
    // invalidate every cached byte from that section onward. Unconditional and
    // cheap: identical facts produce no message at all.
    //
    // This runs for a verbatim custom prompt TOO. Those sessions (Ken's) never
    // rebuild their prompt, so this note is the only channel that can tell them
    // a root was added — skipping it meant Ken could write into a folder it had
    // never been told about. The note states the facts outright rather than
    // referring to a section such a prompt does not have.
    const environmentDelta = buildEnvDeltaMessage(
      this.renderedEnvironment,
      this.promptEnvironment(),
    );
    // Plan mode toggled / plan approved mid-run: appended, never re-rendered.
    const planNotice = this.takePlanNotice();
    if (planNotice) {
      log("INFO", "session", "Injecting plan state update instead of rebuilding the prompt");
    }
    const mcpNotice = this.takeMcpNotice();
    const markEnvironmentTold = (): void => {
      if (!environmentDelta) return;
      // The model has now been told; only a further change re-triggers this.
      this.renderedEnvironment = this.promptEnvironment();
      log("INFO", "session", "Injecting an environment update the prompt is too stale to show");
    };

    // Push notifications: a child that finished or a background build that
    // exited is new *fact*, not a correction, and it is cheap (bounded to 1 KiB
    // per drain). Drained above the loop-break checks so the agent can act on
    // it in the very next turn instead of discovering it at the pre-stop
    // completion gate — but it never displaces user steering, which rides out
    // in the same batch when both are pending.
    const diagnosticText = this.lspManager?.drainDiagnostics(
      this.getVerificationProblem() !== null,
      { deferUnverified: true },
    );
    if (diagnosticText) this.eventBus.emit("diagnostics", { text: diagnosticText });
    this.refreshHookArming();
    const notified = this.notifications.drain();
    const notificationMessage: Message | null =
      notified.length > 0 || diagnosticText
        ? {
            role: "user",
            content: buildNotificationSteeringText([
              ...notified.map((entry) => entry.text),
              ...(diagnosticText ? [diagnosticText] : []),
            ]),
            provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
          }
        : null;
    if (notificationMessage) {
      log("INFO", "notifications", "Injecting pushed notifications", {
        count: String(notified.length),
        chars: String(notificationMessage.content.length),
      });
    }

    // User steering wins: drain any messages queued during this run first so the
    // agent sees them mid-loop instead of after it stops.
    const queued = this.takeSteerEntries();
    if (queued.length > 0) {
      // `queue_drained` fires when each lands in the transcript (its
      // steering_message event), not here, so clients drop the "queued" look
      // when the agent reads it, not minutes later at run end.
      // Frame each queued item as concurrent steering — without this wrapper
      // the model treats a mid-run message as a fresh request that supersedes
      // the original task and silently drops it. ONE message per queued item
      // (not merged): each persists as its own user message, so a resumed
      // session shows the same number of bubbles the live run did.
      const steeringMessages = queued.map((m): Message => {
        const provenance: MessageProvenance = {
          source: "human",
          kind: "steering",
          visibility: "transcript",
        };
        const text = m.text + (m.conversationContext?.text ?? "");
        if (m.attachments.length === 0) {
          return { role: "user", content: wrapSteeringText(text), provenance };
        }
        // Queued attachments ride the same native-block path as a non-queued
        // attachment prompt, prefixed with the steering framing.
        const parts: Array<TextContent | ImageContent | VideoContent> = [
          { type: "text", text: STEERING_PREFIX },
          ...this.buildAttachmentParts(text, m.attachments),
        ];
        return { role: "user", content: parts, provenance };
      });
      const delivery = steeringMessages.flatMap((message, index) => {
        const { id, text, attachments, answeredAsk, fromPhone, prAnswer, onDispatch } =
          queued[index]!;
        onDispatch?.();
        if (answeredAsk) this.askAnswerSteering.add(message);
        if (prAnswer) this.steeringAnswers.set(message, prAnswer);
        this.deliveringQueue.push({ id, text, content: message.content, attachments, prAnswer });
        return fromPhone ? [message, buildPhonePromptNote()] : [message];
      });
      const userShell = this.takeUserShellContext();
      markEnvironmentTold();
      return [
        ...(environmentDelta ? [environmentDelta] : []),
        ...(planNotice ? [planNotice] : []),
        ...(mcpNotice ? [mcpNotice] : []),
        ...(userShell ? [userShell] : []),
        ...delivery,
        ...(notificationMessage ? [notificationMessage] : []),
      ];
    }
    // A finished reply must not be restarted just to hear a setting change (a
    // second, unasked reply); the note waits for the next turn's first poll.
    const deferEnvironment = context?.atStop === true;
    if ((environmentDelta && !deferEnvironment) || planNotice || mcpNotice || notificationMessage) {
      markEnvironmentTold();
      return [
        ...(environmentDelta ? [environmentDelta] : []),
        ...(planNotice ? [planNotice] : []),
        ...(mcpNotice ? [mcpNotice] : []),
        ...(notificationMessage ? [notificationMessage] : []),
      ];
    }
    if (this.opts.selfCorrectionHooks === false) return null;
    // Legacy key: the user-facing switch for loop-break and re-grounding nudges.
    if (!this.settingsManager.get("idealReviewEnabled")) return null;
    // Deterministic stuck verdict, computed once and shared: the semantic
    // judge must not spend tokens on a burst the deterministic breaker is
    // about to correct itself.
    const deterministicDecision = this.loopMonitor.evaluateLoopBreak();
    this.maybeStartSemanticLoopCheck(deterministicDecision.shouldBreak);
    // Two-stage loop-breaker: stage 1 nudges; a FRESH detection after that
    // injects the harsher final stop-and-report prompt. Signals reset after
    // each injection so stage 2 only fires on new evidence.
    const stage = this.loopMonitor.takeLoopBreakStage(deterministicDecision);
    if (stage !== null) {
      log("INFO", "loop-break", "Injecting loop-break nudge", {
        stage: String(stage),
        reasons: deterministicDecision.reasons.join(", "),
      });
      this.eventBus.emit("hook", { kind: "loop_break" });
      return [buildLoopBreakMessage(deterministicDecision.reasons, stage === 2)];
    }
    // Semantic loop-break: an LLM verdict (started by maybeStartSemanticLoopCheck
    // on a suspicious-but-syntactically-quiet burst) is consumed here, exactly
    // once, with the deterministic breaker getting priority above. Fail-open:
    // no verdict or no-loop verdict injects nothing.
    const verdict = this.loopMonitor.takeSemanticVerdict();
    if (verdict) {
      log("INFO", "loop-break", "Injecting semantic loop-break steering", {
        reason: verdict.reason,
      });
      this.eventBus.emit("hook", { kind: "loop_break" });
      return [buildSemanticLoopMessage(verdict)];
    }
    if (!this.regroundingInjected && this.compactionOccurred) {
      this.regroundingInjected = true;
      this.eventBus.emit("hook", { kind: "regrounding" });
      return [buildRegroundingMessage(this.originalRequest, this.runUserDecisions)];
    }
    return null;
  }

  /** Fire the semantic loop judge when deterministic evidence is suspicious but
   *  the deterministic breaker stayed quiet — the syntactic blind spot where
   *  every retry differs slightly and the run still makes no progress.
   *  Fire-and-forget: the call runs while the next turn streams, and a finished
   *  verdict is consumed by the NEXT steering poll — never blocking a turn. */
  private maybeStartSemanticLoopCheck(deterministicBreak: boolean): void {
    const monitor = this.loopMonitor;
    if (!monitor.shouldRunSemanticCheck(deterministicBreak)) {
      return;
    }
    // resetHookState replaces the run state on every prompt. A late judge must
    // not publish a verdict or consume the next run's budget/cooldown.
    const runState = monitor.beginSemanticCheck();
    log("INFO", "loop-break", "Starting semantic loop judge", {
      turn: String(monitor.stats.turns),
      consecutiveFailures: String(monitor.consecutiveFailures),
      recentCalls: String(monitor.recentCalls.length),
    });
    void (async () => {
      try {
        const prompt = buildSemanticLoopJudgePrompt(monitor.recentCalls, this.originalRequest);
        const raw = await (this.opts.semanticLoopJudge?.(prompt) ??
          this.callSemanticLoopJudge(prompt));
        const verdict = parseSemanticLoopVerdict(raw);
        if (verdict?.loop) monitor.publishSemanticVerdict(runState, verdict);
      } catch (error) {
        // Fail open: judge errors never stop a run. Budget and cooldown are
        // still consumed in `finally` so a flaky judge cannot retry-loop.
        log("WARN", "loop-break", "Semantic loop judge failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        monitor.settleSemanticCheck(runState);
      }
    })();
  }

  /** Fresh image-only critique context, using the active transport and auth routing. */
  private async callCompletionReviewer(
    request: CompletionReviewRequest,
    signal: AbortSignal,
  ): Promise<CompletionReviewResponse> {
    const model = this.model;
    const provider = this.provider;
    const thinking = this.thinkingLevel;
    const configuredBaseUrl = this.baseUrl;
    if (getModel(model)?.supportsImages !== true)
      throw new Error("Active model has no confirmed image support");
    signal.throwIfAborted();
    try {
      const messages: Message[] = [
        { role: "system", content: request.instruction },
        { role: "user", content: [{ type: "text", text: request.context }, ...request.images] },
      ];
      const claudeCode = await this.claudeCodeProcess();
      if (claudeCode) {
        const response = await claudeCodeComplete({
          ...claudeCode,
          model,
          messages,
          thinking,
          signal,
        });
        const text = assistantText(response.message.content);
        if (text.length > 32_768) throw new Error("Review response exceeded its limit");
        return { text, model, provider, thinking };
      }
      const creds = await this.authStorage.resolveCredentials(provider, {
        storageKeys: this.currentAuthStorageKeys(),
      });
      const baseUrl = configuredBaseUrl ?? creds.baseUrl;
      const result = stream({
        provider,
        model,
        messages,
        maxTokens: 4000,
        thinking,
        apiKey: creds.accessToken,
        accountId: creds.accountId,
        baseUrl,
        signal,
        fetch: this.providerConnection.fetch,
        transportSessionId: this.sessionId || this.transportSessionId,
        supportsImages: true,
      });
      const response = await result.response;
      const content = response.message.content;
      const text =
        typeof content === "string"
          ? content
          : content
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("\n");
      if (text.length > 32_768) throw new Error("Review response exceeded its limit");
      return { text, model, provider, thinking };
    } catch {
      // Provider errors may contain transport details; never copy them to tools/artifacts.
      signal.throwIfAborted();
      throw new Error("Active model review unavailable or invalid; no verdict recorded");
    }
  }

  /** One-shot judge call on the session's ACTIVE model — deliberately not a
   *  cheaper routing: judging a model's own failure patterns with a weaker
   *  model swaps false negatives for false positives. */
  private async callSemanticLoopJudge(prompt: string): Promise<string> {
    const claudeCode = await this.claudeCodeProcess();
    if (claudeCode) {
      const response = await withJudgeTimeout(
        claudeCodeComplete({
          ...claudeCode,
          model: this.model,
          messages: [{ role: "user", content: prompt }],
          signal: this.opts.signal,
        }),
        SEMANTIC_LOOP_JUDGE_TIMEOUT_MS,
      );
      return assistantText(response.message.content);
    }
    const creds = await this.authStorage.resolveCredentials(this.provider, {
      storageKeys: this.currentAuthStorageKeys(),
    });
    const result = stream({
      provider: this.provider,
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      maxTokens: 500,
      fetch: this.providerConnection.fetch,
      apiKey: creds.accessToken,
      accountId: creds.accountId,
      baseUrl: this.baseUrl ?? creds.baseUrl,
      signal: this.opts.signal,
    });
    const response = await withJudgeTimeout(result.response, SEMANTIC_LOOP_JUDGE_TIMEOUT_MS);
    // Providers differ in reply shape: some return a bare string, others an
    // array of parts (glm-5.3 among them) — joining text parts covers both,
    // where the string-only branch silently dropped the whole verdict.
    const content = response.message.content;
    if (typeof content === "string") return content;
    return Array.isArray(content)
      ? content
          .filter((part): part is { type: "text"; text: string } => part.type === "text")
          .map((part) => part.text)
          .join("\n")
      : "";
  }

  /**
   * Turn-budget extension gate. The loop consults this instead of stopping
   * mid-task when it exhausts `maxTurns`. Grant ONLY on evidence of progress —
   * handing more turns to a spinning agent just buys it more tokens to spin
   * with — so reuse the same stuck signals that drive the loop-breaker.
   */
  private shouldExtendTurnBudget(ctx: {
    turn: number;
    maxTurns: number;
    extension: number;
  }): boolean {
    const refusals = this.loopMonitor.turnExtensionRefusals();

    const granted = refusals.length === 0;
    log(
      "INFO",
      "turn-budget",
      granted ? "Extending turn budget" : "Refusing turn-budget extension",
      {
        turn: String(ctx.turn),
        maxTurns: String(ctx.maxTurns),
        extension: String(ctx.extension),
        ...(granted ? {} : { reasons: refusals.join(", ") }),
      },
    );
    return granted;
  }

  /** Would a stop right now inject a pre-final follow-up? Only queued LSP
   *  diagnostics (real errors injected below) or a mode-owned completion
   *  review can, so clients hold the candidate answer only then. */
  private wouldInjectBeforeFinal(): boolean {
    if (this.opts.completionReview?.armed) return true;
    return this.lspManager?.hasQueuedDiagnostics() ?? false;
  }

  /** Broadcast pre-final hook arming on change. Both edges matter: armed=false
   *  after the hook fires is what lets a client stream the final answer live
   *  again. Callable before `initialize()`, when no manager exists yet. */
  private refreshHookArming(): void {
    const armed = this.wouldInjectBeforeFinal();
    if (armed === this.preFinalArmed) return;
    this.preFinalArmed = armed;
    this.eventBus.emit("hook_armed", { kind: "verification", armed });
  }

  /**
   * Pre-stop follow-ups: LSP errors, unread child agents and background
   * processes, and a mode-owned completion review. Verification evidence is
   * tracked passively for run status; it never forces another turn.
   */
  private async getHookFollowUpMessages(): Promise<Message[] | null> {
    const wanted = await this.collectHookFollowUps();
    const followUp = budgetGateTurn(wanted, this.gateTurns, this.runStartedAt, this.runToolCalls);
    if (wanted && !followUp)
      log(
        "WARN",
        "completion-gate",
        "Ending the run: the model answered the gates without acting",
        {
          turns: String(this.gateTurns.turns),
          idle: String(this.gateTurns.idleTurns),
        },
      );
    return followUp;
  }

  private async collectHookFollowUps(): Promise<Message[] | null> {
    // Exit notifications and task_output refer to the same host process record.
    // Do not force an extra polling tool/turn merely to acknowledge a known exit.
    const backgroundChanged = await this.verificationTracker.settleFinishedBackground();
    if (backgroundChanged) await this.persistVerificationState();
    // Edits return immediately; only the completion boundary waits for remaining
    // checks. Only real errors cost another turn: a timed-out or unavailable
    // server proves nothing either way, and run status already reports
    // unverified changes without making the model answer twice.
    await this.lspManager?.flushDiagnostics(this.opts.signal);
    if (this.opts.signal?.aborted) return null;
    const diagnosticText = this.lspManager?.drainDiagnostics(false);
    if (diagnosticText) this.eventBus.emit("diagnostics", { text: diagnosticText });
    this.refreshHookArming();
    const diagnosticMessages: Message[] = diagnosticText
      ? [
          {
            role: "user",
            content: buildNotificationSteeringText([diagnosticText]),
            provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
          },
        ]
      : [];
    const childCompletionFollowUp = buildSubAgentCompletionFollowUp(this.subAgentManager) ?? [];

    // Background processes started this run and never read block completion:
    // their progress/exit checkpoints only land on the steering path, which an
    // agent about to stop never reaches. Sent in the same follow-up as the
    // child-agent gate: one forced turn can collect both, where returning them
    // one per stop cost a separate model round-trip each.
    const processFollowUp =
      buildProcessCompletionFollowUp(
        (await this.processManager?.listForCompletion(this.runStartedAt)) ?? [],
        this.runStartedAt,
        this.processGateInjected,
      ) ?? [];
    if (processFollowUp.length > 0) {
      this.processGateInjected += 1;
      log("INFO", "process-gate", "Injecting background-process completion gate", {
        injected: String(this.processGateInjected),
      });
    }

    const gateMessages = mergeCompletionGateFollowUps(
      diagnosticMessages,
      childCompletionFollowUp,
      processFollowUp,
    );
    if (gateMessages) return gateMessages;

    await this.rerunRefusedCheck();

    if (
      shouldNudgePlanSubmission({
        enabled: this.opts.planSubmissionGate === true,
        planMode: this.planModeRef.current,
        aborted: this.opts.signal?.aborted === true,
        nudgesThisRun: this.planSubmissionNudges,
      })
    ) {
      this.planSubmissionNudges += 1;
      log("INFO", "plan-gate", "Run stopping in plan mode without a submitted plan; reminding");
      return [
        {
          role: "user",
          content: buildNotificationSteeringText([PLAN_SUBMISSION_NUDGE]),
          provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
        },
      ];
    }

    if (this.opts.completionReview) {
      const followUp = await this.opts.completionReview.followUp(
        (request, signal) => this.callCompletionReviewer(request, signal),
        this.opts.signal,
      );
      await this.persistCompletionReviewState();
      if (followUp) {
        this.eventBus.emit("hook", { kind: "ideal" });
        this.refreshHookArming();
        return [
          {
            role: "user",
            content: followUp,
            provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
          },
        ];
      }
      this.refreshHookArming();
    }
    return null;
  }

  /**
   * The model often runs its tests inside a longer command (`npm test 2>&1 |
   * tail; node -e '…'`) whose exit status belongs to a later part, so the
   * tests can pass without counting. When the turn would end unverified that
   * way, run that check once more on its own, through the same bash tool, and
   * record its real exit status. No model turn and nothing in the transcript:
   * only the run's verification status changes.
   */
  private async rerunRefusedCheck(): Promise<void> {
    if (this.planModeRef.current || this.opts.signal?.aborted) return;
    const check = this.verificationTracker.takeRefusedCheck();
    if (!check) return;
    const bash = this.tools.find((tool) => tool.name === "bash");
    // An explicit timeout stops a stuck run instead of moving it to the
    // background, which would leave a process for the next turn to collect.
    const params = bash?.parameters.safeParse({ command: check.command, timeout: 120_000 });
    if (!bash || !params?.success) return;
    const startedAt = Date.now();
    let passed = false;
    try {
      const result = await bash.execute(params.data, {
        signal: this.opts.signal ?? new AbortController().signal,
        toolCallId: `gg-recheck-${startedAt}`,
      });
      const text = typeof result === "string" ? result : result.content;
      passed = typeof text === "string" && /^Exit code:\s*0(?:\s|$)/.test(text.trim());
    } catch (error) {
      if (isAbortError(error) || this.opts.signal?.aborted) return;
      log("WARN", "verification", `Re-running a refused check failed: ${String(error)}`);
    }
    if (this.opts.signal?.aborted) return;
    this.verificationTracker.recordRefusedCheckRerun(check, passed);
    log("INFO", "verification", "Re-ran a check whose original exit status could not count", {
      passed: String(passed),
      durationMs: String(Date.now() - startedAt),
    });
    await this.persistVerificationState();
  }

  /** Wraps the real run: cancels an in-flight cache prewarm and tracks run
   *  activity / last real request time for {@link prewarm}. */
  private async runLoop(options: PromptRunOptions = {}): Promise<void> {
    this.prewarmController?.abort();
    this.runLoopDepth++;
    if (this.runLoopDepth === 1) this.notifyRunActive(true);
    try {
      await this.runLoopInner(options);
    } finally {
      this.runLoopDepth--;
      this.lastRealRequestAt = Date.now();
      if (this.runLoopDepth === 0) {
        // Undelivered preview news is about a run that has ended.
        this.notifications.clear("preview", "live");
        this.writingToolCalls.clear();
        this.notifyRunActive(false);
      }
    }
  }

  /** `opts.onRunActive`, never allowed to throw into the run. */
  private notifyRunActive(active: boolean): void {
    try {
      this.opts.onRunActive?.(active);
    } catch (err) {
      log("WARN", "session", "onRunActive listener threw", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /** Auto-compact if needed, run agent loop with auth retry, and persist messages. */
  private async runLoopInner(options: PromptRunOptions = {}): Promise<void> {
    await this.prepareSystemPromptForRequest();
    // One-shot cache-key marker per session so turn_end cacheRead numbers
    // in the log can be traced back to a specific routing namespace —
    // particularly useful when sub-agents inherit `parentKey:subagent`.
    if (!this.cacheKeyLogged) {
      this.cacheKeyLogged = true;
      log("INFO", "cache", "Session cache key", {
        provider: this.provider,
        model: this.model,
        key: this.getPromptCacheKey() ?? "(none)",
        transient: String(!!this.opts.transient),
      });
    }

    // Reset self-correction hook state for this run; pin the latest user message
    // as the verbatim original request for post-compaction re-grounding.
    // A status update that started an idle-wake run is not the user's request.
    const lastUser = [...this.messages]
      .reverse()
      .find((m) => m.role === "user" && m.provenance?.kind !== "notification");
    this.resetHookState(requestTextForRegrounding(lastUser));

    // Claude Code sends the initial input before polling steering.
    if (options.fromPhone) {
      const note = buildPhonePromptNote();
      this.messages.push(note);
      await this.persistMessage(note);
      this.lastPersistedIndex = this.messages.length;
    }

    // A Claude subscription only connects through Claude Code; compaction stays ours.
    const claudeCode = await this.claudeCodeProcess();
    let creds: { accessToken: string; accountId?: string; baseUrl?: string } | undefined;
    if (claudeCode) {
      await this.maybeCompactPreRun();
      await this.runClaudeCodeLoop(claudeCode, options);
    } else {
      const apiCreds = await this.runApiLoop(options);
      // An aborted run doesn't compact after the turn.
      if (!apiCreds) return;
      creds = apiCreds;
    }

    // Final response is delivered — compact in the background while the user
    // reads it, instead of charging the summarizer latency to their next
    // prompt. Detached by design; the pre-run path remains the backstop.
    this.maybeCompactPostTurn(creds);
  }

  /**
   * One run on the API route, with auth retries. Returns the credentials the
   * run ended on, or null when it was aborted.
   */
  private async runApiLoop(
    options: PromptRunOptions,
  ): Promise<{ accessToken: string; accountId?: string; baseUrl?: string } | null> {
    // Left the Claude subscription route (provider switch, sign-out).
    this.closeClaudeCodeLive("route changed");

    // Resolve OAuth credentials and run agent loop.
    // On 401, force-refresh the token and retry once — the provider may have
    // revoked the token server-side before the stored expiry (e.g. after a restart).
    let creds = await this.authStorage.resolveCredentials(this.provider, {
      storageKeys: this.currentAuthStorageKeys(),
    });
    // Cache for sync callers (see field doc) — kept in step with `creds`
    // through the 401 force-refresh retry below.
    this.lastAccountId = creds.accountId;
    // The access token most recently handed to the provider. Tracked separately
    // from `creds` because the per-turn resolver can rotate it mid-run, and the
    // 401 handler must name the token that was actually rejected.
    let lastResolvedAccessToken = creds.accessToken;

    try {
      await this.opts.prepareModel?.(this.model, this.opts.signal);
    } catch (err) {
      log("WARN", "session", "prepareModel failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    }

    if (this.opts.signal?.aborted) return null;

    // Auto-compact if needed. This must happen after credential resolution so
    // OpenAI OAuth/Codex sessions use the Codex product context window instead
    // of the public API model window.
    await this.maybeCompactPreRun(creds);

    const loopMessages = await this.prepareDynamicContext();
    // Re-read every run so rule-file edits apply on the next turn; a few small files.
    const streamRules = await loadStreamRules(this.cwd);

    const runAgentLoop = async (apiKey: string, accountId?: string) => {
      lastResolvedAccessToken = apiKey;
      const modelInfo = getModel(this.model);
      const effectiveBaseUrl = this.baseUrl ?? creds.baseUrl;
      const generator = agentLoop(loopMessages, {
        providerConnection: this.providerConnection,
        ...(streamRules.length > 0 ? { streamRules: { rules: streamRules } } : {}),
        provider: this.provider,
        model: this.model,
        tools: options.disableTools ? [] : this.tools,
        ...(options.disableTools ? {} : { deferredTools: this.deferredToolCatalog }),
        webSearch: options.disableTools ? false : () => this.nativeWebSearchOn(),
        maxTokens: this.requestMaxTokens(accountId),
        maxTurns: this.opts.maxTurns,
        maxTurnExtensions: this.opts.maxTurnExtensions,
        // Plan mode caps effort at medium (Codex `plan_mode_reasoning_effort`
        // preset): read-only exploration doesn't need xhigh/max reasoning, and
        // deep-reasoning models left at the ceiling burn enormous thinking
        // budgets re-deriving context they cannot act on. A capped prompt
        // (a sub-agent's timed answer) gets the same ceiling for the same reason.
        thinking:
          this.planModeRef.current || options.capThinking
            ? clampThinkingForPlanMode(this.thinkingLevel)
            : this.thinkingLevel,
        ...(modelInfo?.thinkingLevels ? { thinkingLevels: modelInfo.thinkingLevels } : {}),
        apiKey,
        // Per-turn credential resolution. A run can span many minutes; if any
        // process sharing auth.json refreshes this grant meanwhile, the token
        // captured above is invalidated server-side and every remaining turn
        // would fail with an authentication error until the user restarted.
        // Static API keys resolve to the same value, so this is a no-op for them.
        resolveCredentials: async () => {
          const live = await this.authStorage.resolveCredentials(this.provider, {
            storageKeys: this.currentAuthStorageKeys(),
          });
          creds = live;
          this.lastAccountId = live.accountId;
          lastResolvedAccessToken = live.accessToken;
          return {
            apiKey: live.accessToken,
            ...(live.accountId !== undefined ? { accountId: live.accountId } : {}),
          };
        },
        baseUrl: effectiveBaseUrl,
        signal: this.opts.signal,
        accountId,
        transportSessionId: this.sessionId || this.transportSessionId,
        // speedProfile "optimized": 1-h cache TTL (survives turns >5 min apart)
        // + pre-warm before the first turn. "baseline": current 5-min default.
        cacheRetention: this.isSpeedOptimized() ? "long" : "short",
        promptCacheKey: this.getPromptCacheKey(),
        strictTools: resolveStrictTools(this.codexShapeSetting("codexStrictTools"), this.provider),
        onContextPrepared: (context) => {
          const report = this.cacheDiagnostics.prepare(context, {
            provider: this.provider,
            model: this.model,
            at: Date.now(),
            cacheRetention: this.isSpeedOptimized() ? "long" : "short",
            route: { baseUrl: effectiveBaseUrl, accountId: this.lastAccountId },
            settings: {
              thinking:
                this.planModeRef.current || options.capThinking
                  ? clampThinkingForPlanMode(this.thinkingLevel)
                  : this.thinkingLevel,
              webSearch: !options.disableTools && this.nativeWebSearchOn(),
              supportsImages: modelInfo?.supportsImages,
              promptCacheKey: this.getPromptCacheKey(),
            },
          });
          // "Context cache outcome" (persistTurnMetric) repeats this whole report
          // with usage attached, so only log the prepared report on its own when
          // it carries a cache-relevant change or risk worth seeing pre-response.
          if (report.changes.length > 0 || report.thinkingPrefixRiskBlocks > 0) {
            log("INFO", "cache", "Prepared context", {
              sessionId: this.sessionId || this.transportSessionId,
              data: JSON.stringify(report),
            });
          }
          if (report.thinkingPrefixRiskBlocks > 0) {
            log("WARN", "cache", "Possible signed-thinking prefix mismatch; not server verified", {
              sessionId: this.sessionId || this.transportSessionId,
              blocks: String(report.thinkingPrefixRiskBlocks),
            });
          }
        },
        supportsImages: modelInfo?.supportsImages,
        supportsVideo: getModelMedia(this.model, accountId, effectiveBaseUrl).supportsVideo,
        // Codex caps each tool output at 10K tokens. Other transports retain the
        // generic 30%-of-context allowance used before this provider policy.
        maxToolResultChars: resolveSessionToolResultCharLimit(this.model, this.provider, accountId),
        // Aggregate per-turn budget across parallel tool results (fan-out guard).
        maxTurnToolResultChars: resolveSessionTurnToolResultCharLimit(
          this.model,
          this.provider,
          accountId,
        ),
        // Warn when web/MCP output contains instruction-like text (see injection-detect.ts).
        transformToolResult: flagUntrustedToolResult,
        // A deferred built-in called by its advertised name runs directly
        // instead of costing a turn on "Unknown tool" then tool_search.
        ...(options.disableTools
          ? {}
          : { resolveTool: (name: string) => this.promoteDeferredBuiltin(name) }),
        // Self-correction hooks (same as the TUI): loop-break + re-grounding are
        // polled mid-loop; the ideal review is polled when the agent would stop.
        getSteeringMessages: (context) => this.getHookSteeringMessages(context),
        onSteeringAvailable: (listener) => {
          this.steeringListeners.add(listener);
          return () => this.steeringListeners.delete(listener);
        },
        getFollowUpMessages: () => this.getHookFollowUpMessages(),
        onTurnBudgetExhausted: (ctx) => this.shouldExtendTurnBudget(ctx),
        // Check authoritative provider usage before every model/tool step.
        // Forced overflow recovery bypasses settings and cooldown; proactive
        // checks honor both and estimate only messages unseen by the provider.
        transformContext: async (messages, transformOpts) => {
          if (transformOpts.usage) {
            const anchorIndex = messages.length - transformOpts.pendingMessages.length - 1;
            const anchor = messages[anchorIndex];
            if (anchor?.role === "assistant") {
              this.providerContext = { usage: { ...transformOpts.usage }, anchor };
              // Feed the authoritative usage back into the token estimator so
              // char-based estimates track this session's real tokenizer. The
              // provider's count includes the tool definitions sent with the
              // request, so their characters must be counted too — without
              // them a short history reads as ~2 chars/token and drags the
              // shared ratio down for every session in the process.
              calibrateEstimatorFromUsage(
                messages.slice(0, anchorIndex),
                transformOpts.usage,
                options.disableTools ? 0 : this.toolDefinitionChars(),
              );
            }
          }

          const force = transformOpts.force === true;
          if (!force) {
            if (!this.settingsManager.get("autoCompact")) return messages;

            const route = { provider: this.provider, accountId: creds.accountId };
            const codex = usesOpenAICodexTransport(route);
            const policy = this.compactionPolicy(creds.accountId);
            const { contextWindow } = policy;
            // Provider usage when there is some, else an estimate of the history.
            const measureActiveTokens = (): number => {
              let usage = transformOpts.usage;
              let pendingMessages = transformOpts.pendingMessages;
              if (!usage && this.providerContext) {
                const anchorIndex = messages.lastIndexOf(this.providerContext.anchor);
                if (anchorIndex >= 0) {
                  usage = this.providerContext.usage;
                  pendingMessages = messages.slice(anchorIndex + 1);
                } else {
                  this.providerContext = null;
                }
              }
              return calculateActiveContextTokens(messages, { usage, pendingMessages });
            };
            let activeTokens = measureActiveTokens();

            // Leave Codex history intact; other routes move the cache anchor one request after pruning.
            const freedTokens =
              codex || this.applyPendingCacheAnchor(messages)
                ? 0
                : this.pruneToolOutputsIfDue(messages, activeTokens, policy.targetTokens);
            // The measured size counted the pruned content, so take the freed
            // tokens off it. Never swap the provider's count for a
            // whole-history estimate here: that estimate rides a shared
            // chars-per-token ratio, and it once read a 234K-token MiMo context
            // (23% of 1M) as ~400K and compacted it against a 340K trigger.
            activeTokens = Math.max(0, activeTokens - freedTokens);

            if (Date.now() < this.compactionRetryAfter) return messages;
            // An approved plan runs as ONE run, so step boundaries are only
            // visible here, between model steps — not after the run ends.
            const planStep = codex
              ? undefined
              : this.observePlanStepProgress(messages, contextWindow, activeTokens);
            // The decision line carries the outcome (compact=) next to its inputs.
            const overLimit = shouldCompact(
              messages,
              contextWindow,
              policy.threshold,
              activeTokens,
              policy.targetTokens,
            );
            log("INFO", "compaction", "In-flight compaction decision", {
              provider: this.provider,
              model: this.model,
              transport: this.compactionTransport(creds),
              contextWindow: String(contextWindow),
              activeTokens: String(activeTokens),
              triggerLimit: String(policy.targetTokens),
              compact: String(overLimit || Boolean(planStep?.compact)),
              ...(planStep ? { planStep: `${planStep.compact} (${planStep.reason})` } : {}),
            });
            if (!overLimit && !planStep?.compact) return messages;
          }

          // compact() operates on this.messages, while an earlier transform may
          // have replaced the loop's in-flight array. Rebind before every attempt
          // so the current tool results are included in the summary.
          this.messages = messages;
          try {
            // Steering lands after the step checkpoint. Save it before a summary can replace it.
            await this.flushPendingMessages();
            if (this.lastPersistedIndex < messages.length)
              throw new Error("Could not save the pending messages before compaction.");
            await this.compact(
              {
                accessToken: creds.accessToken,
                accountId: creds.accountId,
                baseUrl: this.baseUrl ?? creds.baseUrl,
              },
              force ? "forced" : "automatic",
            );
          } catch (error) {
            this.messages = messages;
            this.compactionRetryAfter = Date.now() + 30_000;
            if (force || isAbortError(error) || this.opts.signal?.aborted) throw error;
            log(
              "WARN",
              "compaction",
              `In-flight compaction failed; cooling down for 30s: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
            return messages;
          }

          if (!this.lastCompactionCompacted) {
            this.messages = messages;
            this.compactionRetryAfter = Date.now() + 30_000;
            return messages;
          }

          this.compactionRetryAfter = 0;
          this.markCompacted();
          // The loop copies the result into its own array. Keep live history on that array.
          const compacted = this.messages;
          this.messages = messages;
          return compacted;
        },
      });

      this.activeLoopMessages = loopMessages;
      try {
        let transportError: Error | undefined;
        for await (const event of generator as AsyncIterable<AgentEvent>) {
          await this.trackHookEvent(event);
          // Drain through agent_done, then let the caller report the rejection once.
          if (event.type === "error" && isTerminalTransportError(event.error)) {
            transportError = event.error;
            continue;
          }
          this.eventBus.forwardAgentEvent(event);
        }
        if (transportError) throw transportError;
      } finally {
        this.activeLoopMessages = null;
        this.settleDeliveredMessages(() => true);
        // Keep the loop's final history even on failure or abort.
        this.messages = loopMessages;
      }
    };

    const clearInvalidStaticApiKey = async (error: unknown): Promise<boolean> => {
      if (!(error instanceof ProviderError) || error.statusCode !== 401) return false;
      if (!(await this.authStorage.isStaticApiKey(this.provider))) return false;

      // Clear whichever key actually resolved (the request may have used a
      // fallback key, not the model's first preference).
      const badKey =
        (await this.authStorage.pickStorageKey(this.currentAuthStorageKeys())) ??
        this.currentAuthStorageKeys()[0]!;
      const cleared = await this.authStorage.clearRejectedApiKey(badKey);
      log(
        "WARN",
        "auth",
        `Got 401 for ${this.provider} (${badKey}) — ` +
          (cleared ? "API key is invalid or revoked" : "key rejected, kept on file"),
      );
      return true;
    };

    try {
      await runAgentLoop(creds.accessToken, creds.accountId);
    } catch (err) {
      // Abort errors are expected (user cancellation) — don't retry or re-throw
      if (isAbortError(err) || this.opts.signal?.aborted) {
        return null;
      }
      // The ChatGPT plan ran out of usage (hard usage-limit stop, or an HTTP 402
      // billing stop). If the user ALSO configured an OpenAI API key, mark the
      // plan usage-exhausted (honoring a stated reset time when present) and
      // retry this turn on the key — the plan stays preferred and resumes once
      // the mark lapses. A generic 429 is deliberately excluded: it may be a
      // transient rate limit and must not silently switch the user to a billed key.
      //
      // An account or workspace that isn't eligible for plan use is refused with
      // a 403; that means "the plan cannot serve this", so it counts too.
      //
      // Guarded on the plan route actually being in use: if the API key was
      // already active, the same error means BOTH are out and must surface.
      const dualAuth = dualAuthProvider(this.provider);
      const onSubscriptionEndpoint = this.provider === "openai" && Boolean(creds.accountId);
      const tierRefusal =
        this.provider === "openai" &&
        err instanceof ProviderError &&
        err.statusCode === 403 &&
        /ChatGPT plan use isn't available/.test(err.message);
      const oauthIsOut =
        isUsageLimitError(err) ||
        (err instanceof ProviderError && err.statusCode === 402) ||
        tierRefusal;
      if (
        dualAuth &&
        !this.baseUrl &&
        onSubscriptionEndpoint &&
        oauthIsOut &&
        (await this.authStorage.hasCredentials(dualAuth.provider))
      ) {
        const resetsAt = err instanceof ProviderError ? err.resetsAt : undefined;
        await this.authStorage.markUsageExhausted(dualAuth.oauthKey, resetsAt);
        log(
          "WARN",
          "auth",
          `${dualAuth.oauthLabel} usage limit reached — retrying this turn on the ${dualAuth.apiKeyLabel}`,
          { resetsAt: resetsAt !== undefined ? String(resetsAt) : "unknown" },
        );
        creds = await this.authStorage.resolveCredentials(this.provider, {
          storageKeys: this.currentAuthStorageKeys(),
        });
        this.lastAccountId = creds.accountId;
        // The runAgentLoop closure re-reads `creds`, so the retry runs on the
        // API key without the plan's account.
        try {
          await runAgentLoop(creds.accessToken, creds.accountId);
        } catch (fallbackErr) {
          // The fallback is inside this catch branch, so its errors do not pass
          // through the outer 401 handler. Clear a rejected API key explicitly
          // before surfacing the error and prompting the user to log in again.
          await clearInvalidStaticApiKey(fallbackErr);
          throw fallbackErr;
        }
      } else if (
        err instanceof ProviderError &&
        err.statusCode === 401 &&
        !this.baseUrl &&
        (await this.authStorage.relocateRegionalApiKey(this.currentAuthStorageKeys()))
      ) {
        // The key was valid all along, just sent to another region's cluster.
        creds = await this.authStorage.resolveCredentials(this.provider, {
          storageKeys: this.currentAuthStorageKeys(),
        });
        this.lastAccountId = creds.accountId;
        try {
          await runAgentLoop(creds.accessToken, creds.accountId);
        } catch (retryErr) {
          await clearInvalidStaticApiKey(retryErr);
          throw retryErr;
        }
      } else if (err instanceof ProviderError && err.statusCode === 401) {
        // Static API-key providers (GLM, Moonshot API key, etc.) have no refresh
        // mechanism — retrying with the same key is pointless. Clear the
        // credential and surface the error so the user re-logins. Subscription
        // OAuth (active for `moonshot`/`xai` when present) is refreshable, so it
        // falls through to the force-refresh path below.
        if (await clearInvalidStaticApiKey(err)) throw err;

        log("INFO", "auth", "Got 401, force-refreshing token and retrying");
        creds = await this.authStorage.resolveCredentials(this.provider, {
          forceRefresh: true,
          storageKeys: this.currentAuthStorageKeys(),
          // Name the token the provider actually rejected (which the per-turn
          // resolver may have rotated since the run started). If disk already
          // holds a newer one, adopt it instead of minting another — a fresh
          // refresh would invalidate the token every sibling process is using
          // and turn one 401 into a cascade of them.
          rejectedToken: lastResolvedAccessToken,
        });
        this.lastAccountId = creds.accountId;
        await runAgentLoop(creds.accessToken, creds.accountId);
      } else {
        throw err;
      }
    } finally {
      // Once, after every retry, on success, failure and abort alike.
      await this.finishRun(loopMessages);
    }
    return creds;
  }

  /**
   * Switch the session's model. A model that spends real money (Claude fast
   * mode bills usage credits) is refused unless `confirmPaid` carries the
   * user's explicit yes, so no caller can switch onto one by accident: every
   * path (app, CLI, editors, chat bridges, RPC) fails closed by default.
   */
  async switchModel(
    provider: string,
    model: string,
    options: { confirmPaid?: boolean } = {},
  ): Promise<void> {
    const target = getModel(model);
    if (target?.billing?.paid && options.confirmPaid !== true && model !== this.model) {
      throw new PaidModelConfirmationError(target.name, target.billing.detail);
    }
    // The model-switch note is appended to `this.messages`; settle any
    // background compaction first so the note cannot be swapped out.
    await this.settlePostTurnCompaction();
    const prevProvider = this.provider;
    const prevModel = this.model;
    // Diff gate: a "switch" to the model already in use is not state change.
    // Recording it anyway would write a redundant marker and a redundant
    // history note on every no-op re-selection from the UI.
    const changed = model !== prevModel || (Boolean(provider) && provider !== prevProvider);
    if (provider) this.provider = provider as Provider;
    this.model = model;
    this.thinkingLevel ??= getRequiredThinkingLevel(model);
    this.lastAccountId = this.authStorage.getStoredAccountId(this.provider);
    this.providerContext = null;
    // Keep host-provided option closures (notably chat delegation) aligned with
    // the live selection after an in-session model switch.
    this.opts.provider = this.provider;
    this.opts.model = this.model;
    setEstimatorModel(model);
    if (changed) this.preconnect();
    this.eventBus.emit("model_change", {
      provider: this.provider,
      model: this.model,
      supportsVideo: this.currentMedia().supportsVideo,
    });

    // Rebuild the read tool for the new model's video byte cap. The tool's
    // video capability (description + native-video execute path) is baked in
    // at creation from the model's maxVideoBytes, so switching to/from a
    // video-capable model mid-session needs a fresh tool object — mirrors
    // the TUI's rebuildReadTool call on model switch.
    if (this.rebuildReadTool) {
      const fresh = this.rebuildReadTool(model);
      const newReadTool =
        this.opts.investigationId && this.opts.wrapTool ? this.opts.wrapTool(fresh) : fresh;
      this.tools = this.tools.map((t) => (t.name === "read" ? newReadTool : t));
    }

    // Model-dependent guidance lives in the uncached tail, so this rewrites
    // only the bytes after the cache marker — the cached prefix survives the
    // switch intact and the next turn still reads from cache.
    this.refreshSystemPromptTail();

    if (changed) {
      // Durable, replayable record of which model produced which segment. Rides
      // the existing app-marker path (parentId null, anchored by message count)
      // so a resumed session reconstructs the switch without the LLM seeing an
      // extra transcript row.
      await this.persistAppMarker("model_switch", {
        from: prevModel,
        to: this.model,
        provider: this.provider,
        fromProvider: prevProvider,
      }).catch((error) => {
        log("WARN", "session", "Failed to persist model-switch marker", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      this.appendModelSwitchNote(prevModel, prevProvider);
    }

    // Reconnect MCP servers ONLY when the Z.AI server set flips on or off
    // (GLM-5.3 ↔ anything else) — every other switch keeps the identical set.
    // Skipping the dispose/reconnect there avoids tearing down a live stdio
    // child and gambling on a `npx` re-spawn that could fail and drop the tools.
    const zaiChanged =
      usesZaiMcpServers(prevProvider as Provider, prevModel) !==
      usesZaiMcpServers(this.provider, this.model);
    const mcpManager = this.mcp.manager;
    if (mcpManager && zaiChanged) {
      // Remove old MCP tools
      this.tools = this.tools.filter((t) => !t.name.startsWith("mcp__"));

      // Disconnect old MCP servers
      await mcpManager.dispose();

      // Connect new MCP servers for the new provider
      try {
        let apiKey: string | undefined;
        if (usesZaiMcpServers(this.provider, this.model)) {
          try {
            const glmCreds = await this.authStorage.resolveCredentials("glm", {
              storageKeys: apiKeyStorageKeys("glm"),
            });
            apiKey = glmCreds.accessToken;
          } catch {
            // GLM not configured — skip Z.AI MCP servers
          }
        }
        // Use getAllMcpServers so user-configured servers survive the reconnect.
        const servers = await getAllMcpServers(this.provider, apiKey, this.cwd, {
          allowProjectScope: this.settingsManager.isProjectTrusted(this.cwd),
        });
        const results = await mcpManager.connectAllDetailed(servers);
        const mcpTools = results.flatMap((r) => r.tools);
        // Drop stale MCP tools from both the live set and deferred catalog before
        // re-adding. Some tools may already have been promoted out of the catalog.
        this.tools = this.tools.filter((t) => !t.name.startsWith("mcp__"));
        this.mcp.clearMcpTools();
        this.mcp.recordServers(servers, results);
        this.addMcpTools(mcpTools);
      } catch (err) {
        log(
          "WARN",
          "mcp",
          `MCP reconnection failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  /**
   * Record the switch as its own trailing message at the point it happened,
   * rather than by rewriting the system prompt. Two reasons: the system prompt
   * is the cached prefix and rewriting it costs a full cache write, and a
   * resumed transcript can only attribute output to the right model if the
   * switch sits in message order.
   *
   * Skipped before the conversation starts (nothing to disambiguate) and while
   * an assistant turn has unresolved tool calls, where inserting a user message
   * would break tool_use/tool_result pairing.
   */
  private appendModelSwitchNote(prevModel: string, prevProvider: Provider): void {
    const last = this.messages[this.messages.length - 1];
    if (!last || last.role === "system") return;
    if (last.role === "assistant" && hasUnresolvedToolCalls(last)) return;
    const from = prevProvider === this.provider ? prevModel : `${prevProvider}/${prevModel}`;
    const to = prevProvider === this.provider ? this.model : `${this.provider}/${this.model}`;
    this.messages.push({
      role: "user",
      content: `[Model switched from ${from} to ${to}. Everything above was produced under the previous model; continue the current task from here.]`,
      provenance: { source: "runtime", kind: "model_switch", visibility: "hidden" },
    });
  }

  private async adoptCompactionCheckpoint(
    loaded: Awaited<ReturnType<SessionManager["load"]>>,
  ): Promise<void> {
    const from = this.sessionPath;
    const systemMessage = this.messages[0];
    const loadedMessages = this.sessionManager.getMessages(loaded.entries, loaded.header.leafId);
    this.messages = [systemMessage, ...loadedMessages];
    this.sessionId = loaded.header.id;
    this.conversationId = loaded.header.conversationId ?? loaded.header.id;
    this.checkpointGeneration = loaded.header.generation ?? 0;
    this.currentLeafId = loaded.header.leafId;
    this.setSessionPath(loaded.path, loaded.header);
    this.markers.restore(loaded.entries, loaded.header.leafId);
    this.sessionLabel = latestSessionLabel(loaded.entries) ?? this.sessionLabel;
    this.checkoutRecord = latestCheckoutRecord(loaded.entries) ?? this.checkoutRecord;
    this.lastPersistedIndex = this.messages.length;
    this.providerContext = null;
    this.resyncToldEnvironment();
    await this.subAgentManager?.rebindParentSession(this.sessionId);
    this.notifyCheckpointMove(from);
  }

  // A deferred resume can adopt another window's checkpoint without running compact().
  private notifyCheckpointMove(from: string): void {
    if (from && this.sessionPath && from !== this.sessionPath)
      this.eventBus.emit("session_continued", { from, to: this.sessionPath });
  }

  /** Canonicalize a deferred restore before a new prompt can fork stale history. */
  private async adoptDeferredCheckpointBeforePrompt(): Promise<void> {
    if (!this.deferredCompactionPending || !this.conversationId) return;
    this.deferredCompactionPending = false;
    const canonicalPath = await this.sessionManager.resolveCanonicalSession(
      this.conversationId,
      this.cwd,
    );
    if (!canonicalPath || canonicalPath === this.sessionPath) return;
    await this.adoptCompactionCheckpoint(
      await this.sessionManager.load(canonicalPath, { canonical: true }),
    );
  }

  private async persistCompactionCheckpoint(
    sourceFingerprint: string,
    result: CompactionResult,
  ): Promise<void> {
    const from = this.sessionPath;
    const parentSessionId = this.sessionId || undefined;
    const session = await this.sessionManager.create(this.cwd, this.provider, this.model, {
      conversationId: this.conversationId || undefined,
      generation: this.checkpointGeneration + 1,
      thinkingLevel: this.thinkingLevel ?? null,
      parentSessionId,
      sourceFingerprint,
      retainedMessageCount: visibleRetainedCount(this.messages, result.retainedCount),
      preview: this.getSessionPreview() || undefined,
      initialEntries: this.sessionLabel ? [labelEntry(this.sessionLabel)] : undefined,
    });
    this.sessionId = session.id;
    this.checkpointGeneration = session.header.generation ?? 0;
    this.conversationId = session.header.conversationId ?? session.id;
    this.currentLeafId = null;
    this.setSessionPath(session.path, session.header);
    await this.subAgentManager?.rebindParentSession(this.sessionId);

    for (const message of this.messages) {
      if (message.role !== "system") await this.persistMessage(message);
    }
    this.lastPersistedIndex = this.messages.length;
    await this.markers.rePersistAll();
    await this.persistVerificationState();
    // A compaction checkpoint is a new file: the conversation's branch must follow it.
    await this.persistCheckoutRecord();
    await this.persistAppMarker("compaction", {
      originalCount: result.originalCount,
      newCount: result.newCount,
    });
    this.notifyCheckpointMove(from);
  }

  /**
   * Wait out any in-flight post-turn background compaction before a new
   * entry point mutates `this.messages` (prompt, attachments, model switch).
   * The background compact() snapshots and then REPLACES the array, so a
   * message pushed while it runs would be silently dropped from the live
   * history — the pre-run await in runLoop() sits after the push and cannot
   * protect it.
   */
  private async settlePostTurnCompaction(): Promise<void> {
    if (this.postTurnCompaction) await this.postTurnCompaction;
  }

  /**
   * Advance plan-step bookkeeping over the messages added since the last
   * observation and, when a plan step was newly completed (`[DONE:n]`), run
   * the SoL-Pi cost rule. Called between model steps (in-flight) and once
   * after the run; `scanIndex` and `doneSteps` make each message and each
   * step count once across both paths. Returns undefined when no step
   * completed since the last observation.
   */
  private observePlanStepProgress(
    messages: Message[],
    contextWindow: number,
    activeTokens: number | undefined,
  ): PlanStepCompactionDecision | undefined {
    const st = this.planStepState;
    const planPath = this.approvedPlanPath;
    if (st.planPath !== planPath) {
      st.planPath = planPath;
      st.doneSteps = new Set<number>();
      st.requestsInCompletedSteps = 0;
      st.requestsThisStep = 0;
    }
    if (st.scanIndex > messages.length) st.scanIndex = 0;
    let requests = 0;
    const newlyDone: number[] = [];
    for (let i = st.scanIndex; i < messages.length; i++) {
      const msg = messages[i];
      if (msg?.role !== "assistant") continue;
      requests++;
      const text =
        typeof msg.content === "string"
          ? msg.content
          : msg.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
      for (const step of findCompletedMarkers(text)) {
        if (!st.doneSteps.has(step)) newlyDone.push(step);
      }
    }
    st.scanIndex = messages.length;
    const contextTokens = activeTokens ?? estimateConversationTokens(messages);
    if (st.lastContextTokens > 0)
      st.grownTokens += Math.max(0, contextTokens - st.lastContextTokens);
    st.lastContextTokens = contextTokens;
    st.requests += requests;
    st.requestsThisStep += requests;
    st.requestsSinceLastCompaction += requests;
    if (st.writeCostBalance > 0) st.writeCostBalance -= st.savingPerRequest * requests;
    if (!planPath || newlyDone.length === 0) return undefined;
    for (const step of newlyDone) st.doneSteps.add(step);
    st.requestsInCompletedSteps += st.requestsThisStep;
    st.requestsThisStep = 0;
    let planText: string;
    try {
      planText = readFileSync(planPath, "utf8");
    } catch {
      return undefined;
    }
    const totalSteps = extractPlanSteps(planText).length;
    const decision = decidePlanStepCompaction({
      contextTokens,
      keptTailTokens: PLAN_STEP_KEEP_TOKENS,
      contextWindow,
      // The model registry carries no cache price fields; use the SoL-Pi default.
      cacheWriteReadRatio: DEFAULT_CACHE_WRITE_READ_RATIO,
      stepsCompleted: st.doneSteps.size,
      stepsRemaining: Math.max(0, totalSteps - st.doneSteps.size),
      requestsInCompletedSteps: st.requestsInCompletedSteps,
      requests: st.requests,
      grownTokens: st.grownTokens,
      priorCompactions: st.compactions,
      writeCostBalance: st.writeCostBalance,
      requestsSinceLastCompaction: st.compactions > 0 ? st.requestsSinceLastCompaction : undefined,
    });
    log("INFO", "compaction", "Plan-step compaction decision", {
      compact: String(decision.compact),
      reason: decision.reason,
    });
    return decision;
  }

  /**
   * Plan-step bookkeeping after ANY successful compaction (as in the bench:
   * every compaction leaves a cache-write cost to be repaid by later savings).
   */
  private recordPlanStepCompaction(contextBefore: number): void {
    const st = this.planStepState;
    const after = estimateConversationTokens(this.messages);
    st.scanIndex = this.messages.length;
    st.lastContextTokens = after;
    st.requestsSinceLastCompaction = 0;
    st.compactions++;
    st.writeCostBalance += after * (DEFAULT_CACHE_WRITE_READ_RATIO - 1);
    st.savingPerRequest = Math.max(0, contextBefore - after);
  }

  /**
   * Post-turn compaction: once the final response has been delivered, compact
   * in the background while the user reads the answer, instead of making the
   * next prompt pay the summarizer latency up front (the pre-run path stays as
   * the backstop, so a skipped or failed attempt costs nothing). Mirrors the
   * Codex `model_post_turn_compact_threshold_percent` guards: skip when user
   * input is already queued (it would race the next turn), when the run was
   * aborted, or during the failure cooldown — and never let a compaction
   * error surface in the completed turn. Besides the size trigger, a newly
   * completed approved-plan step may compact when the cache-cost rule in
   * compaction/plan-step-policy.ts says the shrink pays for itself.
   */
  private maybeCompactPostTurn(creds?: {
    accessToken: string;
    accountId?: string;
    baseUrl?: string;
  }): void {
    if (!this.settingsManager.get("autoCompact")) return;
    // Codex defaults model_post_turn_compact_threshold_percent to zero: wait for the next request.
    if (usesOpenAICodexTransport({ provider: this.provider, accountId: creds?.accountId })) return;
    if (this.opts.signal?.aborted) return;
    if (this.userQueue.length > 0) return;
    if (this.postTurnCompaction) return;
    if (Date.now() < this.compactionRetryAfter) return;
    const policy = this.compactionPolicy(creds?.accountId, !creds);
    const { contextWindow } = policy;
    // One compaction per turn boundary: a pre-run, in-flight or overflow
    // compaction already shrank this run's history — re-probing right after
    // the final response would only re-derive that decision. Still record the
    // final response's `[DONE:n]` steps so plan bookkeeping stays current.
    if (this.compactionOccurred) {
      this.observePlanStepProgress(this.messages, contextWindow, undefined);
      return;
    }
    let activeTokens: number | undefined;
    if (this.providerContext) {
      const anchorIndex = this.messages.lastIndexOf(this.providerContext.anchor);
      if (anchorIndex >= 0) {
        activeTokens = calculateActiveContextTokens(this.messages, {
          usage: this.providerContext.usage,
          pendingMessages: this.messages.slice(anchorIndex + 1),
        });
      }
    }
    const planStep = this.observePlanStepProgress(this.messages, contextWindow, activeTokens);
    if (
      !shouldCompact(
        this.messages,
        contextWindow,
        policy.threshold,
        activeTokens,
        policy.targetTokens,
      ) &&
      !planStep?.compact
    )
      return;
    log("INFO", "compaction", "Post-turn compaction decision — compacting in background", {
      trigger: planStep?.compact ? `plan-step (${planStep.reason})` : "size",
      provider: this.provider,
      model: this.model,
      transport: this.compactionTransport(creds),
      contextWindow: String(contextWindow),
      activeTokens: activeTokens === undefined ? "estimated" : String(activeTokens),
      triggerLimit: String(policy.targetTokens),
    });
    const postTurnAbort = new AbortController();
    this.postTurnCompactionAbort = postTurnAbort;
    this.postTurnCompaction = (async () => {
      try {
        await this.compact(creds, "automatic", undefined, postTurnAbort.signal);
        if (this.lastCompactionCompacted) {
          // Arm re-grounding for the next turn. resetHookState clears
          // compactionOccurred at run start, before the injection point, so
          // park the signal for pickup there.
          this.compactionArmedForNextRun = true;
          this.compactionRetryAfter = 0;
        } else {
          this.compactionRetryAfter = Date.now() + 30_000;
        }
      } catch (error) {
        this.compactionRetryAfter = Date.now() + 30_000;
        if (isAbortError(error) || this.opts.signal?.aborted) return;
        log(
          "WARN",
          "compaction",
          `Post-turn compaction failed; cooling down for 30s: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      } finally {
        this.postTurnCompaction = undefined;
        if (this.postTurnCompactionAbort === postTurnAbort)
          this.postTurnCompactionAbort = undefined;
      }
    })();
  }

  // A caller's token was captured at run start; the loop may have rotated it since.
  private async withLiveAccessToken<T extends { accessToken: string }>(captured: T): Promise<T> {
    try {
      const live = await this.authStorage.resolveCredentials(this.provider, {
        storageKeys: this.currentAuthStorageKeys(),
      });
      return { ...captured, accessToken: live.accessToken };
    } catch {
      return captured;
    }
  }

  async compact(
    existingCredentials?: {
      accessToken: string;
      accountId?: string;
      baseUrl?: string;
    },
    mode: "manual" | "automatic" | "forced" = "manual",
    /** User-stated focus (`/compact <focus>`): what must survive verbatim. */
    focus?: string,
    /** Extra abort source (post-turn compaction, cancelled by dispose). */
    abortSignal?: AbortSignal,
  ): Promise<void> {
    this.lastCompactionCompacted = false;
    const compactionSignal =
      abortSignal && this.opts.signal
        ? AbortSignal.any([this.opts.signal, abortSignal])
        : (abortSignal ?? this.opts.signal);
    const claudeCode = existingCredentials ? null : await this.claudeCodeProcess();
    const creds = existingCredentials
      ? await this.withLiveAccessToken(existingCredentials)
      : claudeCode
        ? { accessToken: "" }
        : await this.authStorage.resolveCredentials(this.provider, {
            storageKeys: this.currentAuthStorageKeys(),
          });
    const policy = this.compactionPolicy(creds.accountId, Boolean(claudeCode));
    const { contextWindow } = policy;
    const originalCount = this.messages.length;
    const contextTokensBefore = estimateConversationTokens(this.messages);
    this.eventBus.emit("compaction_start", { messageCount: originalCount });
    // Without an end, hosts keep showing it as under way.
    const failed = (error: unknown): never => {
      this.eventBus.emit("compaction_end", {
        compacted: false,
        originalCount,
        newCount: this.messages.length,
      });
      throw error;
    };

    let contextSelection: CompactionContextSelection | undefined;
    const runCompactor = async () => {
      const output = await compact(this.messages, {
        fetch: this.providerConnection.fetch,
        provider: this.provider,
        model: this.model,
        apiKey: creds.accessToken,
        accountId: creds.accountId,
        baseUrl: this.baseUrl ?? creds.baseUrl,
        contextWindow,
        claudeCode: Boolean(claudeCode),
        targetTokens: policy.targetTokens,
        signal: compactionSignal,
        approvedPlanPath: this.approvedPlanPath,
        focus,
        complete: claudeCode ? (req) => claudeCodeComplete({ ...claudeCode, ...req }) : undefined,
      });
      contextSelection = output.result.contextSelection;
      return output;
    };

    let finalCount = originalCount;
    if (this.opts.transient || !this.conversationId) {
      const result = await runCompactor().catch(failed);
      finalCount = result.result.newCount;
      this.messages = result.messages;
      this.lastCompactionCompacted = result.result.compacted;
      if (result.result.compacted) {
        this.providerContext = null;
        this.remapMarkerAnchors(result.result.anchorRemap);
        this.lastPersistedIndex = this.messages.length;
      }
    } else {
      const conversationId = this.conversationId;
      const { sessionManager } = this;
      const run = sessionManager.withCompactionLease(conversationId, compactionSignal, async () => {
        let sourceFingerprint = computeSourceFingerprint(this.messages);
        const canonicalPath = await this.sessionManager.resolveCanonicalSession(
          conversationId,
          this.cwd,
        );
        if (canonicalPath && canonicalPath !== this.sessionPath) {
          const newest = await this.sessionManager.load(canonicalPath, { canonical: true });
          if (newest.header.sourceFingerprint === sourceFingerprint) {
            await this.adoptCompactionCheckpoint(newest);
            this.lastCompactionCompacted = true;
            finalCount = this.messages.length;
            return;
          }
          // The canonical branch contains different progress. Rebase onto it before
          // compacting so a stale caller cannot supersede newer history by generation.
          await this.adoptCompactionCheckpoint(newest);
          sourceFingerprint = computeSourceFingerprint(this.messages);
        }

        const attempt = await this.sessionManager.readCompactionAttemptState(conversationId);
        const attemptActive = !attempt?.expiresAt || Date.parse(attempt.expiresAt) > Date.now();
        if (
          mode === "automatic" &&
          attempt?.fingerprint === sourceFingerprint &&
          attempt.policyKey === policy.policyKey &&
          attemptActive
        ) {
          if (attempt.outcome === "success" && attempt.checkpointId) {
            const checkpointPath = await this.sessionManager.findById(
              this.cwd,
              attempt.checkpointId,
            );
            if (checkpointPath) {
              const checkpoint = await this.sessionManager.load(checkpointPath);
              if (checkpoint.header.sourceFingerprint === sourceFingerprint) {
                await this.adoptCompactionCheckpoint(checkpoint);
                this.lastCompactionCompacted = true;
                finalCount = this.messages.length;
                return;
              }
            }
          } else if (attempt.outcome === "failed" || attempt.outcome === "noop") {
            return;
          }
        }

        try {
          const result = await runCompactor();
          finalCount = result.result.newCount;
          this.messages = result.messages;
          this.lastCompactionCompacted = result.result.compacted;
          if (!result.result.compacted) {
            await this.sessionManager.writeCompactionAttemptState(conversationId, {
              fingerprint: sourceFingerprint,
              policyKey: policy.policyKey,
              outcome: "noop",
              updatedAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 30_000).toISOString(),
            });
            return;
          }

          this.providerContext = null;
          this.remapMarkerAnchors(result.result.anchorRemap);
          await this.persistCompactionCheckpoint(sourceFingerprint, result.result);
          await this.sessionManager.writeCompactionAttemptState(conversationId, {
            fingerprint: sourceFingerprint,
            policyKey: policy.policyKey,
            outcome: "success",
            checkpointId: this.sessionId,
            updatedAt: new Date().toISOString(),
          });
        } catch (error) {
          await this.sessionManager
            .writeCompactionAttemptState(conversationId, {
              fingerprint: sourceFingerprint,
              policyKey: policy.policyKey,
              outcome: "failed",
              updatedAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 30_000).toISOString(),
            })
            .catch(() => {});
          throw error;
        }
      });
      await run.catch(failed);
    }

    if (this.lastCompactionCompacted) {
      this.resyncToldEnvironment();
      this.cacheDiagnostics.noteEdit("compaction");
      this.cacheWatch.noteCompaction();
      this.recordPlanStepCompaction(contextTokensBefore);
    }
    this.eventBus.emit("compaction_end", {
      compacted: this.lastCompactionCompacted,
      originalCount,
      newCount: finalCount,
      ...(contextSelection
        ? {
            selectionStrategy: contextSelection.strategy,
            selectedMessages: contextSelection.selectedMessages,
            selectedTokens: contextSelection.selectedTokens,
            droppedMessages: contextSelection.droppedMessages,
            queryTerms: contextSelection.queryTerms,
            ...(contextSelection.fallbackReason
              ? { selectionFallback: contextSelection.fallbackReason }
              : {}),
          }
        : {}),
    });
  }

  private resetProviderConnection(): void {
    this.providerConnection.dispose();
    this.providerConnection = new ProviderConnection();
    this.preconnectedAt.clear();
  }

  async newSession(preserveConversation = false): Promise<void> {
    if (this.opts.investigationId) throw new Error("Read-only investigation");
    // A background post-turn compaction replaces `this.messages` when it
    // lands. Letting it finish after the reset would swap the old history back
    // into the fresh session (e.g. an accepted plan's build would inherit the
    // whole planning conversation and lose the approved-plan prompt).
    await this.settlePostTurnCompaction();
    this.closeClaudeCodeLive("new session");
    this.cacheDiagnostics.reset();
    if (preserveConversation) this.cacheWatch.reset();
    else this.cacheWatch.newChat();
    // Approved-plan execution is a clean checkpoint of the same conversation;
    // explicit new sessions reset the conversation identity.
    if (!preserveConversation) {
      this.resetProviderConnection();
      this.verificationGate.reset();
      this.verificationTracker.clearBackground();
      this.conversationId = "";
      this.checkpointGeneration = 0;
      this.sessionPreview = "";
      this.sessionLabel = undefined;
    }
    // A fresh session drops any in-flight plan state so its prompt is clean.
    this.planModeRef.current = false;
    this.approvedPlanPath = undefined;
    // A fresh prompt picks up the current knowledge index.
    this.knowledgeIndex = undefined;
    // Anchors restart at zero in the new file; display replay joins the old ones back in.
    this.markers.clear();
    if (!preserveConversation) await this.refreshSkills();
    // Detect languages before the first render so the opening prompt already
    // carries their packs and only a genuinely new language needs an update.
    this.refreshActiveLanguages();
    const basePrompt = await this.buildBasePrompt(false, undefined);
    this.baseSystemPrompt = basePrompt;
    this.messages = [{ role: "system", content: this.withSystemPromptTail(basePrompt) }];
    this.clearReadTracker?.();
    // Fresh conversation — new entries must not chain onto the old DAG's leaf.
    this.currentLeafId = null;
    // Transient sessions (Ken chat/autopilot, subagent spawns) never touch the
    // session store. Without this guard, autopilot's per-cycle resetReviewer
    // (kenAutoSession.newSession()) created a real session file EVERY review
    // cycle — the stream of 3-line "## Who you are … Ken Kai" sessions that
    // polluted the project's session list.
    if (this.opts.transient) {
      this.transportSessionId = crypto.randomUUID();
      this.sessionId = "";
      this.conversationId = "";
      this.checkpointGeneration = 0;
      this.sessionPreview = "";
      this.sessionLabel = undefined;
      this.setSessionPath("");
      this.lastPersistedIndex = this.messages.length;
    } else {
      const from = this.sessionPath;
      await this.createNewSession();
      if (preserveConversation) {
        this.notifyCheckpointMove(from);
        await this.persistCheckoutRecord();
      }
      await this.subAgentManager?.resetParentSession(this.sessionId);
    }
    this.eventBus.emit("session_start", { sessionId: this.sessionId });
  }

  async loadSession(sessionPath: string): Promise<void> {
    this.closeClaudeCodeLive("session loaded");
    this.resetProviderConnection();
    await this.loadExistingSession(sessionPath);
    this.cacheDiagnostics.reset();
    this.cacheWatch.newChat();
    if (this.sessionId) await this.subAgentManager?.hydrate(this.sessionId);
    this.eventBus.emit("session_start", { sessionId: this.sessionId });
  }

  /**
   * Create a branch at a specific point in the conversation.
   * Rewinds the message history to the given entry and sets the leaf
   * so new messages fork from that point.
   *
   * @param stepsBack Number of messages to rewind (default: 2 — backs up past last assistant + tool)
   */
  async branch(stepsBack = 2): Promise<{ branchedFrom: number; messagesKept: number }> {
    // Load the full session to access the DAG
    const loaded = await this.sessionManager.load(this.sessionPath);
    this.setSessionPath(loaded.path, loaded.header);
    const branch = this.sessionManager.getBranch(loaded.entries, this.currentLeafId);

    // Walk back stepsBack message entries
    const messageEntries = branch.filter((e) => e.type === "message");
    const targetIndex = Math.max(0, messageEntries.length - stepsBack);

    if (targetIndex === 0) {
      throw new Error("Cannot branch — already at the start of the conversation.");
    }

    // Set leaf to the entry just before the branch point
    const newLeafEntry = messageEntries[targetIndex - 1]!;
    this.currentLeafId = newLeafEntry.id;
    await this.sessionManager.updateLeaf(this.sessionPath, newLeafEntry.id);

    // Rebuild messages from the new branch
    const branchMessages = this.sessionManager.getMessages(loaded.entries, this.currentLeafId);
    const systemMsg = this.messages[0];
    this.messages = [systemMsg, ...branchMessages];
    this.resyncToldEnvironment();
    this.cacheDiagnostics.reset();
    this.cacheWatch.reset();
    this.lastPersistedIndex = this.messages.length;
    // Reads made in the dropped messages are no longer in the model's context.
    this.clearReadTracker?.();

    this.eventBus.emit("branch_created", {
      leafId: this.currentLeafId,
      messagesKept: branchMessages.length,
    });

    return {
      branchedFrom: messageEntries.length,
      messagesKept: branchMessages.length,
    };
  }

  /**
   * List all branches in the current session.
   */
  async listBranches(): Promise<BranchInfo[]> {
    const loaded = await this.sessionManager.load(this.sessionPath);
    this.setSessionPath(loaded.path, loaded.header);
    return this.sessionManager.listBranches(loaded.entries);
  }

  /** The chosen name, otherwise the first prompt, or "" before there is one. */
  getSessionPreview(): string {
    return this.sessionLabel ?? this.sessionPreview;
  }

  getSessionLabel(): string | undefined {
    return this.sessionLabel;
  }

  /**
   * Give the session a title of the user's choosing. Saved as a label entry
   * (the newest wins over the first prompt) and kept for any checkpoint this
   * session writes later.
   */
  async renameSession(title: string): Promise<void> {
    if (this.sessionPath) {
      await this.sessionManager.appendEntry(this.sessionPath, labelEntry(title), { strict: true });
    }
    this.sessionLabel = title;
  }

  /**
   * The app reuses a window's session for each new chat, so skills added or
   * removed since it started would otherwise stay invisible until a restart.
   */
  private async refreshSkills(): Promise<void> {
    if (!this.reloadSkills) return;
    let discovery: SkillDiscovery;
    try {
      discovery = await this.reloadSkills();
    } catch (error) {
      // A failed reread keeps the skills this session already had.
      log("WARN", "skills", "Skill reload failed", {
        message: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    this.skills = discovery.skills;
    this.blockedSkills = discovery.blocked;
    if (this.opts.allowedTools && !this.isToolAllowed("skill")) return;
    if (this.opts.withoutTools?.includes("skill")) return;
    const fresh = createSkillTool(this.skills, this.contextLimits, this.blockedSkills);
    const tool = this.opts.wrapTool ? this.opts.wrapTool(fresh) : fresh;
    // Replaced in place: a new conversation, so the tool order stays as it was.
    if (this.tools.some((t) => t.name === "skill")) {
      this.tools = this.tools.map((t) => (t.name === "skill" ? tool : t));
    } else if (this.skills.length > 0) {
      this.tools = [...this.tools, tool];
    }
  }

  /** Skills the user can ask for by name: everything but hidden ones. */
  getSkills(): { name: string; description: string }[] {
    return this.skills
      .filter((s) => !s.hidden)
      .map((s) => ({ name: s.name, description: s.description }));
  }

  /** Skills the safety scan kept out of this session, for the app/CLI to show. */
  getBlockedSkills(): readonly BlockedSkill[] {
    return this.blockedSkills;
  }

  /** Installed packages (project lockfiles) now known to be malware. */
  getInstalledThreats(): readonly InstalledThreat[] {
    return this.installedThreats;
  }

  /**
   * Background check of the project's lockfiles for packages flagged as
   * malware after they were installed: shortly after start, after each daily
   * threat-feed update, and after a run that changed a lockfile. Never awaited
   * by anything; a new hit is shown to the user once (security_notice) and told
   * to the agent at its next turn. Off under vitest unless a test opts in.
   */
  private startInstalledPackageWatch(): void {
    const enabled = this.opts.installedPackageWatch ?? !process.env.VITEST;
    // Workers share their parent's project: the parent session watches it.
    if (!enabled || !this.projectSession || this.opts.subagentWorker || this.installedWatchStop) {
      return;
    }
    // The home folder or a filesystem root is not a project: never scan it.
    if (!isScannableProjectDir(this.cwd)) return;
    const delay = this.opts.installedPackageWatchDelayMs ?? 5_000;
    const timer = setTimeout(() => void this.scanInstalledPackages(), delay);
    timer.unref?.();
    const offFeed = onThreatFeedUpdated(() => void this.scanInstalledPackages());
    const offDone = this.eventBus.on("agent_done", () => void this.rescanIfLockfilesChanged());
    this.installedWatchStop = () => {
      this.installedWatchStopped = true;
      clearTimeout(timer);
      offFeed();
      offDone();
    };
  }

  private async rescanIfLockfilesChanged(): Promise<void> {
    if (!this.installedStamp || this.installedWatchStopped) return;
    const stamp = await stampProjectLockfiles(this.cwd);
    if (!sameStamp(stamp, this.installedStamp)) await this.scanInstalledPackages();
  }

  /**
   * A guard refused a tool call: a lasting chat row (live event + persisted
   * marker, so a reopened session shows it too) and, for packages, an entry in
   * the project's "don't install" list. All fire-and-forget; never blocks.
   */
  private recordSafetyBlock(rule: string, toolName: string, args: unknown, details: unknown): void {
    const a = (args ?? {}) as Record<string, unknown>;
    const raw = String(a.command ?? a.input ?? a.file_path ?? a.path ?? a.url ?? toolName);
    this.emitSecurityRow(rule, securityRowTarget(raw));
    const packages = (details as { safetyBlock?: { packages?: BlockedPackage[] } } | undefined)
      ?.safetyBlock?.packages;
    if (packages?.length) this.recordBlockedList(packages);
  }

  /**
   * One row per distinct block per run: an agent retrying the same blocked
   * install 30 times leaves one row, and a run hitting 100 blocks leaves at
   * most MAX_SECURITY_ROWS_PER_RUN (the session file stays small).
   */
  private emitSecurityRow(rule: string, target: string): void {
    const key = `${rule}\0${target}`;
    if (this.securityRowsThisRun.has(key)) return;
    if (this.securityRowsThisRun.size >= MAX_SECURITY_ROWS_PER_RUN) return;
    this.securityRowsThisRun.add(key);
    this.eventBus.emit("security_block", { rule, target });
    void this.persistAppMarker("security", { rule, target }).catch(() => {});
  }

  private recordBlockedList(packages: readonly BlockedPackage[]): void {
    const enabled = this.opts.blockedPackagesFile ?? !process.env.VITEST;
    if (!enabled || !this.projectSession) return;
    void recordBlockedPackages(this.cwd, packages).then(
      (file) => {
        if (file) log("INFO", "blocked-packages", `recorded blocked packages in ${file}`);
      },
      (err: unknown) =>
        log("WARN", "blocked-packages", `could not record blocked packages: ${String(err)}`),
    );
  }

  /** Exposed for tests; safe to call any time (one scan at a time, never throws). */
  async scanInstalledPackages(): Promise<void> {
    if (this.installedScanRunning || this.installedWatchStopped) return;
    this.installedScanRunning = true;
    try {
      const { stamp, found } = await sharedLockfileScan(this.cwd, this.opts.installedPackageCheck);
      // Disposed mid-scan: no late events.
      if (this.installedWatchStopped) return;
      this.installedStamp = stamp;
      const known = new Set(this.installedThreats.map((t) => t.key));
      this.installedThreats = found;
      for (const threat of found) {
        if (known.has(threat.key)) continue;
        log("WARN", "installed-threats", threat.message);
        this.notify(`installed-threat:${threat.file}`, threat.agentText);
        this.eventBus.emit("security_notice", { key: threat.key, message: threat.message });
        this.emitSecurityRow(
          "installed-malware",
          securityRowTarget(
            `${threat.packages.join(", ")} in ${path.relative(this.cwd, threat.file) || threat.file}`,
          ),
        );
        this.recordBlockedList(threat.blocked);
      }
    } catch (err) {
      log("WARN", "installed-threats", `installed-package check failed: ${String(err)}`);
    } finally {
      this.installedScanRunning = false;
    }
  }

  getState(): AgentSessionState {
    return {
      provider: this.provider,
      model: this.model,
      cwd: this.cwd,
      sessionId: this.sessionId,
      conversationId: this.conversationId,
      sessionPath: this.sessionPath,
      sessionLabel: this.sessionLabel,
      messageCount: this.messages.length,
      planMode: this.planModeRef.current,
      supportsVideo: this.currentMedia().supportsVideo,
      accountId: this.lastAccountId,
    };
  }

  /**
   * Tokens currently in context and the window they are measured against.
   *
   * Uses the same accounting as the compaction decision: authoritative provider
   * usage when we have it (it includes the system prompt and tool schemas),
   * plus a local estimate of anything appended after that sample. A client
   * reading this right after a compaction sees the drop, because compaction
   * clears the retained provider sample along with the messages it measured.
   *
   * `costUsd` is present only when EVERY recorded turn has an authoritative
   * price; a partial sum would read as a full session cost and understate it.
   */
  getContextUsage(): { used: number; size: number; costUsd?: number } {
    const size = getContextWindow(this.model, {
      provider: this.provider,
      accountId: this.lastAccountId,
    });

    let used: number;
    const anchorIndex = this.providerContext
      ? this.messages.lastIndexOf(this.providerContext.anchor)
      : -1;
    if (this.providerContext && anchorIndex >= 0) {
      used = calculateActiveContextTokens(this.messages, {
        usage: this.providerContext.usage,
        pendingMessages: this.messages.slice(anchorIndex + 1),
      });
    } else {
      used = calculateActiveContextTokens(this.messages);
    }

    const costUsd = this.markers.knownCostUsd();

    return costUsd === undefined ? { used, size } : { used, size, costUsd };
  }

  /**
   * Whether the provider's prompt cache has likely lapsed since the last
   * successful request, and how many tokens the next message would re-read at
   * full price. Null when the route has no known TTL or the chat is empty.
   */
  getCacheExpiryStatus(now = Date.now()): CacheExpiryStatus | null {
    const status = assessCacheExpiry({
      current: {
        provider: this.provider,
        model: this.model,
        policy: resolveCacheTtl({
          provider: this.provider,
          model: this.model,
          cacheRetention: this.isSpeedOptimized() ? "long" : "short",
          baseUrl: this.baseUrl,
          accountId: this.lastAccountId,
        }),
      },
      lastTouch: this.cacheDiagnostics.lastCacheTouch(),
      now,
      prefixTokens: this.getContextUsage().used,
      hasHistory: this.messages.some((m) => m.role === "user"),
    });
    return status && { ...status, sessionId: this.sessionId || this.transportSessionId };
  }

  getPlanMode(): boolean {
    return this.planModeRef.current;
  }

  /** Remove and return the queued entries meant to steer the running turn. */
  private takeSteerEntries(): typeof this.userQueue {
    const steer = this.userQueue.filter((m) => !m.next);
    if (steer.length > 0) this.userQueue = this.userQueue.filter((m) => m.next);
    return steer;
  }

  /** Queue a user message (optionally with attachments) to be injected mid-run
   *  as steering. Returns the new queue length. No-op semantics are the caller's
   *  concern. */
  queueMessage(
    text: string,
    attachments: SessionAttachment[] = [],
    opts: QueueOptions = {},
  ): number {
    if (this.opts.investigationId) throw new Error("Read-only investigation");
    if (opts.model !== undefined) {
      if (!opts.next) throw new Error("A queued model requires Send next");
      this.checkQueuedModel(opts.model, opts.confirmPaid);
    }
    this.queueSeq += 1;
    this.userQueue.push({
      id: `q${this.queueSeq}`,
      text,
      attachments,
      ...opts,
    });
    if (!opts.next) this.fireSteeringListeners();
    return this.userQueue.length;
  }

  private checkQueuedModel(model: string, confirmPaid?: boolean): void {
    const target = getModel(model);
    if (!target) throw new Error("Unknown queued model");
    if (target.billing?.paid && confirmPaid !== true) {
      throw new PaidModelConfirmationError(target.name, target.billing.detail);
    }
  }

  /** Instant interrupt: preempt running tools so the steer lands right away. */
  private fireSteeringListeners(): void {
    for (const listener of [...this.steeringListeners]) listener();
  }

  /**
   * Switch a pending message between steering the running turn and waiting
   * for the next one; `front` also moves it to the head of the queue. False
   * once it is delivering or gone.
   */
  setQueuedMessageMode(
    id: string,
    mode: "steer" | "next",
    opts: { front?: boolean; edit?: QueuedNextEdit } = {},
  ): boolean {
    const index = this.userQueue.findIndex((m) => m.id === id);
    if (index === -1) return false;
    // Replace rather than mutate: an in-flight availability check owns the old identity.
    const entry = { ...this.userQueue[index]! };
    if (mode === "steer" && (entry.model || opts.edit)) return false;
    if (opts.front && (entry.model || this.userQueue[0]?.modelError)) return false;
    if (opts.edit && entry.answeredAsk) return false;
    if (mode === "next") entry.next = true;
    else delete entry.next;
    const edit = opts.edit;
    if (edit) {
      if (edit.text !== undefined) {
        if (!edit.text.trim() && !entry.attachments.length) return false;
        entry.text = edit.text;
      }
      if (edit.model !== undefined) {
        delete entry.model;
        delete entry.confirmPaid;
        if (edit.model !== null) {
          this.checkQueuedModel(edit.model, edit.confirmPaid);
          entry.model = edit.model;
          entry.confirmPaid = edit.confirmPaid === true;
        }
      }
      delete entry.modelError;
    }
    this.userQueue[index] = entry;
    if (opts.front && index > 0) {
      this.userQueue.splice(index, 1);
      this.userQueue.unshift(entry);
    }
    if (mode === "steer") this.fireSteeringListeners();
    return true;
  }

  /**
   * Hold the output of a command the user ran themselves (`!cmd` in the app)
   * so it reaches the agent with their next message: a prompt, or a message
   * queued as steering. Never on its own, and never mid-run without one.
   */
  addUserShellContext(runId: string, text: string): void {
    if (text.trim()) this.pendingUserShell.push({ runId, text });
  }

  /** Run ids of user commands still waiting for the next message. */
  getPendingUserShellRunIds(): string[] {
    return this.pendingUserShell.map((entry) => entry.runId);
  }

  private takeUserShellContext(): Message | null {
    if (this.pendingUserShell.length === 0) return null;
    const blocks = this.pendingUserShell.splice(0).map((entry) => entry.text);
    return {
      role: "user",
      content: buildUserShellContextText(blocks),
      provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
    };
  }

  /** Persist pending user command output just ahead of the human message. */
  private async deliverUserShellContext(): Promise<void> {
    const message = this.takeUserShellContext();
    if (!message) return;
    this.messages.push(message);
    await this.persistMessage(message);
  }

  listQueuedMessages(includeMedia = false): QueuedMessage[] {
    const bubble = ({
      id,
      text,
      attachments,
      prAnswer,
      conversationContext,
    }: Pick<
      (typeof this.userQueue)[number],
      "id" | "text" | "attachments" | "prAnswer" | "conversationContext"
    >): QueuedMessage => {
      const row: QueuedMessage = { id, text, ...(prAnswer ? { prAnswer } : {}) };
      if (includeMedia) {
        for (const a of attachments) {
          if (a.kind === "image") (row.images ??= []).push(`data:${a.mediaType};base64,${a.data}`);
          else (row.attachments ??= []).push({ kind: a.kind, name: a.name });
        }
        for (const turn of conversationContext?.turns ?? []) {
          (row.attachments ??= []).push({
            kind: "file",
            name: `Conversation: ${turn.text.slice(0, 48)}`,
          });
        }
      }
      return row;
    };
    return [
      ...this.deliveringQueue.map((m) => ({ ...bubble(m), delivering: true as const })),
      ...this.userQueue.map((m) => ({
        ...bubble(m),
        ...(m.next ? { next: true as const } : {}),
        ...(m.model ? { model: m.model } : {}),
        ...(m.modelError ? { modelError: m.modelError } : {}),
      })),
    ];
  }

  /** Cancel one pending message by id. Returns true if it was still queued.
   *  A false return is the normal race rather than an error: the message drained
   *  into the run between the client rendering the cancel affordance and the
   *  click arriving. */
  cancelQueuedMessage(id: string): boolean {
    const index = this.userQueue.findIndex((m) => m.id === id);
    if (index === -1) return false;
    this.userQueue.splice(index, 1);
    return true;
  }

  /** Number of messages currently queued. */
  getQueuedCount(): number {
    return this.userQueue.length;
  }

  peekNextQueuedMessage(): Readonly<QueuedEntry> | undefined {
    return this.userQueue[0];
  }

  pauseQueuedMessage(head: Readonly<QueuedEntry>, reason: string): boolean {
    if (this.userQueue[0] !== head) return false;
    this.userQueue[0] = { ...head, modelError: reason };
    return true;
  }

  /** Remove and return the oldest queued message (text + attachments), or null.
   *  Used by the sidecar to run a message that queued while autopilot was
   *  reviewing (no run in flight to steer it into) — unlike {@link drainQueue},
   *  attachments survive so queued media isn't silently dropped. */
  takeNextQueuedMessage(expected?: Readonly<QueuedEntry>): {
    text: string;
    attachments: SessionAttachment[];
    fromPhone?: boolean;
    prAnswer?: PrAnswer;
  } | null {
    const head = this.userQueue[0];
    if (head?.modelError || ((expected || head?.model) && head !== expected)) return null;
    const next = this.userQueue.shift();
    if (next === undefined) return null;
    next.onDispatch?.();
    // Strip the internal queue id: it exists only so clients can cancel a
    // specific pending message, and callers here feed the result straight into
    // a run.
    return {
      text: next.text + (next.conversationContext?.text ?? ""),
      attachments: next.attachments,
      ...(next.fromPhone ? { fromPhone: true } : {}),
      ...(next.prAnswer ? { prAnswer: next.prAnswer } : {}),
    };
  }

  drainQueue(
    collect?: (id: string, attachments: SessionAttachment[], turns?: ConversationTurn[]) => void,
  ): string {
    const pending = this.userQueue.splice(0);
    for (const entry of pending) {
      if (entry.conversationContext)
        collect?.(entry.id, entry.attachments, entry.conversationContext.turns);
      else collect?.(entry.id, entry.attachments);
    }
    return pending
      .map((m) => m.text)
      .filter(Boolean)
      .join("\n\n");
  }

  /**
   * Tell the agent a new fact at its next turn, as a short hidden message
   * appended after the cached prompt (the same channel as a finished worker),
   * so a mid-session change reaches it without re-rendering the prompt. A
   * later note with the same id replaces one not yet delivered.
   */
  notify(id: string, text: string): void {
    this.notifications.enqueue("goal", id, text, { terminal: true });
  }

  /**
   * Tell a mid-run agent what the live preview just showed (a page error, a
   * failed rebuild). Never urgent, so it cannot wake an idle session, and
   * dropped when no run is active: a stale preview error is noise next turn.
   * Returns whether it was queued.
   */
  notifyPreview(text: string): boolean {
    if (this.runLoopDepth === 0) return false;
    return this.notifications.enqueue("preview", "live", text);
  }

  /**
   * Observe urgent background alerts — a background task failed or exited
   * non-zero, or a child agent finished — as they are queued. Hosts use this to
   * wake an idle session (see {@link continueFromNotifications}); a live run
   * already receives them at its next steering boundary. Returns unsubscribe.
   */
  onBackgroundAlert(listener: () => void): () => void {
    return this.notifications.onUrgent(() => listener());
  }

  /**
   * Characters of the tool definitions sent with every request (name,
   * description, JSON schema), for estimator calibration. Cached by tool count:
   * the tool array is append-only.
   */
  private toolDefinitionChars(): number {
    if (this.toolCharsCache?.count === this.tools.length) return this.toolCharsCache.chars;
    let chars = 0;
    for (const tool of this.tools) {
      chars += tool.name.length + tool.description.length;
      try {
        chars += JSON.stringify(resolveToolSchema(tool)).length;
      } catch {
        // A schema that cannot be serialized is not sent either.
      }
    }
    this.toolCharsCache = { count: this.tools.length, chars };
    return chars;
  }

  /** True while an urgent background alert is waiting to be delivered. */
  hasPendingBackgroundAlert(): boolean {
    return this.notifications.hasUrgent();
  }

  /** Monotonic count of human-originated prompts this session has run. */
  getHumanPromptSeq(): number {
    return this.humanPromptSeq;
  }

  /**
   * Start a run from pending background notifications, for a session that had
   * already finished its turn. The notifications become one hidden runtime
   * message (never shown as something the user typed), and the agent decides
   * whether they need action. Returns false, starting nothing, when no urgent
   * alert is pending — a live run may have delivered it in the meantime.
   */
  async continueFromNotifications(): Promise<boolean> {
    if (!this.notifications.hasUrgent()) return false;
    this.prewarmController?.abort();
    await this.settlePostTurnCompaction();
    await this.adoptDeferredCheckpointBeforePrompt();
    const notified = this.notifications.drain();
    if (notified.length === 0) return false;
    const message: Message = {
      role: "user",
      content: buildIdleWakeNotificationText(notified.map((entry) => entry.text)),
      provenance: { source: "runtime", kind: "notification", visibility: "hidden" },
    };
    log("INFO", "notifications", "Starting a run from background alerts", {
      count: String(notified.length),
    });
    this.messages.push(message);
    await this.persistMessage(message);
    this.lastPersistedIndex = this.messages.length;
    await this.runLoop();
    return true;
  }

  /** This session's sub-agents (workers), newest-state, including ones restored after a restart. */
  listSubAgents(): SubAgentSnapshot[] {
    return this.subAgentManager?.list() ?? [];
  }

  /** Interrupt every working sub-agent, even with no turn running (a host stopping its own work). */
  async interruptSubAgents(): Promise<void> {
    await this.subAgentManager?.interruptAll();
  }

  /** Snapshot of background processes (bash run_in_background), newest-state. */
  listBackgroundProcesses(): BackgroundProcess[] {
    return this.processManager?.list() ?? [];
  }

  /**
   * Start a background process on the host's behalf (a new worktree's setup),
   * listed with the agent's own background tasks. Null without a process manager.
   */
  async startBackgroundProcess(
    command: string,
    cwd = this.cwd,
  ): Promise<{ id: string; pid: number } | null> {
    if (this.opts.investigationId || !this.processManager) return null;
    const started = await this.processManager.start(command, cwd);
    return { id: started.id, pid: started.pid };
  }

  /**
   * Type into a background process (a `flutter run` taking `r` for hot reload).
   * Returns a human-readable status string.
   */
  async sendBackgroundInput(id: string, input: string): Promise<string> {
    if (!this.processManager) return `No background process with id "${id}"`;
    return this.processManager.sendInput(id, input);
  }

  /** True while an edit or write tool call is running: files may be half-changed. */
  isWritingFiles(): boolean {
    return this.writingToolCalls.size > 0;
  }

  /** Stop a background process by id. Returns a human-readable status string. */
  async killBackgroundProcess(id: string): Promise<string> {
    if (!this.processManager) return `No background process with id "${id}"`;
    return this.processManager.stop(id);
  }

  /**
   * Force-stop every background process tree, synchronously. Background
   * commands run in their own process group, so the daemon's group kill on
   * quit never reaches them: this is the only thing that does. Callers on a
   * shutdown deadline run it before awaiting anything that can hang.
   */
  /** The `browser` tool's Chromium (local sessions only), for the app's live view. */
  getBrowserManager(): BrowserManager | undefined {
    return this.browserManager;
  }

  stopBackgroundProcesses(): void {
    this.processManager?.shutdownAll();
    // Synchronous, so app quit stops Claude Code even when later teardown hangs.
    this.closeClaudeCodeLive("shutdown");
  }

  /** Replace a host-owned system prompt in place without resetting conversation history. */
  setCustomSystemPrompt(systemPrompt: string, promptCacheKeyPrefix?: string): void {
    this.customSystemPrompt = systemPrompt;
    this.baseSystemPrompt = systemPrompt;
    this.opts.systemPrompt = systemPrompt;
    if (promptCacheKeyPrefix) this.opts.promptCacheKeyPrefix = promptCacheKeyPrefix;
    const content = this.withSystemPromptTail(systemPrompt);
    if (this.messages[0]?.role === "system") {
      this.messages[0] = { role: "system", content };
    } else {
      this.messages.unshift({ role: "system", content });
    }
  }

  /**
   * Toggle plan mode: flips the shared ref (so tools enforce read-only
   * restrictions) and rebuilds the system prompt in place so the model is told
   * about the mode change on its next turn. No-op when a custom system prompt
   * is in force (the host owns the prompt then).
   */
  async setPlanMode(active: boolean): Promise<void> {
    this.planModeRef.current = active;
    // Plan mode always ends with `exit_plan`; a deferred one must be callable
    // without a tool_search turn. Append-only, like any promotion.
    if (active && !this.tools.some((t) => t.name === "exit_plan")) {
      this.tools.push(...this.mcp.promote(["exit_plan"]));
    }
    // Entering plan mode discards any prior approved-plan contract (a new plan
    // is about to be drafted); exiting keeps it (set explicitly via accept).
    if (active) this.approvedPlanPath = undefined;
    await this.applyPlanStateChange();
  }

  /**
   * Bake an approved plan into the system prompt so the model is told to emit
   * `[DONE:n]` markers as it completes each step (the contract the UI's
   * plan-progress widget reads). Pass `undefined` to clear it. No-op when a
   * custom system prompt is in force (the host owns the prompt then).
   */
  async setApprovedPlan(approvedPlanPath: string | undefined): Promise<void> {
    this.approvedPlanPath = approvedPlanPath;
    await this.applyPlanStateChange();
  }

  /**
   * Before the conversation starts, render plan state into the prompt. After,
   * the prompt is a cached prefix: queue an appended notice instead, so the
   * cached bytes stay identical (a rebuild re-sent the whole history).
   */
  private async applyPlanStateChange(): Promise<void> {
    if (this.customSystemPrompt || this.agentPrompt !== undefined) return;
    if (!this.messages.some((message) => message.role !== "system")) {
      this.pendingPlanNotice = null;
      await this.rebuildSystemPromptInPlace();
      return;
    }
    const state: PlanPromptState = {
      planMode: this.planModeRef.current,
      approvedPlanPath: this.approvedPlanPath,
    };
    const message = await buildPlanStateMessage(this.seenPlanState, state, [
      ...this.tools.map((t) => t.name),
      ...this.deferredBuiltinToolNames,
    ]);
    this.pendingPlanNotice = message ? { message, state } : null;
  }

  /** The plan notice to append now, if any (pending, or a compacted-away one). */
  private takePlanNotice(): Message | null {
    if (this.pendingPlanNotice) {
      const { message, state } = this.pendingPlanNotice;
      this.pendingPlanNotice = null;
      this.seenPlanState = state;
      this.lastPlanNotice = message;
      return message;
    }
    if (
      this.lastPlanNotice &&
      !samePlanState(this.seenPlanState, this.promptPlanState) &&
      !this.messages.includes(this.lastPlanNotice)
    ) {
      const again: Message = { ...this.lastPlanNotice };
      this.lastPlanNotice = again;
      return again;
    }
    return null;
  }

  /** Extra workspace roots added with `/add-dir`, in the order added. */
  getAdditionalRoots(): string[] {
    return [...this.additionalRoots];
  }

  /**
   * The custom `.gg/commands` slash commands this session can run: the
   * project's, then those of every added root (a goal's attached repos too).
   * Read fresh, so a new command file is picked up without a restart.
   */
  loadCustomCommands(): Promise<CustomCommand[]> {
    return loadWorkspaceCustomCommands([this.cwd, ...this.additionalRoots]);
  }

  /**
   * Add another workspace root. Tools already accept absolute paths, so this
   * only widens the write guard and tells the model the root exists. Rebuilding
   * the system prompt costs one cache-miss turn — the alternative (an uncached
   * suffix) would drift from the tool behaviour it describes.
   *
   * @returns the resolved root, or an error message for the user.
   */
  async addDirectory(
    dir: string,
  ): Promise<{ ok: true; root: string } | { ok: false; error: string }> {
    const resolved = path.resolve(this.cwd, dir.replace(/^~(?=[/\\]|$)/, os.homedir()));
    let stat: Stats;
    try {
      stat = await fs.stat(resolved);
    } catch {
      return { ok: false, error: `Not found: ${resolved}` };
    }
    if (!stat.isDirectory()) return { ok: false, error: `Not a directory: ${resolved}` };

    const covered = [this.cwd, ...this.additionalRoots].some((root) => {
      const relative = path.relative(path.resolve(root), resolved);
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    });
    if (covered) return { ok: false, error: `Already in the workspace: ${resolved}` };

    // Drop roots the new one subsumes so the list stays minimal.
    this.additionalRoots = this.additionalRoots.filter((root) => {
      const relative = path.relative(resolved, path.resolve(root));
      return relative.startsWith("..") || path.isAbsolute(relative);
    });
    this.additionalRoots.push(resolved);
    await this.refreshPromptForRoots();
    return { ok: true, root: resolved };
  }

  /** Remove an exact root previously added with `/add-dir`. */
  async removeDirectory(
    dir: string,
  ): Promise<{ ok: true; root: string } | { ok: false; error: string }> {
    const resolved = path.resolve(this.cwd, dir.replace(/^~(?=[/\\]|$)/, os.homedir()));
    const index = this.additionalRoots.findIndex((root) => path.resolve(root) === resolved);
    if (index === -1) {
      return { ok: false, error: `Not an additional workspace root: ${resolved}` };
    }

    this.additionalRoots.splice(index, 1);
    await this.refreshPromptForRoots();
    return { ok: true, root: resolved };
  }

  /**
   * Name a root change in the prompt only while there is no conversation yet.
   * Mid-conversation the env-delta note tells the model instead: the roots sit
   * in the Environment section, and rewriting it would invalidate every cached
   * message after it (a goal attaching a folder re-sent ~75k tokens).
   */
  private async refreshPromptForRoots(): Promise<void> {
    if (this.messages.some((message) => message.role !== "system")) return;
    await this.rebuildSystemPromptInPlace();
  }

  /**
   * Names to advertise as available-on-demand. A tool the model already
   * promoted lives in `this.tools` and carries its own schema, so it drops out
   * of the index rather than being listed twice.
   */
  private deferredToolNamesForPrompt(liveNames: readonly string[]): string[] {
    if (this.deferredBuiltinToolNames.length === 0) return [];
    const live = new Set(liveNames);
    return this.deferredBuiltinToolNames.filter((name) => !live.has(name));
  }

  /**
   * The environment about to be rendered into a prompt, remembered as the
   * truth the model has been told. Pairs with the env-delta hook: whatever the
   * prompt states, the model is only corrected when reality moves away from it.
   */
  private recordRenderedEnvironment(): SystemPromptEnvironment {
    const environment = this.promptEnvironment();
    // The prompt never states whether the user is away, so a rebuild hasn't told the model.
    // Same for TLDR mode: only the env-delta note carries it.
    this.promptedEnvironment = { ...environment, userAway: undefined, tldr: undefined };
    this.renderedEnvironment = this.promptedEnvironment;
    return environment;
  }

  /** The prompt or history was replaced: count as told only what the two still say. */
  private resyncToldEnvironment(): void {
    this.renderedEnvironment = { ...this.promptedEnvironment, ...toldByNotes(this.messages) };
  }

  /**
   * Environment changes since the last run, placed before the prompt: sent as steering,
   * a note can miss Claude Code's running turn and get a second reply of its own.
   * TLDR rules repeat with every prompt, because replies grow as the note ages.
   */
  private async announceEnvironment(): Promise<void> {
    const current = this.promptEnvironment();
    const note = buildEnvDeltaMessage(
      this.tldr ? { ...this.renderedEnvironment, tldr: undefined } : this.renderedEnvironment,
      current,
    );
    if (!note) return;
    this.renderedEnvironment = current;
    this.messages.push(note);
    await this.persistMessage(note);
    this.lastPersistedIndex = this.messages.length;
  }

  // Unattended runs use an env-delta note, independent of individual phone messages.
  setUserAway(reason: UserAwayReason | null): void {
    this.userAway = reason ?? undefined;
  }

  /** TLDR mode (app Tools popover); heard as an env-delta note with every prompt while on. */
  setTldr(on: boolean): void {
    this.tldr = on;
  }

  /** Environment facts that vary per session rather than per host. */
  private promptEnvironment(): SystemPromptEnvironment {
    const networkAllow =
      this.settingsManager.get("networkMode") === "allowlist"
        ? this.settingsManager.get("networkAllow")
        : [];
    return {
      additionalRoots: this.additionalRoots,
      networkAllow,
      projectFiles: this.projectFiles,
      knowledgeIndex: this.knowledgeIndex ?? null,
      ...(this.userAway ? { userAway: this.userAway } : {}),
      ...(this.tldr ? { tldr: true } : {}),
    };
  }

  /**
   * Build the stable system-prompt prefix for the current tool set and state.
   *
   * Three modes, in precedence order: a full replacement (`systemPrompt`), a
   * composed sub-agent prompt (`agentPrompt` — agent body plus Tools, project
   * context, return contract and Environment), or the standard prompt.
   */
  private async buildBasePrompt(planMode: boolean, approvedPlanPath?: string): Promise<string> {
    if (this.customSystemPrompt) return this.customSystemPrompt;
    // Listed once: a rebuild (plan mode, /add-dir, compaction) must not churn the
    // prompt as the agent adds files.
    if (this.projectFiles === undefined) {
      const pending = this.projectFilesPending;
      this.projectFilesPending = undefined;
      this.projectFiles = await (pending ?? listProjectFiles(this.cwd));
    }
    // Read once and kept, so rebuilds stay byte-stable; changes arrive as an update note.
    if (this.knowledgeIndex === undefined) {
      this.knowledgeIndex = this.knowledgeApplies() ? await readKnowledgeIndex(this.cwd) : null;
    }
    const toolNames = this.tools.map((tool) => tool.name);
    const deferredToolNames = this.deferredToolNamesForPrompt(toolNames);
    // A missing Claude Code binary fails the run itself with a clear message, not the prompt build.
    const deferredNeedSearch =
      deferredToolNames.length > 0 && (await this.claudeCodeProcess().then(Boolean, () => false));
    // Whatever is rendered now is what the model has been told.
    this.announcedLanguages = new Set(this.activeLanguages);
    if (this.agentPrompt !== undefined) {
      return buildSubAgentSystemPrompt(this.agentPrompt, {
        cwd: this.cwd,
        toolNames,
        deferredToolNames,
        deferredNeedSearch,
        context: this.opts.agentContext,
        role: this.opts.agentRole,
        environment: this.recordRenderedEnvironment(),
        contextLimits: this.contextLimits,
        ...(this.languagesApply() ? { activeLanguages: this.activeLanguages } : {}),
      });
    }
    return buildSystemPrompt(
      this.cwd,
      this.skills,
      planMode,
      approvedPlanPath,
      toolNames,
      this.activeLanguages,
      this.provider,
      this.recordRenderedEnvironment(),
      deferredToolNames,
      this.contextLimits,
      deferredNeedSearch,
    );
  }

  /**
   * Bring the system prompt to the exact state the next provider request will
   * send. Shared by real runs and {@link prewarm} so both see one prefix.
   *
   * Languages are re-detected at each task boundary. Before the first reply
   * nothing is cached worth keeping, so a new language simply rebuilds the
   * prompt. After that the prompt is a cached prefix and is left alone: the
   * new language is announced by {@link announceNewLanguages} instead.
   */
  private async prepareSystemPromptForRequest(): Promise<void> {
    if (this.refreshActiveLanguages() && !this.hasReply()) {
      await this.rebuildSystemPromptInPlace();
    }
    this.refreshSystemPromptTail();
  }

  private hasReply(): boolean {
    return this.messages.some((m) => m.role === "assistant");
  }

  /**
   * Give the model verify commands for languages that appeared after its prompt
   * was cached (e.g. the previous task scaffolded a TypeScript project), as a
   * hidden message appended to the history rather than a prompt re-render that
   * would throw away the whole cache. Runs just before a new user message is
   * added, so the user's request stays the last thing the model reads and the
   * update is saved in order with the rest of the conversation.
   */
  private async announceNewLanguages(): Promise<void> {
    await this.syncMcpConfigIfChanged();
    const mcpNotice = this.takeMcpNotice();
    if (mcpNotice) {
      this.messages.push(mcpNotice);
      await this.persistMessage(mcpNotice);
      this.lastPersistedIndex = this.messages.length;
    }
    const planNotice = this.takePlanNotice();
    if (planNotice) {
      this.messages.push(planNotice);
      await this.persistMessage(planNotice);
      this.lastPersistedIndex = this.messages.length;
      log("INFO", "session", "Appended plan state update instead of rebuilding the prompt");
    }
    await this.announceEnvironment();
    await this.announceKnowledgeChange();
    if (!this.hasReply()) return; // the next request rebuilds the prompt instead
    this.refreshActiveLanguages();
    const fresh = new Set(
      [...this.activeLanguages].filter((id) => !this.announcedLanguages.has(id)),
    );
    if (fresh.size === 0) return;
    for (const id of fresh) this.announcedLanguages.add(id);
    const update = buildLanguageUpdateMessage(fresh, this.cwd);
    if (!update) return;
    this.messages.push(update);
    await this.persistMessage(update);
    this.lastPersistedIndex = this.messages.length;
    log("INFO", "language", "Appended verify commands for new languages", {
      added: [...fresh].join(","),
    });
  }

  /** Append the knowledge index when it changed since the model was last told. */
  private async announceKnowledgeChange(): Promise<void> {
    if (this.knowledgeIndex === undefined || !this.knowledgeApplies()) return;
    const current = await readKnowledgeIndex(this.cwd);
    if (current === this.knowledgeIndex) return;
    this.knowledgeIndex = current;
    const update = buildKnowledgeUpdateMessage(current);
    this.messages.push(update);
    await this.persistMessage(update);
    this.lastPersistedIndex = this.messages.length;
    log("INFO", "session", "Appended project knowledge update instead of rebuilding the prompt", {
      present: current !== null,
    });
  }

  /** Project knowledge rides with project context: never in a verbatim prompt or a no-context agent. */
  private knowledgeApplies(): boolean {
    if (this.customSystemPrompt) return false;
    return this.agentPrompt === undefined || (this.opts.agentContext ?? "project") === "project";
  }

  /**
   * Whether this session renders language packs: the standard prompt, and a
   * code-writing child (a sub-agent prompt with project context). A verbatim
   * custom prompt never does, nor do user-facing specialist agents (Motion,
   * goals) or recon children without project context.
   */
  private languagesApply(): boolean {
    if (this.customSystemPrompt) return false;
    if (this.agentPrompt === undefined) return true;
    return (
      (this.opts.agentRole ?? "subagent") === "subagent" &&
      (this.opts.agentContext ?? "project") === "project"
    );
  }

  /** Add newly detected project languages. Returns true when the set grew. */
  private refreshActiveLanguages(): boolean {
    if (!this.languagesApply()) return false;
    let grew = false;
    try {
      for (const id of detectLanguages(this.cwd)) {
        if (this.activeLanguages.has(id)) continue;
        this.activeLanguages.add(id);
        grew = true;
      }
    } catch (err) {
      log("WARN", "language", `Language detection failed: ${(err as Error).message}`);
      return false;
    }
    if (grew) {
      log("INFO", "language", "Languages active", {
        active: [...this.activeLanguages].join(","),
      });
    }
    return grew;
  }

  /** Rebuild messages[0] from current plan-mode + approved-plan state. */
  private async rebuildSystemPromptInPlace(): Promise<void> {
    // A full replacement is verbatim by contract — there is nothing to rebuild.
    // A composed agent prompt still must be: its Tools section has to follow
    // late-arriving MCP tools, or a compacted child loses tools it can call.
    if (this.customSystemPrompt) return;
    const rebuilt = await this.buildBasePrompt(this.planModeRef.current, this.approvedPlanPath);
    this.resyncToldEnvironment();
    this.baseSystemPrompt = rebuilt;
    this.promptPlanState = {
      planMode: this.planModeRef.current,
      approvedPlanPath: this.approvedPlanPath,
    };
    this.seenPlanState = this.promptPlanState;
    this.pendingPlanNotice = null;
    this.lastPlanNotice = null;
    const content = this.withSystemPromptTail(rebuilt);
    if (this.messages[0]?.role === "system") {
      this.messages[0] = { role: "system", content };
    } else {
      this.messages.unshift({ role: "system", content });
    }
  }

  /**
   * Compose the system message: stable prefix, then everything volatile behind
   * the `<!-- uncached -->` marker that providers split on for cache control.
   *
   * Anything that varies with the live model/provider/thinking level belongs in
   * the tail. Putting it in the prefix means every model switch rewrites cached
   * bytes and the next turn pays a full cache write instead of a read.
   */
  private withSystemPromptTail(basePrompt: string): string {
    const tailParts: string[] = [];
    const orchestration = this.orchestrationPolicyTail();
    if (orchestration) tailParts.push(orchestration);
    const hostTail = this.opts.getSystemPromptTail?.();
    if (hostTail) tailParts.push(hostTail);
    if (tailParts.length === 0) return basePrompt;
    return `${basePrompt}\n\n<!-- uncached -->\n${tailParts.join("\n\n")}`;
  }

  /**
   * Sol/Terra async-orchestration guidance for the CURRENT model and thinking
   * level. Per-switch volatile by definition, so it is rendered as a tail part
   * rather than spliced into the cached prefix.
   */
  private orchestrationPolicyTail(): string {
    if (this.opts.orchestrationPrompt === false) return "";
    return applyAsyncSubagentPolicy(
      "",
      this.provider,
      this.model,
      this.thinkingLevel,
      // Deferred spawn_agent/wait_agent are one call away (resolveTool loads
      // them on first use), so the policy must still see them.
      [...this.tools.map((tool) => tool.name), ...this.deferredBuiltinToolNames],
    ).trim();
  }

  /**
   * Re-render the uncached tail of messages[0] in place. The cached prefix is
   * byte-identical afterwards, so this is safe to call on every model /
   * thinking-level change.
   */
  private refreshSystemPromptTail(): void {
    const content = this.withSystemPromptTail(this.baseSystemPrompt);
    if (this.messages[0]?.role === "system") {
      if (this.messages[0].content === content) return;
      this.messages[0] = { role: "system", content };
    } else {
      this.messages.unshift({ role: "system", content });
    }
  }

  getMessages(): Message[] {
    return this.messages;
  }

  // Never put the expanded display transcript back into the model's context.
  getDisplayHistory(): Promise<TranscriptSource> {
    return restoreDisplayHistory(this.sessionManager, this.sessionPath, this.sessionHeader, this);
  }

  /** Epoch ms the message was recorded, when known. */
  getMessageTime(message: Message): number | undefined {
    return messageTime(message);
  }

  getTurnMetrics(): TurnMetricPayload[] {
    return this.markers.getTurnMetrics();
  }

  private async persistTurnMetric(event: AgentTurnEndEvent): Promise<void> {
    if (event.stopReason === "error") this.cacheDiagnostics.discardAttempt();
    const cache = this.cacheDiagnostics.complete(event.usage, event.timing);
    if (cache) {
      log("INFO", "cache", "Context cache outcome", {
        sessionId: this.sessionId || this.transportSessionId,
        provider: this.provider,
        model: this.model,
        data: JSON.stringify(cache),
      });
    }
    if (event.stopReason !== "error") this.watchCache(event, cache);
    const payload: TurnMetricPayload = {
      version: 1,
      turn: event.turn,
      provider: this.provider,
      model: this.model,
      stopReason: event.stopReason,
      usage: { ...event.usage },
      timing: { ...event.timing },
      cost: {
        status: "unavailable",
        reason: "No authoritative effective-dated provider pricing is available",
      },
    };
    this.markers.addTurnMetric(payload);
    // Internal diagnostics piggyback on the authoritative per-turn metric —
    // one source of truth, and the record flushes to disk every turn.
    this.diagnosticsRecorder?.recordTurnMetric(payload);
    await this.markers.persistTurnMetric(payload);
  }

  /** Warn the chat (once per model) when the prompt cache keeps missing for no known reason. */
  private watchCache(event: AgentTurnEndEvent, report: CacheUsageReport | undefined): void {
    const warning = this.cacheWatch.observe({
      provider: this.provider,
      model: this.model,
      modelName: getModel(this.model)?.name,
      at: Date.now(),
      usage: event.usage,
      route: this.claudeCodeRunActive ? "claude_code" : "api",
      ...(report ? { report } : {}),
    });
    if (!warning) return;
    log("WARN", "cache", "Prompt cache keeps missing", {
      sessionId: this.sessionId || this.transportSessionId,
      provider: warning.provider,
      model: warning.model,
      reusePercent: warning.reusePercent,
      turns: warning.turns,
      promptTokens: warning.promptTokens,
    });
    this.eventBus.emit("cache_warning", warning);
  }

  /** Ken Kai (mentor) turns recorded against this session, in record order. Used
   *  by the host to interleave Ken's advisory exchanges back into the transcript
   *  on resume. Never part of the LLM message history. */
  getKenTurns(): KenTurnPayload[] {
    return this.markers.getKenTurns();
  }

  /** Autopilot verdict markers recorded against this session, in record order.
   *  Used by the host to interleave the auto-review loop's markers back into
   *  the transcript on resume, mirroring `getKenTurns`. */
  getAutopilotMarkers(): AutopilotMarkerPayload[] {
    return this.markers.getAutopilotMarkers();
  }

  /** Non-system messages that are actually on disk. Transcript markers anchor
   *  against this (not the in-memory list, which can run ahead after a failed
   *  run), so hosts computing marker-derived values must use the same base. */
  getPersistedTranscriptCount(): number {
    return this.persistedTranscriptCount();
  }

  /**
   * Rebase every transcript anchor (Ken turns, autopilot verdicts, app markers)
   * onto a freshly compacted message list. Called right after `this.messages`
   * is replaced and before the markers are re-persisted into the continuation
   * file, so the new file carries positions that match its own transcript.
   */
  private remapMarkerAnchors(remap: CompactionAnchorRemap | undefined): void {
    this.markers.remapAnchors(remap);
  }

  /**
   * Record one Ken Kai (mentor agent) turn against this build session: the
   * user's question + Ken's reply. Kept in memory for the live transcript and
   * persisted as a `custom` entry (parentId null, so it's never on the message
   * DAG and never seen by the LLM, and can't race the build session's leaf while
   * Ken runs concurrently). `afterMessageCount` anchors it among the messages so
   * the host can interleave it chronologically. No-op persistence for transient
   * sessions (kept in memory only). Best-effort: a write failure is swallowed by
   * appendEntry's own handling.
   */
  async persistKenTurn(
    question: string,
    reply: string,
    source?: KenTurnPayload["source"],
  ): Promise<void> {
    await this.markers.recordKenTurn(question, reply, this.persistedTranscriptCount(), source);
  }

  /**
   * Record one autopilot verdict marker (prompted / done / human / capped)
   * against this build session. Kept in memory for the live transcript and
   * persisted as a `custom` entry (parentId null, same as Ken turns) so a
   * resumed session renders the exact same Ken bubble the live run showed
   * instead of dropping the marker or falling back to a raw verdict string.
   * No-op persistence for transient sessions (kept in memory only).
   */
  getVerificationEvidence(): VerificationEvidence[] {
    return this.verificationGate.evidence();
  }

  /** Current request activity, separate from persistent workspace verification debt. */
  getRunVerificationActivity(): {
    changed: boolean;
    checked: boolean;
    evidence: VerificationEvidence[];
  } {
    return {
      changed: this.verificationGate.changedThisRun,
      checked: this.verificationGate.checkedThisRun,
      evidence: this.verificationGate.evidence("run"),
    };
  }

  getVerificationProblem(): string | null {
    return this.verificationTracker.verificationProblem();
  }

  private async persistCompletionReviewState(): Promise<void> {
    if (!this.sessionPath || !this.opts.completionReview) return;
    await this.sessionManager.appendEntry(this.sessionPath, {
      type: "custom",
      kind: COMPLETION_REVIEW_STATE_KIND,
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      data: this.opts.completionReview.snapshot(),
    });
  }

  /**
   * A chat row saying where this conversation now works ("Opened on branch x in
   * its own worktree"), live and on every later restore of the transcript.
   */
  noteCheckout(text: string): void {
    this.eventBus.emit("checkout_notice", { text });
    void this.persistAppMarker("checkout", { text }).catch(() => {});
  }

  /** The branch and checkout this conversation last recorded, or null. */
  getCheckoutRecord(): CheckoutRecord | null {
    return this.checkoutRecord;
  }

  /**
   * Remember the branch this conversation is on, so resuming it later opens
   * that branch (see core/checkout-record.ts). Unchanged records write nothing.
   */
  async recordCheckout(record: CheckoutRecord): Promise<void> {
    const previous = this.checkoutRecord;
    if (previous?.branch === record.branch && previous.cwd === record.cwd) return;
    this.checkoutRecord = { ...record };
    await this.persistCheckoutRecord();
  }

  private async persistCheckoutRecord(): Promise<void> {
    if (!this.sessionPath || !this.checkoutRecord) return;
    const entry: CustomEntry = {
      type: "custom",
      kind: CHECKOUT_RECORD_KIND,
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      data: { ...this.checkoutRecord },
    };
    await this.sessionManager.appendEntry(this.sessionPath, entry);
  }

  private async persistVerificationState(): Promise<void> {
    if (this.opts.completionReview) await this.persistCompletionReviewState();
    if (!this.sessionPath) return;
    const entry: CustomEntry = {
      type: "custom",
      kind: VERIFICATION_STATE_KIND,
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      data: {
        ...this.verificationGate.snapshot(),
        unknown: this.getVerificationProblem() !== null,
      },
    };
    await this.sessionManager.appendEntry(this.sessionPath, entry);
  }

  async persistAutopilotMarker(
    phase: AutopilotMarkerPayload["phase"],
    extra?: { reason?: string; body?: string },
  ): Promise<void> {
    await this.markers.recordAutopilotMarker(phase, extra, this.persistedTranscriptCount());
  }

  /** App transcript markers recorded against this session, in record order.
   *  Used by the host to interleave display-only rows (plan banner, task
   *  header, errors, user-bubble hints) back into the transcript on resume. */
  getAppMarkers(): AppMarkerPayload[] {
    return this.markers.getAppMarkers();
  }

  /**
   * Record one app transcript marker (display-only row) against this session.
   * Same treatment as autopilot markers: kept in memory for the live
   * transcript, persisted as a `custom` entry (parentId null, never on the
   * message DAG) so a resumed session shows the identical row. `anchorOffset`
   * shifts the recorded `afterMessageCount` — pass +1 for a marker that should
   * attach to the user message about to be pushed by the imminent prompt.
   * No-op persistence for transient sessions.
   */
  async persistAppMarker(
    kind: AppMarkerPayload["kind"],
    data: Record<string, unknown>,
    anchorOffset = 0,
  ): Promise<void> {
    await this.markers.recordAppMarker(kind, data, this.persistedTranscriptCount() + anchorOffset);
  }

  /**
   * Open the run journal for one `RunLifecycle` generation.
   *
   * Never throws and never blocks the run: a session with no file (transient
   * children) writes nothing, and a write failure just means the run isn't
   * journalled — which is strictly better than failing the run over it.
   */
  async persistRunStarted(generation: number): Promise<void> {
    if (!this.sessionPath) return;
    await this.sessionManager.appendRunStarted(this.sessionPath, {
      version: 1,
      generation,
      startedAt: new Date().toISOString(),
      afterMessageCount: this.persistedTranscriptCount(),
      pid: process.pid,
    });
  }

  /** Close the run journal. Its absence is what marks a run as crashed. */
  async persistRunFinished(generation: number, outcome: RunOutcome): Promise<void> {
    if (!this.sessionPath) return;
    await this.sessionManager.appendRunFinished(this.sessionPath, {
      version: 1,
      generation,
      outcome,
    });
  }

  /**
   * Rewrite a draft prompt into a tighter, terminology-correct version using
   * the ACTIVE provider/model. A stateless one-off LLM call (no agent loop, no
   * tools, no session mutation) — safe to run even mid-run. Returns the plain
   * enhanced text plus typed segments marking each corrected term. Errors throw
   * so the caller can surface them.
   */
  async enhancePrompt(text: string): Promise<EnhanceResult> {
    if (!text.trim()) return { enhanced: text, segments: [{ kind: "text", text }] };
    // Keep credentials and settings on the model selected at click time, even
    // if the user switches models while credential resolution is pending.
    const { provider, model, thinkingLevel, baseUrl } = this;
    const settings = this.compactionSettings();
    const requestedTokens = this.maxTokens;
    const claudeCode = await this.claudeCodeProcess();
    const creds: { accessToken: string; accountId?: string; baseUrl?: string } = claudeCode
      ? { accessToken: "" }
      : await this.authStorage.resolveCredentials(provider, {
          storageKeys: this.currentAuthStorageKeys(),
        });
    const maxTokens = outputCapForRequest({
      provider,
      model,
      maxTokens: requestedTokens,
      ...settings,
      claudeCode: Boolean(claudeCode),
      accountId: creds.accountId,
    });
    // Cheap, best-effort stack detection from the project root so terminology is
    // idiomatic to the user's stack. Never throws (returns "" on any failure).
    let stack = "";
    try {
      stack = detectProjectStack(this.cwd);
    } catch {
      /* detection is best-effort — fall back to no stack hint */
    }
    return enhancePrompt({
      provider,
      model,
      thinking: thinkingLevel,
      maxTokens,
      prompt: text,
      stack,
      apiKey: creds.accessToken,
      baseUrl: baseUrl ?? creds.baseUrl,
      accountId: creds.accountId,
      signal: this.opts.signal,
      ...(claudeCode
        ? {
            complete: (messages: Message[]) =>
              claudeCodeComplete({
                ...claudeCode,
                model,
                messages,
                thinking: thinkingLevel,
                signal: this.opts.signal,
              }),
          }
        : {}),
    });
  }

  /** A commit message for `diff`, on the active model (the Git panel's ship button). */
  async writeCommitMessage(diff: string): Promise<CommitMessage> {
    const { provider, model, thinkingLevel, baseUrl } = this;
    const settings = this.compactionSettings();
    const requestedTokens = this.maxTokens;
    const claudeCode = await this.claudeCodeProcess();
    const creds: { accessToken: string; accountId?: string; baseUrl?: string } = claudeCode
      ? { accessToken: "" }
      : await this.authStorage.resolveCredentials(provider, {
          storageKeys: this.currentAuthStorageKeys(),
        });
    const maxTokens = outputCapForRequest({
      provider,
      model,
      maxTokens: requestedTokens,
      ...settings,
      claudeCode: Boolean(claudeCode),
      accountId: creds.accountId,
    });
    return writeCommitMessage({
      provider,
      model,
      thinking: thinkingLevel,
      maxTokens,
      diff,
      apiKey: creds.accessToken,
      baseUrl: baseUrl ?? creds.baseUrl,
      accountId: creds.accountId,
      signal: this.opts.signal,
      ...(claudeCode
        ? {
            complete: (messages: Message[]) =>
              claudeCodeComplete({
                ...claudeCode,
                model,
                messages,
                thinking: thinkingLevel,
                signal: this.opts.signal,
              }),
          }
        : {}),
    });
  }

  /** Current reasoning/thinking level, or undefined when thinking is off. */
  getThinkingLevel(): ThinkingLevel | undefined {
    return this.thinkingLevel;
  }

  /** Set the reasoning/thinking level (undefined turns thinking off). Takes
   * effect on the next prompt, since the in-flight loop reads it at start. */
  setThinkingLevel(level: ThinkingLevel | undefined): void {
    this.thinkingLevel = level ?? getRequiredThinkingLevel(this.model);
    this.refreshSystemPromptTail();
  }

  async recordThinkingLevel(): Promise<void> {
    // A pending compaction may already have captured the old level for its new header.
    await this.settlePostTurnCompaction();
    if (!this.sessionPath) return;
    await this.sessionManager.appendEntry(this.sessionPath, {
      type: "thinking_level_change",
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      level: this.thinkingLevel ?? "off",
    });
  }

  /** Replace the abort signal (e.g. after cancellation). */
  setSignal(signal: AbortSignal): void {
    this.opts = { ...this.opts, signal };
    this.bindManagerCancellation(signal);
  }

  private bindManagerCancellation(signal: AbortSignal | undefined): void {
    this.managerAbortSignal?.removeEventListener("abort", this.managerAbortHandler);
    this.managerAbortSignal = signal;
    signal?.addEventListener("abort", this.managerAbortHandler, { once: true });
    if (signal?.aborted) this.managerAbortHandler();
  }

  private runLoopDepth = 0;
  /** File-writing tool calls in flight (edit, write), by call id. */
  private readonly writingToolCalls = new Set<string>();
  private lastRealRequestAt = 0;
  private lastPrewarmAt = 0;
  /** Last connection pre-open per provider origin (see {@link preconnect}). */
  private readonly preconnectedAt = new Map<string, number>();

  /**
   * Fire-and-forget: open the TLS connection to the active provider before the
   * first request, through the shared keep-alive pool. Zero tokens — an
   * unauthenticated HEAD; skipped for local endpoints and throttled per origin.
   * Transient sessions (one-shot tools) and test runs never touch the network here.
   */
  private preconnect(): void {
    const enabled = this.opts.preconnect ?? (this.opts.transient !== true && !process.env.VITEST);
    if (!enabled) return;
    const provider = this.provider;
    void this.authStorage
      .resolveCredentials(provider, { storageKeys: this.currentAuthStorageKeys() })
      .then((creds) => {
        if (provider !== this.provider) return;
        preconnectProvider({
          provider,
          baseUrl: this.baseUrl ?? creds.baseUrl,
          accountId: creds.accountId,
          warmedAt: this.preconnectedAt,
          fetch: this.providerConnection.fetch,
        });
      })
      .catch(() => {});
  }
  private prewarmController: AbortController | null = null;
  /** Claude Code session that has seen this history (Claude subscription route). */
  private claudeCodeSession: ClaudeCodeSessionState | null = null;
  private releaseClaudeCodeTranscript: (() => void) | undefined;

  /** Keep the retention pass off the transcript this chat would resume. */
  private holdClaudeCodeTranscript(): void {
    this.releaseClaudeCodeTranscript?.();
    const sessionId = this.claudeCodeSession?.sessionId;
    this.releaseClaudeCodeTranscript = sessionId ? holdClaudeCodeTranscript(sessionId) : undefined;
  }
  /** This chat's running Claude Code process, reused while `key` (its start settings) matches. */
  private claudeCodeLive: { session: ClaudeCodeLiveSession; key: Record<string, string> } | null =
    null;

  /**
   * Context size between runs: the last provider usage plus messages appended
   * after it, or undefined when there is no usable sample (callers estimate).
   * Same measurement the pre-run compaction check makes.
   */
  private idleActiveContextTokens(): number | undefined {
    if (!this.providerContext) return undefined;
    const anchorIndex = this.messages.lastIndexOf(this.providerContext.anchor);
    if (anchorIndex < 0) {
      this.providerContext = null;
      return undefined;
    }
    return calculateActiveContextTokens(this.messages, {
      usage: this.providerContext.usage,
      pendingMessages: this.messages.slice(anchorIndex + 1),
    });
  }

  /**
   * Prune stale tool outputs in place once the context is big enough for the
   * freed tokens to be worth a cache rewrite (a larger share on a warm cache,
   * see pruneMinimumTokens). In-place mutation preserves usage anchors; the
   * retained usage is dropped since it counted the pruned content. Shared by
   * the in-flight context transform and prewarm so both send the same prefix.
   * Returns the freed tokens (0 when nothing was pruned).
   */
  private pruneToolOutputsIfDue(
    messages: Message[],
    activeTokens: number,
    targetTokens: number,
  ): number {
    if (!shouldPruneToolResults(activeTokens, targetTokens)) return 0;
    const cacheCold = this.getCacheExpiryStatus()?.expired ?? false;
    const pruneResult = pruneStaleToolResults(messages, {
      minimumTokens: pruneMinimumTokens(activeTokens, cacheCold, targetTokens),
    });
    if (!pruneResult.pruned) return 0;
    this.cacheDiagnostics.noteEdit("tool_prune", pruneResult.freedTokens);
    this.providerContext = null;
    this.pendingCacheAnchor = stablePrefixEnd(messages) ?? null;
    log("INFO", "compaction", "Pruned stale tool outputs", {
      prunedResults: String(pruneResult.prunedResults),
      compactedToolCalls: String(pruneResult.compactedToolCalls),
      freedTokens: String(pruneResult.freedTokens),
    });
    return pruneResult.freedTokens;
  }

  /**
   * Mark where the last prune made history stable (`Message.cacheAnchor`), so
   * the provider can keep a cache breakpoint there. Without it every prune on a
   * 5-min route re-sent everything after the last entry the tail's lookback
   * finds; in live sessions a prune freed ~24K tokens and re-wrote ~400K. gg-ai
   * decides per route whether the hint is used (not on 1-h routes). Returns
   * true when the anchor moved.
   */
  private applyPendingCacheAnchor(messages: Message[]): boolean {
    const next = this.pendingCacheAnchor;
    this.pendingCacheAnchor = null;
    if (!next || next === this.cacheAnchored || !messages.includes(next)) return false;
    if (this.cacheAnchored) delete this.cacheAnchored.cacheAnchor;
    next.cacheAnchor = true;
    this.cacheAnchored = next;
    return true;
  }

  /**
   * Apply the next request's context policy before warming: report when its
   * pre-run check will compact, otherwise prune now exactly as its first model
   * step would. The cache is cold here (prewarm only runs once it has lapsed),
   * so the prune uses the cold-cache floor, as the request would without the
   * prewarm; afterwards the warm cache's larger floor keeps that request from
   * pruning again. Prewarm is Anthropic-only, so the cached account id never
   * changes the window.
   */
  private prepareContextForPrewarm(): "compaction_due" | "ready" {
    if (!this.settingsManager.get("autoCompact")) return "ready";
    // A post-turn compaction is about to replace this history.
    if (this.postTurnCompaction) return "compaction_due";
    const policy = this.compactionPolicy(this.lastAccountId);
    const { contextWindow } = policy;
    const activeTokens = this.idleActiveContextTokens();
    if (
      Date.now() >= this.compactionRetryAfter &&
      shouldCompact(
        this.messages,
        contextWindow,
        policy.threshold,
        activeTokens,
        policy.targetTokens,
      )
    ) {
      return "compaction_due";
    }
    this.pruneToolOutputsIfDue(
      this.messages,
      activeTokens ?? calculateActiveContextTokens(this.messages),
      policy.targetTokens,
    );
    return "ready";
  }

  /**
   * Best-effort Anthropic prompt-cache prewarm before the user's next turn
   * (desktop app calls this on the first keystroke after opening a chat or an
   * idle pause). Sends the exact request prefix the next real turn will use —
   * same system/tools/thinking/cache options — with `max_tokens: 1`, so the
   * first real reply is a cache read instead of a cold write.
   */
  async prewarm(signal?: AbortSignal): Promise<{ ok: boolean; reason: string; usage?: Usage }> {
    // Claude Code keeps its own cache; there is no request prefix of ours to warm.
    if (await this.claudeCodeProcess().catch(() => null))
      return { ok: false, reason: "claude_code" };
    // Every provider: the user is typing, so the first request is seconds away.
    this.preconnect();
    if (this.provider !== "anthropic") return { ok: false, reason: "provider" };
    if (this.settingsManager?.get("cachePrewarm") === false) {
      return { ok: false, reason: "disabled" };
    }
    if (this.runLoopDepth > 0) return { ok: false, reason: "run_active" };
    if (this.prewarmController) return { ok: false, reason: "in_flight" };
    const cacheRetention = this.isSpeedOptimized() ? "long" : "short";
    const ttlMs = (cacheRetention === "long" ? 60 : 5) * 60_000;
    const now = Date.now();
    if (now - Math.max(this.lastPrewarmAt, this.lastRealRequestAt) < ttlMs) {
      return { ok: false, reason: "cache_fresh" };
    }
    // Same preparation as the real run, BEFORE copying history: otherwise the
    // warmed system block differs from the next request (language packs are
    // detected at run start) and everything after it misses the cache.
    await this.prepareSystemPromptForRequest();
    // The await above yields: re-check that no run or other prewarm began.
    if (this.runLoopDepth > 0) return { ok: false, reason: "run_active" };
    if (this.prewarmController) return { ok: false, reason: "in_flight" };
    // Warm what the next request will actually send. Its pre-run check compacts
    // an over-trigger history (rewriting the whole prefix, so warming now is
    // waste), and its first model step prunes stale tool outputs when due:
    // apply that same in-place prune now, so the request finds nothing left to
    // prune and the warmed prefix matches it. Measured with a live A/B: a 700K
    // session wrote its full history at the 1-h price here, then rewrote it on
    // the very next request.
    if (this.prepareContextForPrewarm() === "compaction_due") {
      return { ok: false, reason: "compaction_due" };
    }
    // End at the last user/tool message: the next real turn appends a new user
    // message after the trailing assistant reply, and its cache lookback hits
    // the entry written at this boundary. A request must end on a user turn.
    let end = this.messages.length;
    while (end > 0 && this.messages[end - 1]?.role === "assistant") end--;
    // The loop repairs tool pairing in place before every request; apply the
    // same repair to a copy so the warmed prefix is byte-identical to it.
    const messages = structuredClone(this.messages.slice(0, end));
    repairToolPairingAdjacent(messages);
    if (!messages.some((m) => m.role === "user" || m.role === "tool")) {
      return { ok: false, reason: "no_history" };
    }
    const tokens = estimateConversationTokens(messages);
    if (tokens < 4_000) return { ok: false, reason: "too_small" };

    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    this.prewarmController = controller;
    const started = Date.now();
    try {
      const creds = await this.authStorage.resolveCredentials(this.provider, {
        storageKeys: this.currentAuthStorageKeys(),
      });
      if (controller.signal.aborted || this.runLoopDepth > 0) {
        return { ok: false, reason: "aborted" };
      }
      const modelInfo = getModel(this.model);
      const result = stream({
        provider: this.provider,
        model: this.model,
        messages,
        tools: this.tools,
        deferredTools: this.deferredToolCatalog,
        webSearch: this.nativeWebSearchOn(),
        maxTokens: this.requestMaxTokens(creds.accountId),
        thinking: this.planModeRef.current
          ? clampThinkingForPlanMode(this.thinkingLevel)
          : this.thinkingLevel,
        ...(modelInfo?.thinkingLevels ? { thinkingLevels: modelInfo.thinkingLevels } : {}),
        apiKey: creds.accessToken,
        baseUrl: this.baseUrl ?? creds.baseUrl,
        accountId: creds.accountId,
        transportSessionId: this.sessionId || this.transportSessionId,
        cacheRetention,
        promptCacheKey: this.getPromptCacheKey(),
        supportsImages: modelInfo?.supportsImages,
        supportsVideo: getModelMedia(this.model, creds.accountId, this.baseUrl ?? creds.baseUrl)
          .supportsVideo,
        prewarm: true,
        fetch: this.providerConnection.fetch,
        signal: controller.signal,
      });
      const response = await result.response;
      const usage = response.usage;
      if (usage.inputTokens === 0 && usage.outputTokens === 0) {
        // gg-ai sent nothing: budget thinking can't stay identical at max_tokens 1.
        log("INFO", "prewarm", "Cache prewarm skipped: budget thinking", {
          model: this.model,
        });
        return { ok: false, reason: "thinking_budget_incompatible" };
      }
      this.lastPrewarmAt = Date.now();
      const warmedPolicy = resolveCacheTtl({
        provider: this.provider,
        model: this.model,
        cacheRetention,
        baseUrl: this.baseUrl ?? creds.baseUrl,
        accountId: creds.accountId,
      });
      if (warmedPolicy) {
        this.cacheDiagnostics.noteCacheTouch({
          at: started,
          provider: this.provider,
          model: this.model,
          policy: warmedPolicy,
        });
      }
      log("INFO", "prewarm", "Cache prewarm complete", {
        tokens: String(tokens),
        cacheRead: String(usage.cacheRead ?? 0),
        cacheWrite: String(usage.cacheWrite ?? 0),
        ms: String(Date.now() - started),
      });
      return { ok: true, reason: "warmed", usage };
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return { ok: false, reason: "aborted" };
      log(
        "WARN",
        "prewarm",
        `Cache prewarm failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { ok: false, reason: "error" };
    } finally {
      signal?.removeEventListener("abort", onAbort);
      if (this.prewarmController === controller) this.prewarmController = null;
    }
  }

  private codexShapeSetting(key: "codexStrictTools"): CodexShapeSetting {
    return this.settingsManager?.get(key) ?? "auto";
  }

  /** True when speedProfile is "optimized" (1-h cache TTL + pre-warm), or the
   *  session was constructed with `forceLongCacheRetention` (Ken sessions). */
  private isSpeedOptimized(): boolean {
    return (
      this.opts.forceLongCacheRetention === true ||
      this.settingsManager?.get("speedProfile") === "optimized"
    );
  }

  /**
   * Ordered auth-storage keys the current (provider, model) pair tries, first
   * match wins. Almost always just the provider id; Xiaomi models can prefer
   * one endpoint and fall back to another the user configured instead (e.g.
   * every MiMo model prefers the Token Plan, falls back to API Credits).
   */
  private currentAuthStorageKeys(): string[] {
    return getAuthStorageKeys(this.provider, this.model);
  }

  private getPromptCacheKey(): string | undefined {
    if (this.opts.promptCacheKey) return this.opts.promptCacheKey;
    if (!this.sessionId) return undefined;
    return `${this.opts.promptCacheKeyPrefix ?? "ggcoder"}:${this.sessionId}`;
  }

  /** Stable cache-routing key for downstream sub-agent processes. */
  getCurrentCacheKey(): string | undefined {
    return this.getPromptCacheKey();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    // First and synchronous: nothing below may delay this, or a hung teardown
    // step leaves background commands running after the app has quit.
    this.stopBackgroundProcesses();
    this.installedWatchStop?.();
    this.releaseClaudeCodeTranscript?.();
    this.releaseClaudeCodeTranscript = undefined;
    // Quiesce any in-flight post-turn compaction BEFORE tearing down state:
    // the background compact() snapshots and replaces `this.messages`, so
    // letting it run past this point would checkpoint a near-empty history
    // and leak a junk session file after teardown.
    // Capped: a hung summary call must not hold MCP/LSP/sub-agent teardown and
    // window close hostage. Past the cap it is aborted (compact() checks the
    // signal before replacing history), with a short grace to unwind.
    if (this.postTurnCompaction) {
      const pending = this.postTurnCompaction;
      const settledInTime = await settleWithin(pending, DISPOSE_COMPACTION_WAIT_MS);
      if (!settledInTime) {
        log("WARN", "compaction", "Post-turn compaction still running at dispose — aborting");
        this.postTurnCompactionAbort?.abort();
        await settleWithin(pending, DISPOSE_COMPACTION_ABORT_GRACE_MS);
      }
    }
    this.providerConnection.dispose();
    this.cacheDiagnostics.reset();
    this.diagnosticsRecorder?.finalize();
    this.managerAbortSignal?.removeEventListener("abort", this.managerAbortHandler);
    // Again, in case a turn racing teardown started one while we awaited.
    this.stopBackgroundProcesses();
    this.lspManager?.shutdownAll();
    this.debugManager?.shutdown();
    await Promise.all([
      this.subAgentManager?.shutdownAll(),
      this.mcp.manager?.dispose(),
      this.browserManager?.shutdown(),
    ]);
    await this.extensionLoader.deactivateAll();
    this.setSessionPath("");
    this.eventBus.removeAllListeners();
    this.messages = [];
    this.tools = [];
  }

  // ── Private ────────────────────────────────────────────

  private setSessionPath(nextPath: string, header?: SessionHeader): void {
    this.sessionHeader = header;
    if (this.sessionPath === nextPath) return;
    if (this.sessionPath) this.sessionManager.unregisterActivePath(this.sessionPath);
    this.sessionPath = nextPath;
    if (nextPath) this.sessionManager.registerActivePath(nextPath);
  }

  private async createNewSession(): Promise<void> {
    const continuingConversation = Boolean(this.conversationId && this.sessionId);
    const session = await this.sessionManager.create(this.cwd, this.provider, this.model, {
      conversationId: this.conversationId || this.opts.investigationId,
      generation: continuingConversation ? this.checkpointGeneration + 1 : 0,
      thinkingLevel: this.thinkingLevel ?? null,
      parentSessionId: continuingConversation ? this.sessionId : undefined,
      retainedMessageCount: continuingConversation ? 0 : undefined,
      preview: this.getSessionPreview() || undefined,
      initialEntries: this.sessionLabel ? [labelEntry(this.sessionLabel)] : undefined,
    });
    this.sessionId = session.id;
    this.checkpointGeneration = session.header.generation ?? 0;
    this.conversationId = session.header.conversationId ?? session.id;
    this.setSessionPath(session.path, session.header);
    this.lastPersistedIndex = this.messages.length;
  }

  private async loadExistingSession(sessionPath: string): Promise<void> {
    // A stale physical checkpoint is only an address, not the conversation tip.
    // Resolve every resume—not just over-threshold/deferred compaction resumes—
    // before reading history so the next prompt cannot continue an old branch.
    const resolvedPath = await this.sessionManager.resolveCanonicalSession(sessionPath, this.cwd);
    const loaded = resolvedPath
      ? await this.sessionManager.load(resolvedPath, { canonical: true })
      : await this.sessionManager.load(sessionPath);
    await this.restoreSession(loaded);
  }

  private async restoreSession(loaded: Awaited<ReturnType<SessionManager["load"]>>): Promise<void> {
    const identity = loaded.header.conversationId ?? loaded.header.id;
    if (
      (this.opts.investigationId || isIssueConversation(identity)) &&
      this.opts.investigationId !== identity
    )
      throw new Error("Open this read-only investigation in GG Coder.");
    // Use the leaf from the header to walk the correct branch
    const loadedMessages = this.sessionManager.getMessages(loaded.entries, loaded.header.leafId);
    // One backward scan for both latest host checkpoints (no full copies).
    let savedCompletionReview: (typeof loaded.entries)[number] | undefined;
    let savedVerification: (typeof loaded.entries)[number] | undefined;
    let savedClaudeCode: (typeof loaded.entries)[number] | undefined;
    for (let i = loaded.entries.length - 1; i >= 0; i--) {
      if (savedCompletionReview && savedVerification && savedClaudeCode) break;
      const entry = loaded.entries[i];
      if (entry?.type !== "custom") continue;
      if (!savedClaudeCode && entry.kind === CLAUDE_CODE_SESSION_KIND) {
        savedClaudeCode = entry;
      } else if (!savedCompletionReview && entry.kind === COMPLETION_REVIEW_STATE_KIND) {
        savedCompletionReview = entry;
      } else if (!savedVerification && entry.kind === VERIFICATION_STATE_KIND) {
        savedVerification = entry;
      }
    }
    this.opts.completionReview?.restore(
      savedCompletionReview?.type === "custom" ? savedCompletionReview.data : null,
    );
    this.verificationTracker.clearBackground();
    this.checkoutRecord = latestCheckoutRecord(loaded.entries);
    if (savedVerification?.type === "custom") {
      this.verificationGate.restore(savedVerification.data);
    } else {
      this.verificationGate.reset();
      // Legacy sessions have no host checkpoint. Tool-authored code history is
      // not proof of today's files; require fresh evidence before approval.
      if (
        loadedMessages.some(
          (message) =>
            message.role === "assistant" &&
            Array.isArray(message.content) &&
            message.content.some(
              (part) =>
                part.type === "tool_call" && (part.name === "edit" || part.name === "write"),
            ),
        )
      ) {
        this.verificationGate.requireFreshVerification();
      }
    }
    this.checkpointGeneration = loaded.header.generation ?? 0;
    this.conversationId = loaded.header.conversationId ?? loaded.header.id;
    // Restore Ken's advisory turns (custom entries, not on the message branch) so
    // they reappear in the transcript and survive into the continuation file.
    // The leaf is passed so each marker also carries its FILE-order position,
    // the fallback used when a legacy anchor is out of range (see
    // RecordedPosition).
    // Autopilot verdicts, app markers and turn metrics are restored the same way.
    this.markers.restore(loaded.entries, loaded.header.leafId);
    this.sessionLabel = latestSessionLabel(loaded.entries);
    this.sessionPreview =
      loaded.header.preview || findUserSessionPrompt(loadedMessages, this.getAppMarkers());
    // A run that opened the journal and never closed it died mid-flight. Read
    // it here, before anything rewrites the file, and report it once the
    // transcript is in place.
    const interruptedRuns = this.sessionManager.getUnfinishedRuns(loaded.entries);

    // Track the current leaf for subsequent entries
    this.currentLeafId = loaded.header.leafId;

    // Rebuild messages: keep system, add loaded. Older gg-app sessions may
    // contain full-resolution attachments; repair them once on load so they do
    // not fail when Anthropic's stricter many-image limit activates later.
    const systemMsg = this.messages[0]; // Already built
    this.messages = [systemMsg, ...loadedMessages];
    this.resyncToldEnvironment();
    this.reloadUsedTools(loadedMessages);
    this.claudeCodeSession = parseClaudeCodeSessionState(
      savedClaudeCode?.type === "custom" ? savedClaudeCode.data : null,
      loadedMessages,
    );
    this.holdClaudeCodeTranscript();
    // Reads recorded for the previous conversation don't carry over.
    this.clearReadTracker?.();
    const normalizedImageCount = await normalizeMessageImages(this.messages);
    if (normalizedImageCount > 0) {
      log("INFO", "session", `Resized ${normalizedImageCount} restored session image(s)`);
    }
    // Auto-compact on load if the restored session exceeds the context window.
    // Don't start Claude Code on resume unless a summary is actually needed.
    const claudeCode =
      this.provider === "anthropic" && (await this.authStorage.hasClaudeCodeLogin());
    const creds = claudeCode
      ? undefined
      : await this.authStorage.resolveCredentials(this.provider, {
          storageKeys: this.currentAuthStorageKeys(),
        });
    this.lastAccountId = creds?.accountId;
    const loadPolicy = this.compactionPolicy(creds?.accountId, claudeCode);
    const { contextWindow } = loadPolicy;
    this.sessionId = loaded.header.id;
    this.setSessionPath(loaded.path, loaded.header);
    this.lastPersistedIndex = this.messages.length;

    log("INFO", "compaction", "Restore compaction decision", {
      provider: this.provider,
      model: this.model,
      transport: this.compactionTransport(creds),
      contextWindow: String(contextWindow),
      activeTokens: "estimated",
      triggerLimit: String(loadPolicy.targetTokens),
    });
    const needsLoadCompaction =
      this.settingsManager.get("autoCompact") &&
      shouldCompact(
        this.messages,
        contextWindow,
        loadPolicy.threshold,
        undefined,
        loadPolicy.targetTokens,
      );
    const defer =
      this.opts.deferLoadCompaction ||
      usesOpenAICodexTransport({ provider: this.provider, accountId: creds?.accountId });
    if (needsLoadCompaction && defer) {
      // Canonicalize again immediately before the first prompt is persisted:
      // another process may create the shared checkpoint after this load.
      this.deferredCompactionPending = true;
      log(
        "INFO",
        "session",
        "Restored session exceeds context — deferring compaction to first prompt",
      );
    } else if (needsLoadCompaction) {
      await this.subAgentManager?.hydrate(loaded.header.id);
      log("INFO", "session", `Restored session exceeds context — auto-compacting`);
      await this.compact(creds, "automatic");
      if (this.lastCompactionCompacted) {
        await this.recordInterruptedRuns(interruptedRuns);
        return;
      }
    }

    // Plain resume (no compaction needed): keep using the original session
    // file/id and append future turns to it in place. Forking a new file here
    // unconditionally used to create a byte-identical duplicate every time a
    // session was merely reopened (e.g. app/window restart) with zero new
    // messages in between — the duplicate entries seen in the session list.
    this.sessionId = loaded.header.id;
    this.setSessionPath(loaded.path, loaded.header);
    this.lastPersistedIndex = this.messages.length;
    await this.recordInterruptedRuns(interruptedRuns);
  }

  /**
   * Surface runs that died mid-flight, without resuming them.
   *
   * Deliberately NOT auto-resumed: the dead run's tools already wrote files,
   * ran commands and made commits. Replaying it would duplicate those effects.
   * The user gets a transcript row and decides.
   *
   * Each detected run is also closed as `aborted`, so reopening the session
   * reports it once rather than on every load.
   */
  private async recordInterruptedRuns(runs: RunJournalEntry[]): Promise<void> {
    for (const run of runs) {
      // Another app has this chat open and is still running it: not a crash.
      if (run.pid !== undefined && run.pid !== process.pid && processIsAlive(run.pid)) {
        log("WARN", "session", "Unfinished run belongs to another live process; left open", {
          generation: String(run.generation),
          startedAt: run.startedAt,
          pid: String(run.pid),
        });
        continue;
      }
      log("WARN", "session", "Restored a session with an unfinished run", {
        generation: String(run.generation),
        startedAt: run.startedAt,
      });
      await this.persistAppMarker("interrupted_run", {
        generation: run.generation,
        startedAt: run.startedAt,
      });
      await this.persistRunFinished(run.generation, "aborted");
    }
  }

  private async prepareDynamicContext(_latestUserPrompt?: string): Promise<Message[]> {
    return this.messages;
  }

  private async appendPrompt(message: Message, options: PromptRunOptions): Promise<void> {
    this.messages.push(message);
    await this.persistMessage(message);
    this.lastPersistedIndex = this.messages.length;
    if (options.userHint)
      await this.persistAppMarker("user_hint", options.userHint).catch(() => {});
  }

  private async persistTurnMessage(
    messages: Message[],
    index: number,
    options?: { strict: boolean },
  ): Promise<void> {
    const message = messages[index];
    await this.persistMessage(message, options);
    const prAnswer = this.steeringAnswers.get(message);
    if (!prAnswer) return;
    this.steeringAnswers.delete(message);
    const count = messages.slice(0, index + 1).filter((m) => m.role !== "system").length;
    await this.markers.recordAppMarker("user_hint", { prAnswer }, count).catch(() => {});
  }

  private async persistMessage(message: Message, options?: { strict: boolean }): Promise<void> {
    if (
      !this.sessionPreview &&
      message.role === "user" &&
      (message.provenance?.source === "human" || !message.provenance)
    ) {
      this.sessionPreview = getUserSessionPrompt(message.content, message.provenance) ?? "";
    }
    // Transient sessions (subagent spawns) have no session file — skip.
    if (!this.sessionPath) return;
    const entryId = crypto.randomUUID();
    // The cache-anchor hint only holds for the live run; never store it.
    const { cacheAnchor: _cacheAnchor, ...stored } = message;
    const entry: MessageEntry = {
      type: "message",
      id: entryId,
      parentId: this.currentLeafId,
      // Re-persisting (compaction checkpoint) keeps the message's original time.
      timestamp: new Date(stampMessage(message, Date.now())).toISOString(),
      message: stored as Message,
    };
    await this.sessionManager.appendEntry(this.sessionPath, entry, options);
    this.currentLeafId = entryId;
    await this.sessionManager.updateLeaf(this.sessionPath, entryId);
  }

  private createSlashCommandContext(): SlashCommandContext {
    return {
      switchModel: (provider, model, options) => this.switchModel(provider, model, options),
      compact: (focus?: string) => this.compact(undefined, "manual", focus),
      newSession: () => this.newSession(),
      listSessions: async () => {
        const sessions = await this.sessionManager.list(this.cwd);
        if (sessions.length === 0) return "No sessions found.";
        return sessions
          .map((s) => `  ${s.id.slice(0, 8)} — ${s.timestamp} (${s.messageCount} messages)`)
          .join("\n");
      },
      getSettings: () => this.settingsManager.getAll() as unknown as Record<string, unknown>,
      setSetting: async (key, value) => {
        await this.settingsManager.set(
          key as keyof ReturnType<SettingsManager["getAll"]>,
          value as never,
        );
      },
      getModelList: () => {
        const current = `Current: ${this.provider}:${this.model}\n\nAvailable models:\n`;
        const list = getListedModels()
          .map((m) => `  ${m.provider}:${m.id} — ${m.name} (${m.costTier})`)
          .join("\n");
        return current + list;
      },
      quit: () => {
        process.exit(0);
      },
      branch: async (stepsBack?: number) => {
        const result = await this.branch(stepsBack);
        return `Branched: rewound from ${result.branchedFrom} to ${result.messagesKept} messages. New messages will fork from here.`;
      },
      listBranches: async () => {
        const branches = await this.listBranches();
        if (branches.length <= 1) return "No branches — conversation is linear.";
        const lines = branches.map(
          (b, i) =>
            `  ${i + 1}. ${b.leafId.slice(0, 8)} — ${b.entryCount} entries (${b.leafId === this.currentLeafId ? "active" : "inactive"})`,
        );
        return `${branches.length} branch(es):\n${lines.join("\n")}`;
      },
      addDirectory: (dir) => this.addDirectory(dir),
      removeDirectory: (dir) => this.removeDirectory(dir),
      getAdditionalRoots: () => this.getAdditionalRoots(),
    };
  }

  /**
   * Import a Claude Code / Codex / Cursor transcript as a resumable GG Coder
   * session in this session's sessions directory. Never throws — a bad path or
   * an unrecognized format comes back as `{ ok: false, error }` so both the CLI
   * and the desktop app can show it verbatim.
   */
  async importForeignTranscript(
    filePath: string,
    opts: { cwd?: string } = {},
  ): Promise<ImportForeignTranscriptResult> {
    try {
      const imported = await importForeignSession({
        filePath: resolveHomePath(filePath),
        sessionManager: this.sessionManager,
        provider: this.provider,
        model: this.model,
        cwd: opts.cwd ?? undefined,
      });
      log("INFO", "import", "Imported foreign transcript", {
        format: imported.format,
        messages: String(imported.messageCount),
      });
      return {
        ok: true,
        sessionId: imported.sessionId,
        sessionPath: imported.sessionPath,
        cwd: imported.cwd,
        format: imported.format,
        messageCount: imported.messageCount,
        dropped: describeDropped(imported.dropped),
        ...(imported.preview ? { preview: imported.preview } : {}),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
