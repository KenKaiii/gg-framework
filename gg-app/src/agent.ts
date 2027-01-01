import type { NextStepsSource } from "@kenkaiiii/gg-protocol";
import type { PreviewMark } from "../live-preview/protocol";
// Client bridge to the Node agent sidecar — routed entirely through Rust IPC.
// The webview is served from a secure `tauri://` origin, so it cannot fetch the
// sidecar's plain-HTTP endpoints directly (mixed-content). Rust proxies for us:
//   - invoke("agent_state" | "agent_prompt" | "agent_cancel")
//   - listen("agent-event")  ← forwarded SSE frames
import type { NextStepsRequest, NextStepsSnapshot } from "@kenkaiiii/gg-protocol";
export type {
  NextStepsRequest,
  NextStepsSnapshot,
  NextStepsSource,
  NextStep,
} from "@kenkaiiii/gg-protocol";
import type { ConversationPreview, ConversationReference } from "@kenkaiiii/gg-protocol";
export type { ConversationPreview, ConversationTurn } from "@kenkaiiii/gg-protocol";
import type { StopSource } from "./run-stopped";
import { invoke } from "@tauri-apps/api/core";
import type { ChatErrorData } from "./chat-error";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { error as pluginError, info as pluginInfo } from "@tauri-apps/plugin-log";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { isNotificationsEnabled, setNotificationsEnabled } from "./notifications";
import { parseFeatureMapSnapshot } from "./feature-map";
import { toast } from "./toast";
import { parseFixAllState } from "./fix-all";
import { isGitHubPage, isGitOverview } from "./git-overview";
import { parsePlayMemorySnapshot } from "./play-memory";
import type {
  BackgroundSession,
  WorkspaceRunStart,
  WorkspaceRunRequest,
  WorkspaceRunResponse,
  WorkspaceRun,
  WorkspaceRunSide,
  WorkspaceEvidence,
  CacheWarning,
  BackgroundSessionEnd,
  SessionContinuation,
  LivePreviewActivity,
  LivePreviewStatus,
  HfPullState,
  ShellSuggestion,
  JiwaCategory,
  JiwaEntry,
  MemoryCategory,
  Memory,
  ChecklistStatus,
  ChecklistSnapshotRow as ChecklistEntry,
  ChecklistSnapshot,
  FeatureMapAction,
  FeatureMapFeature,
  FeatureMapKind,
  FeatureMapSnapshot,
  FeatureMapTone,
  FixAllActivity,
  FixAllControlAction,
  FixAllFinding,
  FixAllGroup,
  FixAllPhase,
  FixAllPreview,
  FixAllState,
  FixAllStatus,
  FixAllStep,
  GoalContextItem,
  GoalSummary,
  DiscoveredProject,
  RunProgress,
  SessionPreviewProgress,
  SessionPreviewReadout,
  WorkUpdate,
  RecentSession,
  RadioStation,
  BlockedSkill,
  SlashCommandInfo as SlashCommand,
  SkillInfo,
  McpServerRow,
  McpAddedServer,
  McpImportSource,
  GitHubItem,
  IssueInvestigationRequest,
  IssueInvestigationResponse,
  GitHubListKind,
  GitHubPage,
  ChangedFile,
  GitOverview,
  GitHubCI,
  TurnUndo,
  TurnReview,
  GitReview,
  GitMergeImpact,
  GitSelection,
  GitShipState,
  GitShipAction,
  GitShipActionKind,
  GitShipStatus,
  GitCommitMessage,
  GitShipResult,
  GitShipResponse,
  PromptSegment,
  EnhanceResult,
  SubscriptionUsageProvider,
  SubscriptionUsageWindow,
  ChatAgentId,
  WorkspaceMode,
  PrAnswer,
  PrCardData,
  PrRef,
  PrStatus,
  PlayAskQuestion as PlayAskQuestionView,
  PlayBubble,
  PlayChannel,
  PlayChannelCreateInput,
  PlayChannelState,
  PlayChannelUpdateInput,
  PlayCoderState,
  PlayCoderStatus,
  PlayCritter,
  PlayJobRecord,
  PlayLead,
  PlayMemory,
  PlayMemoryKind,
  PlayMemorySnapshot,
  PlayRequest,
  PlayRiskyKind,
  PlayState,
  PlayTint,
  PlayWatch,
  Proof,
  ProofSummary,
  AgentStreamInput,
  AgentStreamOwner,
  VisualMedia,
  QueuedMessage,
  QueuedNextEdit,
  SendNextModel,
  StoppedDraft,
  AnsweredQuestion,
  PhoneStatus,
  HistorySubAgent,
} from "@kenkaiiii/gg-protocol";
export type {
  PlayAskQuestionView,
  PlayBubble,
  PlayChannel,
  PlayChannelCreateInput,
  PlayChannelState,
  PlayChannelUpdateInput,
  PlayCoderState,
  PlayCoderStatus,
  PlayCritter,
  PlayJobRecord,
  PlayLead,
  PlayMemory,
  PlayMemoryKind,
  PlayMemorySnapshot,
  PlayRequest,
  PlayRiskyKind,
  PlayState,
  PlayTint,
  PlayWatch,
  PrAnswer,
  PrCardData,
  PrRef,
  PrStatus,
  WorkspaceRunStart,
  WorkspaceRunRequest,
  WorkspaceRunResponse,
  WorkspaceRun,
  WorkspaceRunSide,
  WorkspaceEvidence,
  BackgroundSession,
  BackgroundSessionEnd,
  SessionContinuation,
  LivePreviewActivity,
  LivePreviewStatus,
  HfPullState,
  ShellSuggestion,
  JiwaCategory,
  JiwaEntry,
  MemoryCategory,
  Memory,
  ChecklistStatus,
  ChecklistEntry,
  ChecklistSnapshot,
  FeatureMapAction,
  FeatureMapFeature,
  FeatureMapKind,
  FeatureMapSnapshot,
  FeatureMapTone,
  FixAllActivity,
  FixAllControlAction,
  FixAllFinding,
  FixAllGroup,
  FixAllPhase,
  FixAllPreview,
  FixAllState,
  FixAllStatus,
  FixAllStep,
  GoalContextItem,
  GoalSummary,
  DiscoveredProject,
  RunProgress,
  WorkUpdate,
  RecentSession,
  RadioStation,
  BlockedSkill,
  SlashCommand,
  SkillInfo,
  McpServerRow,
  McpAddedServer,
  McpImportSource,
  GitHubItem,
  IssueInvestigationRequest,
  IssueInvestigationResponse,
  GitHubListKind,
  GitHubPage,
  ChangedFile,
  GitOverview,
  GitHubCI,
  TurnUndo,
  TurnReview,
  GitReview,
  GitMergeImpact,
  GitSelection,
  GitShipState,
  GitShipAction,
  GitShipActionKind,
  GitShipStatus,
  GitCommitMessage,
  GitShipResult,
  GitShipResponse,
  PromptSegment,
  EnhanceResult,
  SubscriptionUsageProvider,
  SubscriptionUsageWindow,
  ChatAgentId,
  WorkspaceMode,
};

// A log write that fails (the bridge is gone) must not turn a handled error into a rejection.
const logError = (...args: Parameters<typeof pluginError>): Promise<void> =>
  pluginError(...args).catch(() => {});
const logInfo = (...args: Parameters<typeof pluginInfo>): Promise<void> =>
  pluginInfo(...args).catch(() => {});

// Per-window event bus. The Rust side emits agent traffic with `emit_to` the
// specific window label, so each window must listen on ITS OWN webview target —
// a global `listen` (target "Any") would never receive window-scoped events.
// This is what keeps multiple project windows fully isolated.
const appWindow = getCurrentWebviewWindow();

/** This webview's window label (`main` for the first window, `project-N` for
 *  windows opened via the Windows button). */
export const windowLabel = appWindow.label;

/** True for secondary windows opened via the Windows button (not the main one). */
export const isSecondaryWindow = appWindow.label !== "main";

/** Set the native (macOS overlay) window title bar text for THIS window. */
export function setWindowTitle(title: string): void {
  void appWindow.setTitle(title).catch(() => {});
}

export type { HistorySubAgent, SubAgentStatePayload } from "@kenkaiiii/gg-protocol";

export interface SidecarEvent {
  type: string;
  data: unknown;
}

export function isSessionContinuation(
  event: SidecarEvent,
): event is SidecarEvent & { data: SessionContinuation } {
  if (event.type !== "session_continued" || !event.data || typeof event.data !== "object")
    return false;
  const { from, to } = event.data as Partial<SessionContinuation>;
  return typeof from === "string" && !!from && typeof to === "string" && !!to && from !== to;
}

export interface MemoryChangeEvent extends SidecarEvent {
  type: "memory_change";
  data: { count: number };
}

export interface PlayMemoryChangeEvent extends SidecarEvent {
  type: "play_memory_change";
  /** The channel whose captain or user changed it; shared: the facts every captain reads. */
  data: { channelId: string; shared: boolean };
}

export function isPlayMemoryChangeEvent(event: SidecarEvent): event is PlayMemoryChangeEvent {
  if (event.type !== "play_memory_change" || typeof event.data !== "object" || !event.data) {
    return false;
  }
  const data = event.data as { channelId?: unknown; shared?: unknown };
  return typeof data.channelId === "string" && typeof data.shared === "boolean";
}

export function isMemoryChangeEvent(event: SidecarEvent): event is MemoryChangeEvent {
  return (
    event.type === "memory_change" &&
    typeof event.data === "object" &&
    event.data !== null &&
    typeof (event.data as { count?: unknown }).count === "number"
  );
}

export type { CacheWarning } from "@kenkaiiii/gg-protocol";

export interface CacheWarningEvent extends SidecarEvent {
  type: "cache_warning";
  data: CacheWarning;
}

/** A `cache_warning` event carrying every field the chat row needs. */
export function isCacheWarningEvent(event: SidecarEvent): event is CacheWarningEvent {
  if (event.type !== "cache_warning" || typeof event.data !== "object" || !event.data) {
    return false;
  }
  const data = event.data as Record<string, unknown>;
  return (
    typeof data.provider === "string" &&
    typeof data.model === "string" &&
    typeof data.modelName === "string" &&
    Number.isFinite(data.reusePercent) &&
    Number.isFinite(data.turns) &&
    Number.isFinite(data.promptTokens)
  );
}

export interface JiwaChangeEvent extends SidecarEvent {
  type: "jiwa_change";
  data: { count: number };
}

export function isJiwaChangeEvent(event: SidecarEvent): event is JiwaChangeEvent {
  return (
    event.type === "jiwa_change" &&
    typeof event.data === "object" &&
    event.data !== null &&
    typeof (event.data as { count?: unknown }).count === "number"
  );
}

/** A background process (bash run_in_background), mirrored from the sidecar. */
export interface BackgroundTask {
  id: string;
  pid: number;
  command: string;
  startedAt: number;
  /** null while running; a number once the process has exited. */
  exitCode: number | null;
}

/**
 * Product name shown when a window has no project context to title it. A Goal
 * window is a code-mode session whose agent is GG Goals.
 */
export function workspaceProductName(mode: WorkspaceMode, isGoal = false): string {
  if (isGoal) return "GG Goals";
  return mode === "chat" ? "GG Chat" : mode === "motion" ? "GG Motion" : "GG Coder";
}

export interface MemorySnapshot {
  memories: Memory[];
  softLimit: number;
  hardLimit: number;
}

export interface JiwaSnapshot {
  jiwa: JiwaEntry[];
  softLimit: number;
  hardLimit: number;
}

/** A project lockfile pins a package now known to be malware (background check). */
export interface SecurityNotice {
  /** Stable id; the same notice is shown once. */
  key: string;
  /** One plain line for the user. */
  message: string;
}

export interface AgentState {
  /** Skills kept out of this session for safety. Absent on older sidecars. */
  blockedSkills?: BlockedSkill[];
  /** Installed packages now known to be infected. Absent on older sidecars. */
  installedThreats?: SecurityNotice[];
  provider: string;
  model: string;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent?: ChatAgentId;
  /** A rename, never an automatic prompt preview. Absent on older sidecars. */
  sessionLabel?: string;
  /** The session's label or first prompt. Absent until there is one. */
  sessionTitle?: string;
  /** Stable across checkpoint files. Older sidecars only supply the path. */
  conversationId?: string;
  /** The open session's file; empty until its first message is saved. */
  sessionPath?: string;
  running: boolean;
  kenRunning?: boolean;
  reviewPending?: boolean;
  runState?: "idle" | "running" | "cancelling";
  /** Current reasoning level, or null when thinking is off. May be absent on
   * frames from older sidecars / partial model_change spreads. */
  thinkingLevel?: string | null;
  /** Levels this provider/model supports, in cycle order. May be absent. */
  supportedThinkingLevels?: string[];
  /** True while the agent is in read-only plan mode. */
  planMode?: boolean;
  /** Token budget for the active model — denominator for the context meter. */
  contextWindow?: number;
  /** Current git branch of the project cwd, or null when not a repo. */
  gitBranch?: string | null;
  /** The repository's main folder when this window works in one of its worktrees. */
  worktreeOf?: string | null;
  /** The same, only for a GG-made worktree (`~/.gg/worktrees`): the sidebar lists it under that project. */
  ggWorktreeOf?: string | null;
  /** A Play session (a channel's captain or a coder): its window reports mode "play". */
  play?: boolean;
  /** A Play session's channel, and its coder's project (null: the captain). Absent on older sidecars. */
  playAt?: { channelId: string; project: string | null } | null;
  /** True when the project cwd is inside a git work tree. */
  isGitRepo?: boolean;
  /** Tracked, staged, and untracked files not yet committed. */
  gitDirtyFileCount?: number;
  /** Open GitHub issues for the project's origin repo, or null when unknown
   *  (gh CLI missing/unauthed, or origin isn't GitHub). Absent on older sidecars. */
  gitHubIssues?: number | null;
  /** Open GitHub pull requests for the project's origin repo (see gitHubIssues). */
  gitHubPRs?: number | null;
  /** Web URL of the project's GitHub origin repo (title-bar chip links). */
  gitHubRepoUrl?: string | null;
  /** GitHub Actions for the current commit; null when no runs are available. */
  gitHubCI?: GitHubCI | null;
  /** Extra workspace roots added with /add-dir. Absent on older sidecars. */
  additionalRoots?: string[];
  /** True when the active model can accept native video input. */
  supportsVideo?: boolean;
  /** Autopilot (auto-review) toggle for this window's project. Per-window,
   *  persisted server-side; absent on frames from older sidecars. */
  autopilot?: boolean;
  /** TLDR mode: short replies in every Code session. App-wide, persisted
   *  server-side; false outside Code, absent on older sidecars. */
  tldr?: boolean;
  /** Provider of the model Ken (mentor + autopilot) uses next turn. */
  kenProvider?: string;
  /** The model Ken uses next turn — his pin when set, else GG Coder's model.
   *  Absent on frames from older sidecars (footer falls back to `model`). */
  kenModel?: string;
  /** True when Ken is pinned to his own model (not following GG Coder). */
  kenModelOverride?: boolean;
  /** Live background tasks (footer indicator). */
  tasks?: BackgroundTask[];
  /** Set when this window is a Goal's coordinator; null/absent otherwise. */
  goal?: GoalStateInfo | null;
  /** Questions still waiting on the user (validate with `parseOpenAskPrompts`). */
  openAskPrompts?: unknown;
  /** The user's `!` commands whose output hasn't reached the agent yet. */
  pendingShellRuns?: string[];
  /** Context in use now, so a reopened session's meter isn't 0% until its next turn. */
  contextTokens?: number;
  /** The approved plan's steps (validate like a `plan_progress` event). */
  planProgress?: unknown;
  /** Messages waiting for the agent's next turn (validate like a `queued` event). */
  queued?: unknown;
  /** The run in progress, so a reopened window's activity bar picks up where it is
   *  (validate with `parseRunProgress`). Absent on older sidecars. */
  runProgress?: unknown;
  /** The latest reply's text, so a window that joins mid-reply can show its start. */
  streamingReply?: string;
  /** The same for Ken's reply. */
  kenStreamingReply?: string;
  /** Pre-final hooks armed now: the reply streaming is a draft held back. */
  armedHooks?: unknown;
  /** Context compaction under way. */
  compacting?: boolean;
}

/** A project task from the ~/.gg-tasks store (the agent's `tasks` tool). */
export interface ProjectTask {
  id: string;
  title: string;
  prompt: string;
  status: "pending" | "in-progress" | "done";
  createdAt: string;
}

/** List this project's tasks (pending / in-progress / done). */
export async function listTasks(): Promise<ProjectTask[]> {
  try {
    const res = await invoke<{ tasks: ProjectTask[] }>("agent_tasks");
    return res.tasks ?? [];
  } catch (e) {
    await logError(`agent_tasks failed: ${String(e)}`);
    return [];
  }
}

/** Run a single task end-to-end in its own fresh session. */
export async function runTask(id: string): Promise<void> {
  try {
    await invoke("agent_run_tasks", { id, all: false });
  } catch (e) {
    await logError(`agent_run_tasks failed: ${String(e)}`);
  }
}

/** Run every pending task sequentially (a fresh session each), in order. */
export async function runAllTasks(): Promise<void> {
  try {
    await invoke("agent_run_tasks", { id: null, all: true });
  } catch (e) {
    await logError(`agent_run_tasks failed: ${String(e)}`);
  }
}

/** Delete a task by id. Returns the remaining tasks. */
export async function deleteTask(id: string): Promise<ProjectTask[]> {
  try {
    const res = await invoke<{ tasks: ProjectTask[] }>("agent_delete_task", { id });
    return res.tasks ?? [];
  } catch (e) {
    await logError(`agent_delete_task failed: ${String(e)}`);
    return [];
  }
}

function checklistObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function checklistStrings(value: unknown, maxLength: number): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 10 &&
    value.every((line) => typeof line === "string" && line.length <= maxLength)
  );
}
function checklistEntry(value: unknown): value is ChecklistEntry {
  if (!checklistObject(value)) return false;
  const text = (key: string, max: number): boolean =>
    typeof value[key] === "string" && value[key].length <= max;
  const nullable = (key: string, max: number): boolean => value[key] === null || text(key, max);
  const detection = value.detection;
  return (
    text("id", 80) &&
    /^[a-z0-9-]+$/.test(String(value.id)) &&
    text("group", 100) &&
    text("title", 200) &&
    text("description", 2000) &&
    text("check", 5000) &&
    nullable("skill", 100) &&
    nullable("setupCommand", 100) &&
    nullable("runPrompt", 16000) &&
    ["not-run", "not-applicable", "due", "passed", "needs-work"].includes(String(value.status)) &&
    [null, "pass", "issues", "not-applicable"].includes(value.result as string | null) &&
    (value.checkedAt === null ||
      (text("checkedAt", 40) && Number.isFinite(Date.parse(String(value.checkedAt))))) &&
    (value.commit === null ||
      (text("commit", 64) && /^[0-9a-f]{4,64}$/i.test(String(value.commit)))) &&
    typeof value.uncommittedChanges === "boolean" &&
    (value.changedSinceCheck === undefined || typeof value.changedSinceCheck === "boolean") &&
    nullable("summary", 300) &&
    checklistStrings(value.findings, 300) &&
    (value.accepted === undefined || checklistStrings(value.accepted, 300)) &&
    checklistStrings(value.evidence, 200) &&
    (detection === undefined ||
      detection === null ||
      (checklistObject(detection) &&
        typeof detection.summary === "string" &&
        detection.summary.length <= 300 &&
        checklistStrings(detection.facts, 300)))
  );
}

/** Read the project health checklist. `null` when it can't be read. */
export async function getChecklist(): Promise<ChecklistSnapshot | null> {
  try {
    await waitForReady();
    const res: unknown = await invoke("agent_checklist");
    if (
      !checklistObject(res) ||
      typeof res.staleAfterDays !== "number" ||
      !Number.isFinite(res.staleAfterDays) ||
      res.staleAfterDays < 1 ||
      !Array.isArray(res.items) ||
      res.items.length === 0 ||
      res.items.length > 64 ||
      !res.items.every(checklistEntry) ||
      new Set(res.items.map((item) => item.id)).size !== res.items.length ||
      (res.detectionWarnings !== undefined && !checklistStrings(res.detectionWarnings, 300)) ||
      (res.knowledgeOff !== undefined && typeof res.knowledgeOff !== "boolean")
    ) {
      await logError("agent_checklist returned an invalid snapshot");
      return null;
    }
    return {
      staleAfterDays: res.staleAfterDays,
      items: res.items,
      detectionWarnings: res.detectionWarnings ?? [],
      knowledgeOff: res.knowledgeOff ?? false,
    };
  } catch (e) {
    await logError(`agent_checklist failed: ${String(e)}`);
    return null;
  }
}

/** Leave project knowledge out of (or back in) this project's prompts. Throws when it can't be saved. */
export async function setKnowledgeOff(off: boolean): Promise<void> {
  await waitForReady();
  try {
    await invoke("agent_set_knowledge_off", { off });
  } catch (e) {
    await logError(`agent_set_knowledge_off failed: ${String(e)}`);
    throw e;
  }
}

/** This window's Feature map. Throws with the reason when it can't be read. */
export async function getFeatureMap(): Promise<FeatureMapSnapshot> {
  await waitForReady();
  const snapshot = parseFeatureMapSnapshot(await invoke("agent_feature_map"));
  if (!snapshot) {
    await logError("agent_feature_map returned an invalid snapshot");
    throw new Error("The map came back unreadable.");
  }
  return snapshot;
}

/** Note that a map action was sent to the agent, so its history findings clear once it lands. */
export async function markFeatureMapAction(featureId: string, actionId: string): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ ok?: unknown }>("agent_feature_map_act", { featureId, actionId });
    return res?.ok === true;
  } catch (e) {
    await logError(`agent_feature_map_act failed: ${String(e)}`);
    return false;
  }
}

function readFixAll(res: unknown, command: string): FixAllState {
  const state = parseFixAllState((res as { state?: unknown } | null)?.state);
  if (!state) {
    void logError(`${command} returned an invalid state`);
    throw new Error("Fix all's state came back unreadable.");
  }
  return state;
}

const sidecarReason = (e: unknown): Error => new Error(e instanceof Error ? e.message : String(e));

/** The Fix all run, or (idle) what one would do. Throws with the reason when it can't be read. */
export async function getFixAll(): Promise<FixAllState> {
  await waitForReady();
  let res: unknown;
  try {
    res = await invoke("agent_fix_all_state");
  } catch (e) {
    throw sidecarReason(e);
  }
  return readFixAll(res, "agent_fix_all_state");
}

/** Start Fix all. A refused start throws with the sidecar's reason, in plain words. */
export async function startFixAll(): Promise<FixAllState> {
  await waitForReady();
  let res: unknown;
  try {
    res = await invoke("agent_fix_all_start");
  } catch (e) {
    throw sidecarReason(e);
  }
  return readFixAll(res, "agent_fix_all_start");
}

/** Pause, resume (`confirmRestructure` to continue past the pause before restructuring) or stop. */
export async function controlFixAll(
  action: FixAllControlAction,
  opts: { confirmRestructure?: boolean } = {},
): Promise<FixAllState> {
  await waitForReady();
  let res: unknown;
  try {
    res = await invoke("agent_fix_all_control", {
      action,
      confirmRestructure: opts.confirmRestructure ?? null,
    });
  } catch (e) {
    throw sidecarReason(e);
  }
  return readFixAll(res, "agent_fix_all_control");
}

export async function listMemories(): Promise<MemorySnapshot> {
  await waitForReady();
  return invoke<MemorySnapshot>("agent_memories");
}

export async function deleteMemory(id: string): Promise<MemorySnapshot> {
  await waitForReady();
  return invoke<MemorySnapshot>("agent_delete_memory", { id });
}

export async function listJiwa(): Promise<JiwaSnapshot> {
  await waitForReady();
  return invoke<JiwaSnapshot>("agent_jiwa");
}

export async function deleteJiwa(id: string): Promise<JiwaSnapshot> {
  await waitForReady();
  return invoke<JiwaSnapshot>("agent_delete_jiwa", { id });
}

export interface ThinkingState {
  thinkingLevel: string | null;
  supportedThinkingLevels: string[];
}

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  /** True for a locally hosted model (Ollama, or a user-added endpoint). */
  local?: boolean;
  /** Display name of the local endpoint serving it, e.g. "Ollama". */
  endpoint?: string;
  /** Local models only: false means it can't call tools, so it can't run the agent. */
  supportsTools?: boolean;
  contextWindow?: number;
  /** False when the local server didn't report a real context length (we guessed). */
  contextWindowKnown?: boolean;
  supportsThinking?: boolean;
  requiresThinking?: boolean;
  /**
   * Set when picking this model changes what the user pays (fast modes,
   * MiMo UltraSpeed). `paid` means real money, never the plan;
   * `standardModel` is what replaces it wherever it isn't carried over.
   */
  billing?: { label: string; detail: string; paid: boolean; standardModel?: string };
  /**
   * Why this model can't run on what is connected, e.g. "Not in your ChatGPT
   * plan" or "Needs a Kimi Code plan key". The picker shows it, disabled.
   */
  unavailable?: string;
}

/** Store a session row came from; absent means a native GG Coder session. */
export type SessionSource = "ggcoder" | "claude-code" | "codex";

export interface SwitchModelResult extends ThinkingState {
  provider: string;
  model: string;
}

/** Result of pinning/clearing Ken's model — his effective model afterward. */
export interface SwitchKenModelResult {
  kenProvider: string;
  kenModel: string;
  kenModelOverride: boolean;
}

export async function getState(): Promise<AgentState> {
  await waitForReady();
  return invoke<AgentState>("agent_state");
}

/** Sessions working with no window; kept current by `background_sessions` events. */
export async function listBackgroundSessions(): Promise<BackgroundSession[]> {
  await waitForReady();
  const result = await invoke<{ sessions?: unknown }>("agent_background_sessions");
  return Array.isArray(result.sessions) ? (result.sessions as BackgroundSession[]) : [];
}

/** Non-2xx sidecar errors throw from the proxy; also reject a malformed body. */
function keepAwakeEnabled(result: { enabled?: unknown; error?: unknown }): boolean {
  if (typeof result.enabled === "boolean") return result.enabled;
  throw new Error(typeof result.error === "string" ? result.error : "keep-awake request failed");
}

/** Whether the app keeps the computer from idle-sleeping while the agent works. */
export async function getKeepAwake(): Promise<boolean> {
  await waitForReady();
  return keepAwakeEnabled(await invoke<{ enabled?: unknown }>("agent_keep_awake_get"));
}

/** Turn keep-awake on/off. Saved to ~/.gg/settings.json and applied live. */
export async function setKeepAwake(enabled: boolean): Promise<boolean> {
  await waitForReady();
  return keepAwakeEnabled(await invoke<{ enabled?: unknown }>("agent_keep_awake_set", { enabled }));
}

/** Retitle a listed session, open in a window or not. Resolves to the saved title. */
export async function renameSession(path: string, title: string): Promise<string> {
  await waitForReady();
  const res = await invoke<{ title?: unknown }>("agent_session_rename", { path, title });
  if (typeof res.title !== "string") throw new Error("rename failed");
  return res.title;
}

/**
 * Move a listed session's conversation (every checkpoint and its images) to
 * `~/.gg/trash`. Refused while it is open in a window. Resolves to the folder
 * it went to, where it can be restored from.
 */
export async function trashSession(path: string): Promise<string> {
  await waitForReady();
  const res = await invoke<{ trashedTo?: unknown }>("agent_session_trash", { path });
  if (typeof res.trashedTo !== "string") throw new Error("delete failed");
  return res.trashedTo;
}

// ChatGPT has no meter: plan usage is managed at chatgpt.com/settings/usage.

export interface SubscriptionUsageProviderSnapshot {
  provider: SubscriptionUsageProvider;
  displayName: string;
  connected: boolean;
  windows: SubscriptionUsageWindow[];
  fetchedAt: number;
  error?: string;
  /** True when the sidecar is replaying its last good snapshot because the
   *  provider's quota endpoint is currently failing (usually a 429). */
  stale?: boolean;
}

/** Fetch OAuth subscription quota. Tokens never leave the sidecar. */
export async function getSubscriptionUsage(
  provider: SubscriptionUsageProvider,
): Promise<SubscriptionUsageProviderSnapshot> {
  await waitForReady();
  return invoke<SubscriptionUsageProviderSnapshot>("agent_usage", { provider });
}

/**
 * Rewrite the current draft into a tighter, terminology-correct prompt using
 * the active model. Throws with a user-facing message on failure (the caller
 * surfaces it via toast).
 */
export async function enhancePrompt(text: string): Promise<EnhanceResult> {
  await waitForReady();
  const result = await invoke<unknown>("agent_enhance_prompt", { text });
  if (
    result &&
    typeof result === "object" &&
    "error" in result &&
    typeof result.error === "string"
  ) {
    throw new Error(result.error);
  }
  // IPC types are not runtime validation: an error payload or empty rewrite must
  // reach the caller's catch, never replace the draft or enter the animation.
  if (
    !result ||
    typeof result !== "object" ||
    "error" in result ||
    !("enhanced" in result) ||
    typeof result.enhanced !== "string" ||
    !result.enhanced.trim() ||
    !("segments" in result) ||
    !Array.isArray(result.segments) ||
    !result.segments.every(isPromptSegment)
  ) {
    throw new Error("Invalid prompt enhancement response");
  }
  return { enhanced: result.enhanced, segments: result.segments };
}

function isPromptSegment(value: unknown): value is PromptSegment {
  return (
    value !== null &&
    typeof value === "object" &&
    "text" in value &&
    typeof value.text === "string" &&
    "kind" in value &&
    (value.kind === "text" ||
      (value.kind === "term" &&
        "original" in value &&
        typeof value.original === "string" &&
        (!("note" in value) || value.note === undefined || typeof value.note === "string")))
  );
}

export async function openUrl(url: string): Promise<void> {
  try {
    await invoke("open_url", { url });
  } catch (e) {
    await logError(`open_url failed: ${String(e)}`);
  }
}

// Asked at most once per launch; until granted, re-checked each time, so allowing
// it in System Settings later works without a restart.
let notifyAllowed = false;
let notifyAsked = false;

export async function enableNotifications(): Promise<boolean> {
  try {
    notifyAsked = true;
    notifyAllowed = (await isPermissionGranted()) || (await requestPermission()) === "granted";
    setNotificationsEnabled(notifyAllowed);
    return notifyAllowed;
  } catch (e) {
    await logError(`Notification permission failed: ${String(e)}`);
    return false;
  }
}

/** Show an OS notification when the user has them switched on. */
export async function notify(title: string, body: string): Promise<void> {
  if (!isNotificationsEnabled()) return;
  try {
    if (!notifyAllowed) notifyAllowed = await isPermissionGranted();
    if (!notifyAllowed && !notifyAsked) {
      notifyAsked = true;
      notifyAllowed = (await requestPermission()) === "granted";
    }
    if (!notifyAllowed) return;
    sendNotification({ title, body });
  } catch (e) {
    notifyAllowed = false;
    await logError(`notify failed: ${String(e)}`);
  }
}

/** A PR card's live title and state; null when GitHub can't be reached. */
export async function getPrStatus(url: string): Promise<PrStatus | null> {
  try {
    await waitForReady();
    return await invoke<PrStatus>("agent_pr_status", { url });
  } catch (e) {
    await logError(`agent_pr_status failed: ${String(e)}`);
    return null;
  }
}

export async function openProjectPath(path: string): Promise<void> {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Keep the original string if the model emitted a malformed `%` escape.
  }
  try {
    await invoke("open_project_path", { path: decoded });
  } catch (e) {
    toast(`Couldn't open ${decoded}: ${String(e)}`, "error");
    await logError(`open_project_path failed: ${String(e)}`);
  }
}

// ── The user's own commands (`!cmd`) ──────────────────────

export type ShellStart = { ok: true } | { ok: false; error: string };

/**
 * Run a command the user typed as `!cmd` in this window's project. Pass
 * `confirmed` only after the user approved this exact command; otherwise the
 * sidecar refuses with `confirmation_required` unless the project is trusted.
 * Output arrives as `shell_output` / `shell_end` events.
 */
export async function runShellCommand(
  id: string,
  command: string,
  confirmed: boolean,
): Promise<ShellStart> {
  try {
    await waitForReady();
    await invoke("agent_shell_run", { id, command, confirmed });
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (error !== "confirmation_required") await logError(`agent_shell_run failed: ${error}`);
    return { ok: false, error };
  }
}

/**
 * Add another folder GG can work in ("Add folder" in the More panel). Throws
 * with a user-facing message when the folder can't be added.
 */
export async function addWorkspaceFolder(
  path: string,
): Promise<{ root: string; additionalRoots: string[] }> {
  await waitForReady();
  return invoke<{ root: string; additionalRoots: string[] }>("agent_add_dir", { path });
}

/** Drop a folder added with "Add folder". Throws with a user-facing message. */
export async function removeWorkspaceFolder(
  path: string,
): Promise<{ root: string; additionalRoots: string[] }> {
  await waitForReady();
  return invoke<{ root: string; additionalRoots: string[] }>("agent_remove_dir", { path });
}

/** Stop a running `!cmd` and everything it started. */
export async function cancelShellCommand(id: string): Promise<void> {
  try {
    await invoke("agent_shell_cancel", { id });
  } catch (e) {
    await logError(`agent_shell_cancel failed: ${String(e)}`);
  }
}

/** The `!` picker's commands for this project, most used first. */
export async function listShellSuggestions(): Promise<ShellSuggestion[]> {
  try {
    await waitForReady();
    const res = await invoke<{ suggestions?: unknown }>("agent_shell_suggestions");
    if (!Array.isArray(res.suggestions)) return [];
    return res.suggestions.flatMap((s): ShellSuggestion[] => {
      if (typeof s !== "object" || s === null) return [];
      const { command, count, source } = s as Record<string, unknown>;
      if (typeof command !== "string" || !command) return [];
      return [
        {
          command,
          count: typeof count === "number" ? count : 0,
          ...(typeof source === "string" ? { source } : {}),
        },
      ];
    });
  } catch (e) {
    await logError(`agent_shell_suggestions failed: ${String(e)}`);
    return [];
  }
}

/** Whether this project runs the user's `!` commands without asking. */
export async function getShellTrust(): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ trusted?: unknown }>("agent_shell_trust", { trusted: null });
    return res.trusted === true;
  } catch (e) {
    await logError(`agent_shell_trust failed: ${String(e)}`);
    return false;
  }
}

/** Save whether this project runs the user's `!` commands without asking. */
export async function setShellTrust(trusted: boolean): Promise<boolean> {
  await waitForReady();
  const res = await invoke<{ trusted?: unknown }>("agent_shell_trust", { trusted });
  return res.trusted === true;
}

/**
 * Load a local image a reply points at (`![](/tmp/shot.png)`) as a data URL;
 * the webview can't read disk paths itself. Null when it can't be shown.
 */
export async function readChatImage(path: string): Promise<string | null> {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Keep the original string if the model emitted a malformed `%` escape.
  }
  try {
    const res = await invoke<{ mediaType: string; data: string }>("read_chat_image", {
      path: decoded,
    });
    return `data:${res.mediaType};base64,${res.data}`;
  } catch (e) {
    await logError(`read_chat_image failed for ${decoded}: ${String(e)}`);
    return null;
  }
}

/**
 * Save a chat image where the user picks (native save dialog, opened by Rust).
 * Pass the image's file when it has one, so the full-size original is saved
 * rather than the smaller preview. Resolves to the saved path, or null when
 * the dialog was cancelled; throws with a user-facing message on failure.
 */
export async function saveChatImage({
  path,
  src,
  directory,
}: {
  path?: string;
  src?: string;
  directory?: string | null;
}): Promise<string | null> {
  if (path) {
    // Only a `file://` URL is percent-encoded; a plain path may hold a real `%`.
    let resolved = path;
    if (path.startsWith("file://")) {
      try {
        resolved = decodeURIComponent(path);
      } catch {
        // Keep the original string if the model emitted a malformed `%` escape.
      }
    }
    return invoke<string | null>("save_chat_image", { path: resolved, directory });
  }
  const match = src ? /^data:([^;,]+);base64,(.+)$/s.exec(src) : null;
  if (!match) throw new Error("this image has no file or data to save");
  return invoke<string | null>("save_chat_image", {
    mediaType: match[1],
    data: match[2],
    directory,
  });
}

export interface DroppedPathInfo {
  path: string;
  isDir: boolean;
}

export async function getDroppedPathInfo(paths: string[]): Promise<DroppedPathInfo[]> {
  if (paths.length === 0) return [];
  try {
    return await invoke<DroppedPathInfo[]>("dropped_path_info", { paths });
  } catch (e) {
    await logError(`dropped_path_info failed: ${String(e)}`);
    return paths.map((path) => ({ path, isDir: false }));
  }
}

/** A sent non-image attachment, shown by name in the user bubble. */
export interface AttachmentChip {
  kind: "file" | "video";
  name: string;
}

/** A chat-input attachment (image / video / other file) sent with a prompt. */
export interface Attachment {
  kind: "image" | "video" | "file";
  name: string;
  mediaType: string;
  /** base64 with NO data: prefix. */
  data: string;
}

/** Read a natively-dropped (non-directory) file's bytes as base64, since a
 *  native drag-drop only gives us a path — no browser File object. Returns
 *  null (logging) on failure (e.g. permission denied, file too large) so one
 *  bad file in a multi-file drop doesn't block the rest. */
export async function readDroppedFileAttachment(path: string): Promise<Attachment | null> {
  try {
    const res = await invoke<{ name: string; mediaType: string; data: string }>(
      "read_dropped_file_attachment",
      { path },
    );
    const kind: Attachment["kind"] = res.mediaType.startsWith("image/")
      ? "image"
      : res.mediaType.startsWith("video/")
        ? "video"
        : "file";
    return { kind, name: res.name, mediaType: res.mediaType, data: res.data };
  } catch (e) {
    await logError(`read_dropped_file_attachment failed for ${path}: ${String(e)}`);
    return null;
  }
}

/** Display hints for the user bubble this prompt creates — persisted by the
 *  sidecar so a resumed session re-renders the same bubble (Ken "Sent to GG
 *  Coder" label, enhancer term highlights). */
export interface PromptMeta {
  conversationReference?: ConversationReference | ConversationReference[];
  sendNext?: SendNextModel;
  kenSent?: boolean;
  enhancements?: PromptSegment[];
  /** Fired by a `/schedule` timer, not typed — the sidecar uses the short
   *  unattended ask_user deadline for this run. */
  scheduled?: boolean;
  /** Plan feedback from the review box: the sidecar revises the plan back in
   *  read-only plan mode instead of with full write access. */
  planRevision?: boolean;
  /** Sent from the live preview chat: the page and the element picked on it. */
  livePreview?: {
    marks?: PreviewMark[];
    url: string;
    element: { selector: string; html: string; tag: string; text: string } | null;
    /** Picked in this window's own preview panel (no browser chat bubble rules). */
    inApp?: boolean;
  };
  /** Sent from a PR card (Ship it / Request changes): which card it answered. */
  prAnswer?: PrAnswer;
}

// Reject malformed previews rather than letting a chip submit unverified content.
export async function conversationReferences(
  source: string | null = null,
  turn: string | null = null,
): Promise<ConversationPreview> {
  await waitForReady();
  const data = await invoke<ConversationPreview>("agent_conversation_references", { source, turn });
  const valid = (id: unknown) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
  if (data && typeof data === "object") {
    if ("conversations" in data) {
      if (
        !source &&
        Array.isArray(data.conversations) &&
        data.conversations.every((row) => row && valid(row.source) && typeof row.title === "string")
      )
        return data;
    } else {
      const row = data.selection;
      if (
        row &&
        valid(row.source) &&
        row.source === source &&
        valid(row.turn) &&
        (!turn || row.turn === turn) &&
        (row.role === "user" || row.role === "assistant") &&
        typeof row.text === "string" &&
        row.text.trim() &&
        (data.previous === null || valid(data.previous)) &&
        (data.next === null || valid(data.next))
      )
        return data;
    }
  }
  throw new Error("Couldn't read this conversation.");
}

export async function sendPrompt(
  text: string,
  attachments: Attachment[] = [],
  meta?: PromptMeta,
): Promise<void> {
  if (meta?.sendNext) await waitForReady();
  await logInfo(`prompt: ${text.length} chars, ${attachments.length} attachments`);
  try {
    await invoke("agent_prompt", { text, attachments, meta: meta ?? null });
  } catch (e) {
    await logError(`agent_prompt failed: ${String(e)}`);
    throw e;
  }
}

export interface CancelResult {
  cancelled: boolean;
  runState: "idle" | "running" | "cancelling";
  drained: string;
  draft?: StoppedDraft;
}

export interface CancelFailure {
  error: "cancel_failed";
  reason?: "timeout";
  runState?: "running" | "cancelling";
  message?: string;
  drained?: string;
  draft?: StoppedDraft;
}

export class AgentCancelError extends Error {
  constructor(readonly failure: CancelFailure) {
    super(failure.message ?? `Cancellation failed${failure.reason ? `: ${failure.reason}` : ""}.`);
    this.name = "AgentCancelError";
  }
}

export function parseCancelFailure(error: unknown): CancelFailure {
  if (typeof error === "object" && error !== null && "error" in error) {
    return error as CancelFailure;
  }
  const text = String(error);
  try {
    const parsed = JSON.parse(text) as Partial<CancelFailure>;
    if (parsed.error === "cancel_failed") return parsed as CancelFailure;
  } catch {
    // Tauri/native transport failures are not JSON; normalize below.
  }
  return { error: "cancel_failed", message: text };
}

export async function cancel(source: StopSource): Promise<CancelResult> {
  try {
    await waitForReady();
    return await invoke<CancelResult>("agent_cancel", { source });
  } catch (error) {
    const failure = parseCancelFailure(error);
    await logError(`agent_cancel failed: ${failure.reason ?? failure.error}`);
    throw new AgentCancelError(failure);
  }
}

// ── Ken Kai (mentor agent) ──────────────────────────────────
// Ken is a second, read-only agent in this window. The user reaches him with
// `@Ken …`; he reads GG Coder's transcript and hands back runnable prompts +
// blunt mentorship. His replies stream over the SAME SSE channel as GG Coder's
// but with `ken_`-prefixed event types, so the webview routes them to a separate
// magenta bubble:
//   ken_run_start { text }         — Ken started thinking
//   ken_text_delta { text }        — streaming reply text
//   ken_thinking_delta { text }    — streaming reasoning
//   ken_tool_call_start/_update/_end — Ken's read-only tool activity
//   ken_turn_end { … }            — a turn finished
//   ken_run_end { cancelled? }     — Ken finished (or was cancelled)
//   ken_error { message }          — Ken failed
//
// Autopilot Ken (auto-reviewer) is a SEPARATE, non-chatty mode of the same Ken.
// When autopilot is on, after each GG Coder run the sidecar silently drives a
// review→prompt→review loop and emits the `autopilot_*` family (no chat bubble,
// no new IPC — cancel reuses agent_cancel). All ride the same generic
// `agent-event` SSE channel:
//   autopilot_review_start {}       — Ken started an auto-review (spinner)
//   autopilot_prompted { round }    — Ken fed GG Coder another prompt (marker)
//   autopilot_done {}               — Ken gave the all-clear, loop stops
//   autopilot_ignored {}            — nothing worth reviewing, loop stops SILENTLY (no marker)
//   autopilot_human { reason }      — Ken needs a human decision, loop stops
//   autopilot_capped { rounds }     — round cap hit, loop paused
//   autopilot_plan_accepted {}      — Ken approved a submitted plan; broadcast
//                                     BEFORE the session_reset that follows so
//                                     the webview can seed the plan-progress
//                                     widget from the still-open plan modal
//   autopilot_error { headline, … } — a review failed (structured, like error)

/** Ask Ken Kai. Fires the read-only mentor run; reply arrives via `ken_*`
 *  SSE events. Lazily boots Ken's session on first use. */
export async function sendKenPrompt(text: string, source?: NextStepsSource): Promise<void> {
  try {
    await waitForReady();
    await invoke("agent_ken_prompt", { text, source: source ?? null });
  } catch (e) {
    await logError(`agent_ken_prompt failed: ${String(e)}`);
    throw e;
  }
}

/** Cancel Ken's in-flight run (does not touch GG Coder's run). */
export async function cancelKen(): Promise<void> {
  try {
    await waitForReady();
    await invoke("agent_ken_cancel");
  } catch (e) {
    await logError(`agent_ken_cancel failed: ${String(e)}`);
  }
}

/** Toggle autopilot (auto-review) for this window's project. Persisted
 *  server-side (~/.gg/gg-app.json, keyed by cwd). Returns the new value. */
export async function setAutopilot(enabled: boolean): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ autopilot?: boolean }>("agent_autopilot_set", { enabled });
    return res.autopilot ?? enabled;
  } catch (e) {
    await logError(`agent_autopilot_set failed: ${String(e)}`);
    return enabled;
  }
}

/** Turn TLDR mode on or off. App-wide: every Code window follows (`tldr`
 *  event). Returns the new value. */
export async function setTldr(enabled: boolean): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ tldr?: boolean }>("agent_tldr_set", { enabled });
    return res.tldr ?? enabled;
  } catch (e) {
    await logError(`agent_tldr_set failed: ${String(e)}`);
    return enabled;
  }
}

/**
 * Accept the pending plan: bakes its `## Steps` into the agent's system prompt
 * so it emits `[DONE:n]` progress markers as it implements each step (which the
 * activity bar's "Plan Steps n/total" widget reads). Call this BEFORE sending
 * the "implement it now" prompt. `planPath` comes from the `plan_exit` event.
 */
/** Accept the pending plan. Rejects when the sidecar refused it (a run still
 *  finishing, or the plan couldn't be activated) — the caller must NOT send
 *  the "implement it now" prompt then. */
/**
 * Accept the pending plan, then (with `implement`) send its "implement it now"
 * prompt in the same call, so both reach the session Accept was clicked in even
 * if the window switches conversation meanwhile.
 */
export async function acceptPlan(
  planPath: string | null,
  implement?: { text: string; meta?: PromptMeta },
): Promise<void> {
  try {
    await invoke("agent_accept_plan", {
      planPath,
      implement: implement ? { text: implement.text, meta: implement.meta ?? null } : null,
    });
  } catch (e) {
    await logError(`agent_accept_plan failed: ${String(e)}`);
    throw e;
  }
}

/** A resumed transcript entry (user or assistant text) for hydration. When
 *  `hook` is set, this user message is an injected self-correction hook prompt
 *  and should render as the short hook notice, not the raw prompt body. */
export interface HistoryEntry {
  ask?: AnsweredQuestion;
  role: "user" | "assistant";
  text: string;
  /** Epoch ms the message was recorded, when known. */
  at?: number;
  /** Attached image data URLs, reconstructed so they re-render on resume. */
  images?: string[];
  /** Attached files and videos, by name. */
  attachments?: AttachmentChip[];
  hook?: "ideal" | "loop_break" | "regrounding" | null;
  /** True when `text` is a recovered `/name [args]` command invocation, so the
   *  webview renders the short command chip instead of the expanded body. */
  command?: boolean;
  /** True when this user message is a post-compaction summary marker, so the
   *  webview renders the quiet compaction notice instead of the summary body. */
  compacted?: boolean;
  /** Persisted counts for a compacted row's "N → M messages" summary. */
  compactionCounts?: { originalCount: number; newCount: number };
  /** True when this entry is a persisted Ken Kai (mentor) turn: a `user` row is
   *  the `@Ken` question, an `assistant` row is Ken's reply. Rendered in Ken's
   *  color (user bubble tinted, assistant as a Ken bubble) on resume. */
  ken?: boolean;
  kenSource?: NextStepsSource;
  completedReply?: NextStepsSource;
  /** Present when this entry is a persisted autopilot verdict marker. Rendered
   *  identically to the live `autopilot` item (Ken-tinted bubble), never as
   *  the raw verdict keyword the model replied with (e.g. `ALL_CLEAR`). */
  autopilot?: {
    phase: "prompted" | "done" | "human" | "capped" | "plan_approved";
    reason?: string;
    body?: string;
    /** Stable seed from persisted marker data so resumed all-clear copy doesn't flicker. */
    copySeed?: string;
  };
  /** True when this user prompt came from a Ken "Send to GG Coder" button —
   *  render the shimmering label instead of the prompt body (matches live). */
  kenSent?: boolean;
  /** Enhancer highlight segments, restored for unedited enhanced sends. */
  enhancements?: PromptSegment[];
  /** Plan-mode entry banner (reason), persisted at plan_enter. */
  plan?: { reason: string };
  /** Task header row (title), persisted at task_start. */
  task?: { title: string };
  /** Error row persisted by the sidecar's broadcastError. `scope` selects the
   *  live headline prefix (ken_error → "Ken: ", autopilot_error → "Autopilot: "). */
  error?: ChatErrorData & { scope: string; headline: string };
  /** Webview-copy info row marker (e.g. the video-capability warning). */
  infoKind?: "video_warning";
  /** Safety-block chat row. */
  security?: { rule: string; target: string };
  /** A command the user ran themselves (`!cmd`), with the saved end of its output. */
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
  /** Where the conversation reopened for its branch. */
  checkoutNotice?: string;
  /** The user stopped the run here, and with what. */
  stopped?: { source: string | null };
  /** The model changed here: from one model id to another. */
  modelSwitch?: { from: string; to: string };
  /** A PR card, at the place the live card went. */
  turnReview?: TurnReview;
  prCard?: PrCardData;
  /** On a user row: the PR card this message answered. */
  prAnswer?: PrAnswer;
  /** On a user row: a Play message or reply, and who sent it. */
  play?: PlayBubble;
  /** Tool-produced images rendered inline (same as live `images` items),
   *  reconstructed from ImageContent blocks in persisted tool results. */
  toolImages?: Array<{ src: string; path?: string }>;
  /** An image being generated right now (same as live `generating_image` items). */
  generatingImage?: { toolCallId: string; prompt: string; gif: boolean; startedAt: number };
  /** Recordings a browser/device call saved (same as live `videos` items). */
  toolVideos?: VisualMedia[];
  /** A Proof card as its proof.json stands now (same as live `proof` items). */
  proof?: Proof;
  /** A run of tool calls between reply text (same as live `tools` items). */
  tools?: {
    calls: Array<{
      id: string;
      name: string;
      args: Record<string, unknown>;
      isError: boolean;
      result?: string;
      at?: number;
      /** No result yet and the session is running: still going. */
      running?: true;
    }>;
    /** The turn's last block: the turn's time, for "Worked for …". */
    turnMs?: number;
    questionWaitMs?: number;
  };
  /** Sub-agent delegation group (same as live `subagent_group` items). */
  subagentGroup?: HistorySubAgent[];
}

/** Fetch the resumed session's prior messages so the transcript can hydrate. */
export async function listHistory(): Promise<HistoryEntry[]> {
  try {
    const res = await invoke<{ history: HistoryEntry[] }>("agent_history");
    return res.history ?? [];
  } catch (e) {
    await logError(`agent_history failed: ${String(e)}`);
    return [];
  }
}

export interface HistoryPreview {
  history: HistoryEntry[];
  sessionLabel?: string;
  progress?: SessionPreviewProgress;
  // Older sidecars omit this: use the session's last readout until /state arrives.
  readout?: SessionPreviewReadout;
}

function validReadout(value: SessionPreviewReadout): boolean {
  return (
    typeof value.provider === "string" &&
    typeof value.model === "string" &&
    (value.modelName === undefined || typeof value.modelName === "string") &&
    (value.thinkingLevel === null || typeof value.thinkingLevel === "string") &&
    Array.isArray(value.supportedThinkingLevels) &&
    value.supportedThinkingLevels.every((level) => typeof level === "string") &&
    typeof value.planMode === "boolean" &&
    (value.running === undefined || typeof value.running === "boolean") &&
    (value.kenRunning === undefined || typeof value.kenRunning === "boolean") &&
    (value.reviewPending === undefined || typeof value.reviewPending === "boolean") &&
    Number.isFinite(value.contextTokens) &&
    Number.isFinite(value.contextWindow)
  );
}

/**
 * A session's transcript before this window opens it (a hovered or just-clicked
 * sidebar row), so it can show at once. Null when it can't be previewed (an
 * archived conversation) or the read failed: the normal open still follows.
 */
export async function previewHistory(
  sessionPath: string,
  cwd: string,
): Promise<HistoryPreview | null> {
  // No waitForReady: only the daemon serves it (Rust waits for its port), so a
  // launching window can show its chat before its own session has started.
  try {
    const res = await invoke<HistoryPreview>("agent_history_preview", {
      path: sessionPath,
      cwd,
    });
    if (!Array.isArray(res.history)) return null;
    return {
      history: res.history,
      progress: res.progress,
      sessionLabel: typeof res.sessionLabel === "string" ? res.sessionLabel : undefined,
      readout: res.readout && validReadout(res.readout) ? res.readout : undefined,
    };
  } catch {
    return null;
  }
}

// ── Transcript export ──────────────────────────────────────

/** Suggested filename for this session's Markdown export, e.g.
 *  `your-chat-2026-07-26-1402.md`. Fetched before the save dialog opens. */
export async function exportTranscriptName(): Promise<string | null> {
  try {
    await waitForReady();
    const res = await invoke<{ filename: string }>("agent_export_transcript", { path: null });
    return res.filename ?? null;
  } catch (e) {
    await logError(`agent_export_transcript(name) failed: ${String(e)}`);
    return null;
  }
}

/** Write this session's Markdown transcript to `path`. Rust does the fetch and
 *  the write, so the transcript itself never crosses the IPC bridge. Throws
 *  with a user-facing message so the caller can surface it in a toast. */
export async function saveTranscript(path: string): Promise<{ path: string; bytes: number }> {
  await waitForReady();
  return invoke<{ path: string; bytes: number }>("agent_export_transcript", { path });
}

// ── Provider auth (login) ──────────────────────────────────
export type AuthMethod = "oauth" | "apikey";

/**
 * One API-key option for a provider that splits auth across multiple distinct
 * endpoints/credentials (currently only Xiaomi: Token Plan vs. API Credits).
 */
export interface ApiKeyVariant {
  connected?: boolean;
  /** Storage key in auth.json (distinct from the provider `value`). */
  key: string;
  /** Display label, e.g. "Token Plan" or "API Credits". */
  label: string;
  /** "plan" bills the user's subscription; "payg" bills per token. */
  kind?: "plan" | "payg";
  /** What the user spends with this key. */
  billing?: string;
  baseUrl?: string;
}

/** What one auth method bills against and when to pick it. */
export interface AuthMethodGuidance {
  method: AuthMethod;
  /** Button/row label, e.g. "Continue with ChatGPT". */
  label: string;
  /** What the user spends on this method. */
  billing: string;
  /** When to choose it. */
  when: string;
  /** Prerequisite the user must already have, if any. */
  requires?: string;
}

export interface AuthProvider {
  value: string;
  label: string;
  description: string;
  methods: AuthMethod[];
  apiKeyLabel?: string;
  apiKeyBaseUrl?: string;
  /** The key may point at a compatible gateway instead of the vendor endpoint. */
  allowCustomBaseUrl?: boolean;
  /** Endpoint used when no custom base URL is stored. */
  defaultBaseUrl?: string;
  /** Custom base URL stored with the connected key, if any. */
  currentBaseUrl?: string;
  /** When set, the API-key flow must ask which variant before submitting. */
  apiKeyVariants?: ApiKeyVariant[];
  /** Live connection status from ~/.gg/auth.json. */
  connected: boolean;
  /**
   * Which methods actually hold a credential. Providers supporting both (Kimi,
   * Grok) can have two at once, so `connected` alone cannot say whether the user
   * is on their subscription, their API key, or both.
   */
  connectedMethods: AuthMethod[];
  /**
   * The method a request would use right now: OAuth wins when connected, unless
   * its usage window is exhausted and an API key is configured to cover it.
   */
  activeMethod?: AuthMethod;
  /** Epoch ms until which OAuth is sidelined for spent plan usage, if it is. */
  oauthExhaustedUntil?: number;
  /** How the two methods interact — only set when a provider has both. */
  priorityNote?: string;
  /** Per-method guidance — only set when a provider offers a real choice. */
  methodGuidance?: AuthMethodGuidance[];
  /** An old sign-in that no longer works is still saved; ask the user to reconnect. */
  reauthRequired?: boolean;
  /** What to tell the user about that retired sign-in. */
  reauthMessage?: string;
}

/**
 * List providers with their supported auth methods + live connection status.
 *
 * Handled NATIVELY in Rust (static list + reads ~/.gg/auth.json directly) so the
 * login hub always renders even when the Node sidecar is slow/crashed — it used
 * to show a blank list, the same failure mode as the project-folder bug. The
 * login ACTIONS (OAuth, key save, logout) still go through the sidecar.
 */
async function readAuthStatus(): Promise<{
  providers?: AuthProvider[];
  localConnected?: boolean;
}> {
  try {
    return await invoke<{ providers?: AuthProvider[]; localConnected?: boolean }>(
      "app_auth_status",
    );
  } catch (e) {
    await logError(`app_auth_status failed: ${String(e)}`);
    return {};
  }
}

export async function authStatus(): Promise<AuthProvider[]> {
  return (await readAuthStatus()).providers ?? [];
}

export async function modelSources(): Promise<{ providers: AuthProvider[]; local: boolean }> {
  const status = await readAuthStatus();
  return {
    providers: (status.providers ?? []).filter((p) => p.connected),
    local: status.localConnected === true,
  };
}

export async function hasModelSource(): Promise<boolean> {
  const sources = await modelSources();
  return sources.local || sources.providers.length > 0;
}

/**
 * Store an API key for a provider. Handled NATIVELY in Rust (writes ~/.gg/auth.json
 * directly) so it never depends on the per-window sidecar being up — a fresh
 * user's sidecar may not have booted yet, and a sidecar round-trip would hang.
 * Throws with a user-facing message on error.
 */
export async function authApiKey(
  provider: string,
  key: string,
  variant?: string,
  baseUrl?: string,
): Promise<void> {
  await invoke("app_auth_apikey", { provider, key, variant, baseUrl: baseUrl || undefined });
}

/** Change a connected key's base URL (empty = provider default). Throws the validation message. */
export async function authSetBaseUrl(provider: string, baseUrl: string): Promise<void> {
  await invoke("app_auth_baseurl", { provider, baseUrl: baseUrl.trim() || undefined });
}

export interface OpenRouterCatalogStatus {
  synced: boolean;
  count: number;
  syncedAt?: number;
  baseUrl: string;
  /** Sync only: rows dropped because they can't call tools. */
  skipped?: number;
}

/**
 * The OpenRouter model list: "status", "sync" (re-read the key's endpoint
 * `/models`; replaces the built-in list) or "reset" (back to the built-in list).
 */
export async function openRouterCatalog(
  action: "status" | "sync" | "reset",
): Promise<OpenRouterCatalogStatus> {
  await waitForReady();
  return await invoke<OpenRouterCatalogStatus>("agent_openrouter_catalog", { action });
}

/**
 * Begin an OAuth login; progress arrives via subscribe() auth_* events. Unlike
 * the API-key/logout paths (handled natively in Rust), the OAuth flow is proxied
 * through the per-window Node sidecar, so wait for it to come up first — on the
 * login hub the sidecar may still be booting, and invoking early throws the
 * "sidecar not ready" error users hit when clicking Continue.
 */
export async function authOAuthStart(
  provider: string,
  options: { account?: "new" } = {},
): Promise<void> {
  await waitForReady();
  await invoke("agent_auth_oauth_start", {
    provider,
    ...(options.account ? { account: options.account } : {}),
  });
}

/** Submit a pasted OAuth code to an in-flight login. Sidecar-proxied like start. */
export async function authOAuthCode(code: string): Promise<void> {
  await waitForReady();
  await invoke("agent_auth_oauth_code", { code });
}

/** How the user answered an MCP server's request for input. */
export type McpElicitAction = "accept" | "decline" | "cancel";

/**
 * Answer an MCP server's mid-tool-call request for user input (the `mcp_elicit`
 * SSE event). `content` is the filled form and applies only to `accept`.
 *
 * The MCP tool call — and therefore the whole turn — is blocked until this
 * lands, so every dismissal path must call it. The sidecar only auto-cancels
 * after a multi-minute timeout.
 */
export async function mcpElicit(
  id: string,
  action: McpElicitAction,
  content?: Record<string, unknown>,
): Promise<void> {
  await waitForReady();
  await invoke("agent_mcp_elicit", { id, action, content: content ?? null });
}

export type { AskOption, AskQuestion, AskUserPrompt } from "./ask-user";
export { isAskUserPrompt } from "./ask-user";

/**
 * Answer (or dismiss) an `ask_user` question band. `answers` maps question id
 * to the picked value — or values, for a multi-select.
 *
 * The tool call, and therefore the whole turn, is blocked until this lands, so
 * every dismissal path must call it. The sidecar only auto-cancels after a
 * multi-minute timeout.
 */
export async function answerAskUser(
  id: string,
  action: "answer" | "cancel",
  answers?: Record<string, string | string[]>,
): Promise<void> {
  await waitForReady();
  await invoke("agent_ask_user", { id, action, answers: answers ?? null });
}

/**
 * Disconnect a provider (clear stored credentials). Handled NATIVELY in Rust
 * (removes the provider from ~/.gg/auth.json, including a dual-auth provider's
 * separate OAuth key) so it never depends on the sidecar.
 *
 * `method` disconnects just ONE credential of a provider that holds both — e.g.
 * drop a spent xAI API key without signing out of the Grok subscription. Omit it
 * to disconnect the provider entirely.
 */
/** `legacy` dismisses a retired sign-in and removes nothing else. */
export async function authLogout(provider: string, method?: AuthMethod | "legacy"): Promise<void> {
  await invoke("app_auth_logout", { provider, method });
}

/** Start a fresh session (clears history) for this window's current project. */
export async function newSession(): Promise<void> {
  try {
    await waitForReady();
    await invoke("agent_new_session");
  } catch (e) {
    await logError(`agent_new_session failed: ${String(e)}`);
    throw e;
  }
}

export interface RadioState {
  stations: RadioStation[];
  /** Currently-playing station id app-wide, or null when paused. */
  current: string | null;
  volume: number;
}

/**
 * Read app-wide radio state (stations, playback, and volume). Waits for the
 * sidecar first: the titlebar button asks on mount, which at launch lands
 * before the daemon is up and would otherwise fail with "daemon not ready".
 */
export async function getRadioState(): Promise<RadioState> {
  try {
    await waitForReady();
    const res = await invoke<RadioState>("agent_radio_state");
    return {
      stations: res.stations ?? [],
      current: res.current ?? null,
      volume: Number.isFinite(res.volume) ? res.volume : 70,
    };
  } catch (e) {
    await logError(`agent_radio_state failed: ${String(e)}`);
    return { stations: [], current: null, volume: 70 };
  }
}

/** Play a station by id, or pause with "off". */
export async function setRadio(station: string): Promise<string | null> {
  const res = await invoke<{ current: string | null }>("agent_radio_set", { station });
  return res.current ?? null;
}

/** Set app-wide radio volume from 0 to 100. */
export async function setRadioVolume(volume: number): Promise<number> {
  const res = await invoke<{ volume: number }>("agent_radio_volume", { volume });
  return Number.isFinite(res.volume) ? res.volume : volume;
}

export type { QueuedMessage, QueuedNextEdit, SendNextModel, StoppedDraft };

// Empty edit retries a paused selection. Throws on refusal; false means no change.
export async function updateQueuedNext(id: string, edit: QueuedNextEdit = {}): Promise<boolean> {
  await waitForReady();
  try {
    const res = await invoke<{ changed?: unknown }>("agent_queued_mode", {
      id,
      mode: "next",
      edit,
    });
    if (typeof res?.changed !== "boolean") throw new Error("Invalid queued message reply");
    return res.changed;
  } catch (error) {
    throw sidecarReason(error);
  }
}

/** Switch a queued message between steering this turn and waiting for the next. */
export async function setQueuedMode(id: string, mode: "steer" | "next"): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ changed?: boolean }>("agent_queued_mode", { id, mode });
    return res.changed === true;
  } catch (e) {
    await logError(`agent_queued_mode failed: ${String(e)}`);
    return false;
  }
}

/** Stop the run and send this queued message as a fresh turn. */
export async function sendQueuedNow(id: string): Promise<boolean> {
  try {
    await waitForReady();
    const res = await invoke<{ sent?: boolean }>("agent_queued_send_now", { id });
    return res.sent === true;
  } catch (e) {
    await logError(`agent_queued_send_now failed: ${String(e)}`);
    return false;
  }
}

/**
 * Cancel one pending queued message by id.
 *
 * Returns the explicit cancellation verdict, or null on transport failure.
 * Queue state is owned exclusively by ordered sidecar events: the HTTP response
 * may arrive after newer enqueue/drain events and must never replace their state.
 */
export async function cancelQueued(id: string): Promise<boolean | null> {
  try {
    await waitForReady();
    const res = await invoke<{ cancelled?: boolean; queued?: QueuedMessage[] }>(
      "agent_cancel_queued",
      { id },
    );
    return res.cancelled === true;
  } catch (e) {
    await logError(`agent_cancel_queued failed: ${String(e)}`);
    return null;
  }
}

/** Outcome of {@link killTask}: the sidecar's status message, or why it failed. */
export type KillTaskResult = { ok: true; message: string | null } | { ok: false; error: string };

/** Stop a background task by id. */
export async function killTask(id: string): Promise<KillTaskResult> {
  try {
    await waitForReady();
    const res = await invoke<{ message?: string }>("agent_kill_task", { id });
    return { ok: true, message: res.message ?? null };
  } catch (e) {
    await logError(`agent_kill_task failed: ${String(e)}`);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Result of importing a foreign coding-agent transcript. */
export type ImportTranscriptResult =
  | {
      ok: true;
      sessionId: string;
      sessionPath: string;
      cwd: string;
      format: "claude" | "codex" | "cursor";
      messageCount: number;
      /** Human-readable summary of what the lossy import discarded. */
      dropped: string;
      preview?: string;
    }
  | { ok: false; error: string };

/**
 * Import a Claude Code / Codex / Cursor transcript as a resumable GG Coder
 * session. Failures come back as `{ ok: false, error }` rather than throwing,
 * so the caller can render the reason directly.
 */
export async function importTranscript(
  path: string,
  cwd?: string,
): Promise<ImportTranscriptResult> {
  try {
    return await invoke<ImportTranscriptResult>("agent_import_transcript", { path, cwd });
  } catch (e) {
    await logError(`agent_import_transcript failed: ${String(e)}`);
    return { ok: false, error: String(e) };
  }
}

/** Best-effort Anthropic prompt-cache prewarm before the user's next turn.
 *  Fire-and-forget; the sidecar gates on provider, history size and cache TTL. */
export async function prewarmCache(): Promise<void> {
  try {
    await invoke("agent_prewarm");
  } catch (e) {
    await logError(`agent_prewarm failed: ${String(e)}`);
  }
}

/**
 * Set the reasoning level directly (null turns thinking off). Throws with the
 * sidecar's message when the run is busy or the model doesn't support it.
 */
export async function setThinkingLevel(level: string | null): Promise<ThinkingState> {
  return invoke<ThinkingState>("agent_set_thinking", { level });
}

/** The Git panel's issues, pull requests and changed files for this project. */
export async function getGitOverview(): Promise<GitOverview> {
  await waitForReady();
  const overview = await invoke<unknown>("agent_git_overview");
  if (isGitOverview(overview)) return overview;
  await logError("agent_git_overview returned an invalid overview");
  throw new Error("Unreadable git overview");
}

export async function investigateIssue(
  request: IssueInvestigationRequest,
): Promise<IssueInvestigationResponse> {
  await waitForReady();
  const { repo, number, confirmExtraUsage } = request;
  if (
    !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo) ||
    /\/\.{1,2}$/.test(repo) ||
    !Number.isInteger(number) ||
    number < 1 ||
    number > 2147483647 ||
    typeof confirmExtraUsage !== "boolean"
  )
    throw new Error("Invalid GitHub issue");
  const data = await invoke<unknown>("agent_git_investigate", { repo, number, confirmExtraUsage });
  if (data && typeof data === "object") {
    const result = data as Record<string, unknown>;
    if (
      result.repo === repo.toLowerCase() &&
      result.number === number &&
      result.confirmExtraUsage === confirmExtraUsage
    ) {
      const { state, cwd, sessionPath } = result;
      if (state === "confirm" && !confirmExtraUsage) return { ...request, state };
      const absolute = (s: unknown): s is string =>
        typeof s === "string" && /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(s) && !s.includes("\0");
      if (
        (state === "existing" || (state === "started" && confirmExtraUsage)) &&
        absolute(cwd) &&
        absolute(sessionPath) &&
        /\.jsonl(?:\.gz)?$/.test(sessionPath)
      )
        return { ...request, state, cwd, sessionPath };
    }
  }
  throw new Error("Unreadable investigation response");
}

export async function getGitHubPage(kind: GitHubListKind, after: string): Promise<GitHubPage> {
  await waitForReady();
  const page = await invoke<unknown>("agent_git_github_page", { kind, after });
  if (isGitHubPage(page)) return page;
  await logError("agent_git_github_page returned an invalid page");
  throw new Error("Unreadable GitHub page");
}

/** What the Git panel's ship button would do now, and why it can't when it can't. */
export async function getGitShipState(): Promise<GitShipStatus> {
  await waitForReady();
  return invoke<GitShipStatus>("agent_git_ship_state");
}

export async function undoTurn(runId: string, confirmation?: string): Promise<TurnUndo> {
  await waitForReady();
  const data = await invoke<TurnUndo>("agent_git_undo", {
    runId,
    confirmation: confirmation ?? null,
  });
  if (
    data &&
    typeof data === "object" &&
    (confirmation
      ? "recovery" in data && typeof data.recovery === "string"
      : "patch" in data &&
        typeof data.patch === "string" &&
        typeof data.confirmation === "string" &&
        data.confirmation)
  )
    return data;
  throw new Error("Undo could not be verified.");
}

export async function getGitReview(
  scope: "staged" | "all" | "turn" | "commit",
  paths?: string[],
  runId?: string,
): Promise<GitReview> {
  await waitForReady();
  const review = await invoke<GitReview>("agent_git_review", {
    scope,
    paths: paths ?? null,
    runId: runId ?? null,
  });
  if (
    !Array.isArray(review?.files) ||
    review.files.length > (scope === "commit" ? 10000 : 100) ||
    (scope === "commit"
      ? review.selection?.whole !== true ||
        (review.commitPatch !== null && typeof review.commitPatch !== "string")
      : review.selection?.whole !== undefined || review.commitPatch !== undefined) ||
    !review.files.every(
      (f) =>
        typeof f?.path === "string" &&
        typeof f.patch === "string" &&
        (f.previous === undefined || typeof f.previous === "string"),
    ) ||
    typeof review.selection?.fingerprint !== "string" ||
    (review.selection.worktree !== undefined &&
      (scope !== "commit" ||
        typeof review.selection.worktree !== "string" ||
        !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(review.selection.worktree))) ||
    !Array.isArray(review.selection.paths) ||
    !review.selection.paths.every((path) => typeof path === "string") ||
    (review.omitted !== undefined && typeof review.omitted !== "string")
  )
    throw new Error("Unreadable Git review. Refresh and try again.");
  return review;
}

export async function getGitMergeImpact(selection: GitSelection): Promise<GitMergeImpact> {
  await waitForReady();
  const data = await invoke<GitMergeImpact>("agent_git_merge_impact", { selection });
  const text = (value: unknown) =>
    typeof value === "string" && !!value.length && !value.includes("\0");
  const paths = (value: unknown) => Array.isArray(value) && value.every(text);
  if (
    !selection.fingerprint ||
    data?.fingerprint !== selection.fingerprint ||
    !Array.isArray(data.tasks) ||
    !data.tasks.every(
      (row) =>
        text(row?.task) &&
        (row.status === "not-checked"
          ? text(row.reason)
          : row.status === "checked" &&
            typeof row.uncommitted === "boolean" &&
            paths(row.newConflicts) &&
            paths(row.existingConflicts) &&
            paths(row.resolvedConflicts) &&
            paths(row.overlapOnly)),
    )
  )
    throw new Error("Unreadable merge impact. Refresh the staged patch.");
  return data;
}

export async function writeGitCommitMessage(selection: GitSelection): Promise<GitCommitMessage> {
  await waitForReady();
  return invoke<GitCommitMessage>("agent_git_ship_message", { selection });
}

/**
 * Run the ship action the user confirmed (`kind` must still match the repo).
 * Git's own failure comes back as `{ ok: false }`; refusals reject.
 */
export async function shipGitChanges(
  { state, action }: GitShipStatus,
  message: string,
  newBranch = false,
  selection?: GitSelection,
): Promise<GitShipResponse> {
  await waitForReady();
  return invoke<GitShipResponse>("agent_git_ship", {
    kind: action.kind,
    expected: { branch: state.branch, target: action.target, upstream: state.upstream },
    message,
    newBranch,
    selection: selection ?? null,
  });
}

/** Whether this project's new pull requests get its latest Proof (off by default). */
export async function setShipProofPublish(
  enabled: boolean,
): Promise<NonNullable<GitShipStatus["proof"]>> {
  await waitForReady();
  return invoke<NonNullable<GitShipStatus["proof"]>>("agent_git_ship_proof", { enabled });
}

export interface GitBranchRow {
  name: string;
  current: boolean;
  /** Another worktree that has this branch checked out, or null. */
  worktree: string | null;
  /** Last commit time, Unix seconds. */
  updatedAt: number;
}

export interface GitBranches {
  current: string | null;
  branches: GitBranchRow[];
  /** Other windows on this checkout ("2 other open GG Coder windows"), or null. */
  sharedWith: string | null;
  /** Why switching is unavailable right now, or null. */
  locked: string | null;
  /** The command a new worktree runs first (an install), or null. */
  setup: string | null;
}

/** The usual shared-folder choice, or the specific checkout promised by a merge suggestion. */
export type BranchPlacement = "worktree" | "here" | "clean" | "separate" | "existing";

/** Local branches for the Git panel's branch picker. */
export async function getGitBranches(): Promise<GitBranches> {
  await waitForReady();
  return invoke<GitBranches>("agent_git_branches");
}

export type GitBranchSwitch =
  | { kind: "switched" | "unchanged"; branch: string }
  /** This window should re-open in `path` (its own worktree) and resume `sessionPath`. */
  | { kind: "moved"; branch: string; path: string; sessionPath: string | null };

/**
 * Put this window on `branch` (creating it from the current commit when
 * `create`). Rejects with git's reason when the switch can't happen.
 */
export async function switchGitBranch(
  branch: string,
  create: boolean,
  placement: BranchPlacement = "worktree",
): Promise<GitBranchSwitch> {
  await waitForReady();
  return invoke<GitBranchSwitch>("agent_git_switch_branch", { branch, create, placement });
}

export interface GitWorktree {
  path: string;
  /** Checked-out branch, or null when detached. */
  branch: string | null;
  /** Made by GG Coder: removable from Home. */
  managed: boolean;
  /** The folder was deleted outside git. */
  missing: boolean;
  /** Uncommitted changes. */
  dirty: number;
  /** Commits the main folder's branch doesn't have. */
  ahead: number;
  /** On a detached HEAD: commits no branch has, lost if it is removed. 0 on a branch. */
  unreferenced: number;
}

export interface GitWorktrees {
  mainPath: string | null;
  mainBranch: string | null;
  worktrees: GitWorktree[];
}

/** A project's git worktrees with their status, for Home. */
export async function listGitWorktrees(cwd: string): Promise<GitWorktrees> {
  await waitForReady();
  return invoke<GitWorktrees>("agent_git_worktrees", { cwd });
}

/**
 * Remove a GG-made worktree's folder; its branch stays. Rejects with the reason
 * (uncommitted changes without `force`, a window open in it).
 */
export async function removeGitWorktree(cwd: string, path: string, force: boolean): Promise<void> {
  await waitForReady();
  await invoke("agent_git_remove_worktree", { cwd, path, force });
}

/** List workflow (prompt-template) slash commands the agent can run. */
export async function listCommands(): Promise<SlashCommand[]> {
  try {
    const res = await invoke<{ commands: SlashCommand[] }>("agent_commands");
    return res.commands ?? [];
  } catch (e) {
    await logError(`agent_commands failed: ${String(e)}`);
    return [];
  }
}

/** List the skills the `$` picker offers; empty when the sidecar can't say. */
export async function listSkills(): Promise<SkillInfo[]> {
  try {
    await waitForReady();
    const res = await invoke<{ skills: SkillInfo[] }>("agent_skills");
    return res.skills ?? [];
  } catch (e) {
    await logError(`agent_skills failed: ${String(e)}`);
    return [];
  }
}

/**
 * List models available to the logged-in providers, or `null` when the fetch
 * itself failed.
 *
 * The distinction matters: an empty array is a real answer (every provider was
 * disconnected) and must clear the picker, whereas a failed IPC call must leave
 * the previous list alone. Collapsing both to `[]` meant callers had to guard
 * with `length > 0`, which made disconnecting your last provider leave a picker
 * full of models you can no longer authenticate against.
 */
export async function listModels(): Promise<ModelOption[] | null> {
  try {
    const res = await invoke<{ models: ModelOption[] }>("agent_models");
    return res.models ?? [];
  } catch (e) {
    await logError(`agent_models failed: ${String(e)}`);
    return null;
  }
}

/**
 * Switch the active model by id. Returns the new provider/model + thinking
 * state, or `{ error }` when the switch was refused.
 *
 * A refusal is a message worth showing, not just logging: the sidecar
 * deliberately explains *why* ("Ollama isn't running at …", "has no tool
 * calling, so it can't run the agent"), and it arrives in the response body
 * rather than as a thrown IPC error — so unpack it here and let the caller
 * surface it.
 */
export async function switchModel(
  model: string,
  options: { confirmPaid?: boolean } = {},
): Promise<SwitchModelResult | { error: string }> {
  try {
    // `confirmPaid` is only ever set from the explicit "spend real money"
    // confirmation; the sidecar refuses a paid model without it.
    const res = await invoke<SwitchModelResult & { error?: string }>("agent_switch_model", {
      model,
      confirmPaid: options.confirmPaid === true,
    });
    if (res.error) {
      await logError(`agent_switch_model refused: ${res.error}`);
      return { error: res.error };
    }
    return res;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await logError(`agent_switch_model failed: ${message}`);
    return { error: message };
  }
}

/** Narrow a {@link switchModel} result to the refusal case. */
export function isSwitchModelError(
  result: SwitchModelResult | { error: string },
): result is { error: string } {
  return "error" in result;
}

/** Pin Ken (mentor + autopilot) to a model, or pass null to clear the pin so
 *  he follows GG Coder's model again. Returns his effective model. */
export async function switchKenModel(model: string | null): Promise<SwitchKenModelResult | null> {
  try {
    return await invoke<SwitchKenModelResult>("agent_switch_ken_model", { model });
  } catch (e) {
    await logError(`agent_switch_ken_model failed: ${String(e)}`);
    return null;
  }
}

/** App settings. `configured` is true only when the user explicitly set a
 * projects root (not the default fallback). */
export interface AppSettings {
  projectsRoot: string;
  configured: boolean;
}

/**
 * Read gg-app settings (projects root folder + whether it was explicitly set).
 *
 * Handled NATIVELY in Rust (reads ~/.gg/gg-app.json directly) so the home
 * screen never depends on the Node sidecar being up — a slow/crashed sidecar on
 * a fresh install used to leave "Your Projects" dimmed and saves timing out.
 */
export async function getSettings(): Promise<AppSettings | null> {
  try {
    return await invoke<AppSettings>("app_settings_get");
  } catch (e) {
    await logError(`app_settings_get failed: ${String(e)}`);
    return null;
  }
}

/**
 * Save gg-app settings. Handled NATIVELY in Rust (writes ~/.gg/gg-app.json
 * directly) — no sidecar round-trip, so saving the project folder works even
 * before/while the sidecar is still booting. Throws on a write error.
 */
export async function saveSettings(projectsRoot: string): Promise<void> {
  await invoke("app_settings_save", { projectsRoot });
}

export interface PermissionsStatus {
  /** False on platforms with nothing to grant (Windows/Linux today) — the
   *  caller should hide the permissions row entirely rather than show a
   *  badge for a permission that doesn't exist. */
  applicable: boolean;
  granted: boolean;
}

/**
 * OS permission needed for sub-agents to run without repeat "Allow" prompts:
 * each subagent call spawns a fresh `ggnode` process, and macOS re-triggers
 * its per-folder privacy prompt (Desktop/Documents/Downloads/iCloud) for every
 * newly-spawned binary unless Full Disk Access is granted. Handled NATIVELY in
 * Rust so it works even before the sidecar is up. Falls back to "not
 * applicable" on any failure so the row degrades to hidden, never stuck open.
 */
export async function getPermissionsStatus(): Promise<PermissionsStatus> {
  try {
    return await invoke<PermissionsStatus>("permissions_status");
  } catch (e) {
    await logError(`permissions_status failed: ${String(e)}`);
    return { applicable: false, granted: false };
  }
}

/** Open the OS's permission-grant screen (macOS: System Settings → Privacy &
 *  Security → Full Disk Access). No-op on platforms where it's not applicable. */
export async function openPermissionsSettings(
  pane: "fullDiskAccess" | "screenRecording" | "accessibility" | "automation" = "fullDiskAccess",
): Promise<boolean> {
  try {
    await invoke("open_permissions_settings", { pane });
    return true;
  } catch (e) {
    await logError(`open_permissions_settings failed: ${String(e)}`);
    return false;
  }
}

// Expanding the window is best-effort; Home also works at setup size.
export async function finishOnboarding(reducedMotion: boolean): Promise<void> {
  try {
    await invoke("finish_onboarding", { reducedMotion });
  } catch (e) {
    await logError(`finish_onboarding failed: ${String(e)}`);
  }
}

/**
 * Create a new project folder (lowercase/dashes name) under the configured
 * projects root. Returns the created absolute path. Handled NATIVELY in Rust
 * (no sidecar), so it can't fail with "sidecar not ready". Throws with a
 * user-facing message on invalid name / conflict.
 */
export async function createProject(name: string): Promise<string> {
  const res = await invoke<{ path: string }>("app_create_project", { name });
  return res.path;
}

/**
 * Discover known projects (ggcoder + Claude Code + Codex), most recent first.
 * Throws on failure, so a failed load is never mistaken for "no projects".
 */
export async function listProjects(): Promise<DiscoveredProject[]> {
  try {
    await waitForReady();
    const res = await invoke<{ projects: DiscoveredProject[] }>("agent_projects");
    return res.projects ?? [];
  } catch (e) {
    await logError(`agent_projects failed: ${String(e)}`);
    throw e;
  }
}

/** The goal a window is coordinating, as reported by the sidecar's /state. */
export interface GoalStateInfo {
  id: string;
  name: string;
  /** True until the coordinator's automatic first reply has started. */
  needsKickoff: boolean;
  /** Briefing until the user starts the goal; active once the work begins. */
  phase: "briefing" | "active";
  /** Paused by the user: it doesn't carry on by itself until resumed. */
  paused?: boolean;
  /** Started, not paused, and cut off mid-work (the app closed): carry it on. */
  needsResume?: boolean;
  /** The user's standing instructions for the goal. */
  instructions?: string;
  /** The goal's attached folders and files. */
  context?: GoalContextItem[];
  /** The workers' ("critters'") pinned model; null: they follow GG Goals' model. */
  critterModel?: string | null;
}

/** Every Goal, most recently active first. */
export async function listGoals(): Promise<GoalSummary[]> {
  try {
    const res = await invoke<{ goals: GoalSummary[] }>("agent_goals");
    return res.goals ?? [];
  } catch (e) {
    await logError(`agent_goals failed: ${String(e)}`);
    throw e;
  }
}

/** Create a Goal. Context entries are absolute folder or file paths. */
export async function createGoal(input: {
  name: string;
  goal: string;
  context: string[];
  instructions?: string;
}): Promise<GoalSummary> {
  const res = await invoke<{ goal: GoalSummary }>("agent_create_goal", {
    ...input,
    instructions: input.instructions || null,
  });
  return res.goal;
}

/**
 * Change this window's goal: its attached folders/files and/or its standing
 * instructions (an empty string clears them). GG Goals picks the change up
 * in the goal's next session. Refused while the goal is working.
 */
export async function updateGoal(change: {
  context?: string[];
  instructions?: string;
}): Promise<{ context: GoalContextItem[]; instructions: string }> {
  await waitForReady();
  return invoke("agent_update_goal", {
    context: change.context ?? null,
    instructions: change.instructions ?? null,
  });
}

/** Pause this window's goal: it stays put, even across restarts, until resumed. */
export async function pauseGoal(): Promise<void> {
  await waitForReady();
  await invoke("agent_goal_pause");
}

/**
 * Carry this window's goal on after a pause, or after the app closed while it
 * was working. Safe to call any time: returns false when there's nothing to do.
 */
export async function resumeGoal(): Promise<boolean> {
  await waitForReady();
  const res = await invoke<{ resumed?: boolean }>("agent_goal_resume");
  return res.resumed === true;
}

/**
 * Pin the model this goal's workers run on, or clear it (null) so they follow
 * GG Goals. Applies to the next worker started. Returns the effective pick.
 */
export async function setCritterModel(
  model: string | null,
): Promise<{ critterModel: string | null }> {
  return invoke<{ critterModel: string | null }>("agent_set_critter_model", { model });
}

// ── Play ─────────────────────────────────────────────────────────────────

/** Play's channels, each captain's and coder's status and the open requests; kept current by `play_state` events. */
export async function getPlayState(): Promise<PlayState> {
  await waitForReady();
  return invoke<PlayState>("agent_play_state");
}

/** Start a channel from its name; it gets its own captain. */
export async function createPlayChannel(input: PlayChannelCreateInput): Promise<PlayChannel> {
  await waitForReady();
  const res = await invoke<{ channel: PlayChannel }>("agent_play_channel_create", { input });
  return res.channel;
}

/** Rename a channel, or turn its CI or PR watcher on or off. */
export async function updatePlayChannel(
  id: string,
  input: PlayChannelUpdateInput,
): Promise<PlayChannel> {
  await waitForReady();
  const res = await invoke<{ channel: PlayChannel }>("agent_play_channel_update", { id, input });
  return res.channel;
}

/** Turn one project's CI or PR watcher on or off. */
export function setPlayProjectWatch(
  id: string,
  folder: string,
  watch: Partial<PlayWatch>,
): Promise<PlayChannel> {
  return updatePlayChannel(id, { projectWatch: { folder, watch } });
}

/**
 * Add one more project to a channel (it's read and described); returns the new list.
 * `watch` sets its own watchers, else it uses the channel's default.
 */
export async function addPlayFolder(
  id: string,
  path: string,
  watch?: Partial<PlayWatch>,
): Promise<string[]> {
  await waitForReady();
  const res = await invoke<{ folders: string[] }>("agent_play_folder_add", {
    id,
    path,
    ...(watch ? { watch } : {}),
  });
  return res.folders;
}

/** Take a project off a channel's list; returns the new list. */
export async function removePlayFolder(id: string, path: string): Promise<string[]> {
  await waitForReady();
  const res = await invoke<{ folders: string[] }>("agent_play_folder_remove", { id, path });
  return res.folders;
}

/** Set a channel project's description; returns the channel's descriptions. */
export async function setPlayProjectAbout(
  id: string,
  folder: string,
  text: string,
): Promise<Record<string, string>> {
  await waitForReady();
  const res = await invoke<{ about: Record<string, string> }>("agent_play_about_set", {
    id,
    folder,
    text,
  });
  return res.about;
}

/** Read a channel project again; its new description arrives with the next play state. */
export async function refreshPlayProjectAbout(id: string, folder: string): Promise<void> {
  await waitForReady();
  await invoke("agent_play_about_refresh", { id, folder });
}

/** A channel captain's memory and the shared facts about the user; throws when unreadable. */
export async function playMemory(channelId: string): Promise<PlayMemorySnapshot> {
  await waitForReady();
  const raw = await invoke<unknown>("agent_play_memory", { id: channelId });
  const snapshot = parsePlayMemorySnapshot(raw);
  if (!snapshot) {
    await logError("agent_play_memory returned an invalid snapshot");
    throw new Error("Couldn't read this channel's memory.");
  }
  return snapshot;
}

/** Delete one memory entry (the channel's, or a shared fact); throws the sidecar's reason. */
export async function deletePlayMemory(channelId: string, memoryId: string): Promise<void> {
  await waitForReady();
  await invoke("agent_play_memory_delete", { id: channelId, memoryId });
}

/** Delete a channel; its conversations stay where they were stored. */
export async function removePlayChannel(id: string): Promise<void> {
  await waitForReady();
  await invoke("agent_play_channel_remove", { id });
}

/** Answer a captain's or coder's open question from the requests tray. */
export async function answerPlayRequest(
  sessionId: string,
  askId: string,
  answers: Record<string, string | string[]>,
): Promise<void> {
  await waitForReady();
  await invoke("agent_play_answer", { sessionId, askId, answers });
}

/** Delete a Goal: its folder and coordinator sessions. Attached context is untouched. */
export async function deleteGoal(id: string): Promise<void> {
  await invoke("agent_delete_goal", { id });
}

/**
 * Start the coordinator's automatic first reply for this window's goal. Safe to
 * call repeatedly: the sidecar starts it at most once per goal.
 */
export async function kickoffGoal(): Promise<boolean> {
  await waitForReady();
  const res = await invoke<{ started?: boolean }>("agent_goal_kickoff");
  return res.started === true;
}

/**
 * Hide a project from the picker, or restore it with `hidden: false`. Keyed by
 * path so a dismissed scratch directory stays gone even though its sessions
 * keep turning up in every scan.
 */
export async function setProjectHidden(projectPath: string, hidden: boolean): Promise<void> {
  await waitForReady();
  await invoke("agent_set_project_hidden", { path: projectPath, hidden });
}

/** A project file surfaced in the chat input's `@` picker. */
export interface FileHit {
  /** Project-relative POSIX path, e.g. "src/App.tsx". */
  path: string;
  /** File name only, e.g. "App.tsx". */
  name: string;
}

/**
 * Search the current project's files for the `@` mention picker. An empty
 * `query` returns the most-recently-modified files; a query returns fuzzy
 * matches. Honors .gitignore and skips node_modules/.git. Capped sidecar-side.
 */
export async function searchFiles(query: string): Promise<FileHit[]> {
  try {
    const res = await invoke<{ files: FileHit[] }>("agent_files", { query });
    return res.files ?? [];
  } catch (e) {
    await logError(`agent_files failed: ${String(e)}`);
    return [];
  }
}

function sessionRows(rows: RecentSession[] = []): RecentSession[] {
  return rows.map((row) =>
    row.readout && !validReadout(row.readout) ? { ...row, readout: undefined } : row,
  );
}

/**
 * List the latest sessions for a project, one chat agent, every chat agent
 * (`"all"`), or GG Motion (`"motion"`). Throws on failure, so a failed load
 * is never mistaken for "no sessions".
 */
export async function listSessions(
  cwd: string,
  chatAgent?: ChatAgentId | "all" | "motion",
): Promise<RecentSession[]> {
  try {
    const res = await invoke<{ sessions: RecentSession[] }>("agent_sessions", {
      cwd,
      chatAgent: chatAgent ?? null,
    });
    return sessionRows(res.sessions);
  } catch (e) {
    await logError(`agent_sessions failed: ${String(e)}`);
    throw e;
  }
}

/** One page of a project's sessions, and whether older ones exist. */
export interface SessionPage {
  sessions: RecentSession[];
  hasMore: boolean;
}

/**
 * A project's newest `limit` coding sessions, or with `query`, its saved
 * sessions whose title matches (the whole history, not just the newest).
 */
export async function listSessionPage(
  cwd: string,
  options: { limit: number; query?: string },
): Promise<SessionPage> {
  try {
    const res = await invoke<{ sessions?: RecentSession[]; hasMore?: boolean }>("agent_sessions", {
      cwd,
      chatAgent: null,
      limit: options.limit,
      query: options.query?.trim() || null,
    });
    return { sessions: sessionRows(res.sessions), hasMore: res.hasMore === true };
  } catch (e) {
    await logError(`agent_sessions page failed: ${String(e)}`);
    throw e;
  }
}

/**
 * Re-point this window's agent at a workspace: respawns the sidecar at `cwd`,
 * optionally resuming `sessionPath`. The caller re-runs the ready flow after.
 */
export async function selectWorkspace(
  mode: WorkspaceMode,
  cwd: string,
  sessionPath?: string,
  chatAgent: ChatAgentId = "general",
): Promise<void> {
  await invoke("select_project", {
    mode,
    chatAgent,
    cwd,
    sessionPath: sessionPath ?? null,
  });
}

/** Rust's answer to a switch that a newer one in the same window replaced. */
const SUPERSEDED_SELECTION = "session selection was superseded";

/** A switch dropped for a newer one: not a failure, the newer switch is what opens. */
export function isSupersededSelection(e: unknown): boolean {
  return (e instanceof Error ? e.message : String(e)) === SUPERSEDED_SELECTION;
}

/** Re-point this window at a coding project. */
export async function selectProject(cwd: string, sessionPath?: string): Promise<void> {
  await selectWorkspace("code", cwd, sessionPath);
}

/** The active project/session Rust can restore into this webview. */
export interface RestoreTarget {
  mode: WorkspaceMode;
  chatAgent?: ChatAgentId;
  cwd: string;
  sessionPath: string | null;
}

/**
 * Return THIS window's active workspace target so the webview can skip Home and
 * hydrate its existing daemon session. Rust retains the target for the window's
 * lifetime, allowing repeated calls after React or WebKit content-process reloads.
 * Returns null only while this is a fresh picker-only window.
 */
export async function restoreTarget(): Promise<RestoreTarget | null> {
  try {
    return await invoke<RestoreTarget | null>("window_restore_target");
  } catch (e) {
    await logError(`window_restore_target failed: ${String(e)}`);
    return null;
  }
}

/**
 * Open enough new project windows (each with its own agent) to reach `count`
 * total, then tile the first `count` windows into a 2- or 4-up grid filling the
 * screen work area.
 */
export async function setupWindows(count: number): Promise<void> {
  try {
    await invoke("setup_windows", { count });
  } catch (e) {
    await logError(`setup_windows failed: ${String(e)}`);
    throw e;
  }
}

/** Open the dedicated, screen-centered "What's new" window (or refocus it if it's
 *  already open). `hype` is the one-time post-update show (the main window's
 *  WhatsNewModal trigger); `calm` is the home screen's "What's new" button. */
export async function openWhatsNewWindow(mode: "hype" | "calm"): Promise<void> {
  try {
    await invoke("open_whatsnew_window", { mode });
  } catch (e) {
    await logError(`open_whatsnew_window failed: ${String(e)}`);
    throw e;
  }
}

// ── Close guard ─────────────────────────────────────────────────────────────

/** Rust asking this window to confirm a quit or close that would stop agents. */
export interface CloseGuardPrompt {
  id: number;
  kind: "quit" | "window";
  count: number;
  titles: string[];
}

export async function onCloseGuard(cb: (prompt: CloseGuardPrompt) => void): Promise<() => void> {
  return await appWindow.listen<CloseGuardPrompt>("close-guard", (e) => cb(e.payload));
}

/** True when this window should show the prompt; false when it's stale or shown natively. */
export async function ackCloseGuard(id: number): Promise<boolean> {
  try {
    return await invoke<boolean>("close_guard_ack", { id });
  } catch (e) {
    await logError(`close_guard_ack failed: ${String(e)}`);
    return false;
  }
}

export async function answerCloseGuard(id: number, confirm: boolean): Promise<void> {
  try {
    await invoke("close_guard_answer", { id, confirm });
  } catch (e) {
    await logError(`close_guard_answer failed: ${String(e)}`);
  }
}

/** Held ⌘Q filled its bar: quit now. */
export async function quitApp(): Promise<void> {
  try {
    await invoke("quit_app");
  } catch (e) {
    await logError(`quit_app failed: ${String(e)}`);
  }
}

/** How many agents quitting would stop; 0 when unknown. */
export async function runningAgentCount(): Promise<number> {
  try {
    return await invoke<number>("running_agent_count");
  } catch (e) {
    await logError(`running_agent_count failed: ${String(e)}`);
    return 0;
  }
}

// ── macOS menu-bar tray ────────────────────────────────────────────────────

/** An action picked from the macOS menu-bar menu. */
export type TrayIntent =
  "update" | "settings" | "play" | "new-code" | "new-chat" | "new-goal" | "new-motion";

/**
 * Subscribe THIS window to tray actions routed to it. Returns an unlisten fn.
 * Used when the tray reuses an already-open window.
 */
export async function onTrayIntent(cb: (intent: TrayIntent) => void): Promise<() => void> {
  return await appWindow.listen<TrayIntent>("tray-intent", (e) => cb(e.payload));
}

/**
 * Claim (once) the tray action THIS window was opened for, or null when the user
 * opened it themselves. A window built by the tray isn't listening yet when the
 * menu is clicked, so Rust parks the intent and the webview claims it on mount.
 */
export async function takeTrayIntent(): Promise<TrayIntent | null> {
  try {
    return await invoke<TrayIntent | null>("window_tray_intent");
  } catch (e) {
    await logError(`window_tray_intent failed: ${String(e)}`);
    return null;
  }
}

/**
 * Tell the tray whether an app update is pending, so "Update now" appears in the
 * menu-bar menu (and disappears again when up to date). `null` = up to date.
 */
export async function setUpdateAvailable(version: string | null): Promise<void> {
  try {
    await invoke("set_update_available", { version });
  } catch (e) {
    await logError(`set_update_available failed: ${String(e)}`);
  }
}

/** Tell the tray which sessions are working with no window, for its live rows. */
export async function setTrayBackground(sessions: readonly BackgroundSession[]): Promise<void> {
  try {
    await invoke("set_tray_background", { sessions });
  } catch (e) {
    await logError(`set_tray_background failed: ${String(e)}`);
  }
}

/** Open a single new project window (Cmd/Ctrl+N). Never re-tiles existing ones. */
export async function newWindow(): Promise<void> {
  try {
    await invoke("new_window");
  } catch (e) {
    await logError(`new_window failed: ${String(e)}`);
    throw e;
  }
}

/**
 * Cycle keyboard focus by `offset` positions (wraps around) through windows in
 * reading order. +1 = forward (Cmd/Ctrl+`), -1 = backward (Cmd/Ctrl+Shift+`).
 * No-op when ≤1 window is open.
 */
export async function focusWindowByOffset(offset: number): Promise<void> {
  try {
    await invoke("focus_window_by_offset", { offset });
  } catch (e) {
    await logError(`focus_window_by_offset failed: ${String(e)}`);
  }
}

/** Re-tile every open window into a clean grid (no create/destroy). */
export async function arrangeAllWindows(): Promise<void> {
  try {
    await invoke("arrange_all");
  } catch (e) {
    await logError(`arrange_all failed: ${String(e)}`);
  }
}

/**
 * Payload of the `window-order` broadcast: window labels in reading order
 * (rows top→bottom, left→right within a row) and the label of the
 * currently-focused window (or null).
 */
export interface WindowOrderEvent {
  order: string[];
  focused: string | null;
}

/** Subscribe THIS window to reading-order broadcasts. Returns an unlisten fn. */
export async function onWindowOrder(cb: (e: WindowOrderEvent) => void): Promise<() => void> {
  const un = await appWindow.listen<WindowOrderEvent>("window-order", (e) => cb(e.payload));
  return un;
}

// ── Live sessions across windows (Rust's window_sessions.rs) ───────────────

/**
 * A session's state as the sidebar shows it. `ask`: a question waits on you;
 * `plan`: a plan waits for review; `limited`: it hit a usage or rate limit.
 */
export type SessionStatus = "run" | "ask" | "plan" | "limited" | "bad" | "ok" | "stop" | "idle";

/** The kind of session a window holds; a Goal is a code window with a goal. */
/** "play": a Play session, which Code's, Chat's and Motion's lists all skip. */
export type WindowSessionMode = "code" | "chat" | "goal" | "motion" | "play";

/** What one workspace window is working on right now. */
export interface WindowSession {
  /** When the current question or plan first blocked the run. */
  requestAt?: number;
  caption?: string;
  branch?: string;
  label: string;
  mode: WindowSessionMode;
  cwd: string | null;
  sessionPath: string | null;
  title: string | null;
  status: SessionStatus;
  /** The project it belongs to when it works in a GG-made worktree of it (Fix all). */
  ggWorktreeOf?: string | null;
  /** Its finished run left checks or a plan open (the activity bar's "unverified"). */
  unverified?: boolean;
}

/** Tell every window what THIS window is working on. Native: no sidecar. */
export async function reportWindowSession(
  report: Omit<WindowSession, "label"> & { open: boolean },
): Promise<void> {
  try {
    await invoke("report_window_session", { report });
  } catch (e) {
    await logError(`report_window_session failed: ${String(e)}`);
  }
}

/** Every window's current entry. Empty when the registry can't be read. */
export async function listWindowSessions(): Promise<WindowSession[]> {
  try {
    return await invoke<WindowSession[]>("list_window_sessions");
  } catch (e) {
    await logError(`list_window_sessions failed: ${String(e)}`);
    return [];
  }
}

/**
 * Show this window if it was built hidden (new and tiled windows wait for
 * their first frame, so they never appear blank or mid-layout). A no-op for
 * a window already showing. Native: no sidecar.
 */
export async function revealWindow(): Promise<void> {
  try {
    await invoke("reveal_window");
  } catch (e) {
    await logError(`reveal_window failed: ${String(e)}`);
  }
}

/** Whether any GG Coder window has focus. False when it can't be told, so news isn't lost. */
export async function isAppFocused(): Promise<boolean> {
  try {
    return await invoke<boolean>("app_focused");
  } catch (e) {
    await logError(`app_focused failed: ${String(e)}`);
    return false;
  }
}

/** Bring another workspace window to the front. */
export async function focusWindow(label: string): Promise<void> {
  await invoke("focus_window", { label });
}

/**
 * Open a session in a new window, leaving this one (and its running agent)
 * alone. The new window opens straight into the session.
 */
export async function openSessionWindow(target: {
  mode: WorkspaceMode;
  chatAgent?: ChatAgentId;
  cwd: string;
  sessionPath: string | null;
}): Promise<void> {
  await invoke("open_session_window", {
    mode: target.mode,
    chatAgent: target.chatAgent ?? "general",
    cwd: target.cwd,
    sessionPath: target.sessionPath,
  });
}

/** Subscribe THIS window to the live list. Returns an unlisten fn. */
export async function onWindowSessions(cb: (list: WindowSession[]) => void): Promise<() => void> {
  return await appWindow.listen<WindowSession[]>("window-sessions", (e) => cb(e.payload));
}

// ── Local models (Ollama + user-added endpoints) ───────────

/** One model as reported by a local server, with its probed capabilities. */
export interface LocalModelRow {
  /** Full registry id (`local/<endpoint>/<rawId>`) — what `switchModel` takes. */
  id: string;
  /** Id on the wire, as the server names it. */
  rawId: string;
  contextWindow: number;
  contextWindowKnown: boolean;
  supportsTools: boolean;
  supportsImages: boolean;
  supportsThinking: boolean;
  /** LM Studio only: whether the model is currently loaded in memory. */
  loaded?: boolean;
}

export interface LocalEndpointRow {
  id: string;
  label: string;
  baseUrl: string;
  kind: "ollama" | "lmstudio" | "llamacpp" | "vllm" | "custom";
  /** User-added endpoints can be removed; built-in ones can't. */
  custom: boolean;
  /** Context window the user pinned for this endpoint, when set. */
  contextLength?: number;
  reachable: boolean;
  /** Why it's unreachable, e.g. "Not running at http://127.0.0.1:11434/v1". */
  reason?: string;
  models: LocalModelRow[];
}

export interface LocalModelsState {
  endpoints: LocalEndpointRow[];
}

/**
 * The Rust proxies pass the sidecar's response body through verbatim, so a
 * validation failure arrives as `{ error }` with no thrown exception. Turn it
 * into a real error here — once — so every caller can just try/catch.
 */
function unwrapLocalState(res: LocalModelsState & { error?: string }): LocalModelsState {
  if (res.error) throw new Error(res.error);
  return { endpoints: res.endpoints ?? [] };
}

/** Last scan's endpoints + models. Cheap — does not probe. Throws on failure. */
export async function getLocalModels(): Promise<LocalModelsState> {
  try {
    await waitForReady();
    const res = await invoke<LocalModelsState>("agent_local");
    return unwrapLocalState(res);
  } catch (e) {
    await logError(`agent_local failed: ${String(e)}`);
    throw e;
  }
}

/** Re-probe every local endpoint. Throws with a user-facing message on failure. */
export async function scanLocalModels(): Promise<LocalModelsState> {
  await waitForReady();
  const res = await invoke<LocalModelsState>("agent_local_scan");
  return unwrapLocalState(res);
}

/** Add a custom endpoint, then re-scan. Throws the validation message on a bad URL. */
export async function addLocalEndpoint(
  baseUrl: string,
  label?: string,
  apiKey?: string,
  contextLength?: number,
): Promise<LocalModelsState> {
  await waitForReady();
  const res = await invoke<LocalModelsState>("agent_local_endpoint_add", {
    baseUrl,
    label: label ?? null,
    apiKey: apiKey ?? null,
    contextLength: contextLength ?? null,
  });
  return unwrapLocalState(res);
}

/** Remove a custom endpoint (and its stored credential), then re-scan. */
export async function removeLocalEndpoint(id: string): Promise<LocalModelsState> {
  await waitForReady();
  const res = await invoke<LocalModelsState>("agent_local_endpoint_remove", { id });
  return unwrapLocalState(res);
}

// ── Hugging Face search & pull ("Add from Hugging Face" modal) ───

/** One Hub repo in the search dropdown. */
export interface HfSearchResult {
  id: string;
  downloads: number;
  likes: number;
  updatedAt: string | null;
}

/** Progress event for the active pull; same shape as `HfPullState`. */
export interface HfPullEvent extends SidecarEvent {
  type: "hf_pull";
  data: HfPullState;
}

export function isHfPullEvent(event: SidecarEvent): event is HfPullEvent {
  return (
    event.type === "hf_pull" &&
    typeof event.data === "object" &&
    event.data !== null &&
    typeof (event.data as { repo?: unknown }).repo === "string" &&
    typeof (event.data as { phase?: unknown }).phase === "string"
  );
}

/** Search Hugging Face for GGUF repos Ollama can pull. Throws on network failure. */
export async function hfSearch(query: string): Promise<HfSearchResult[]> {
  await waitForReady();
  const res = await invoke<{ models?: HfSearchResult[] }>("agent_hf_search", { query });
  return res.models ?? [];
}

/** Start pulling `repo` via Ollama; progress arrives as `hf_pull` events. */
export async function hfPull(repo: string): Promise<HfPullState> {
  await waitForReady();
  return invoke<HfPullState>("agent_hf_pull", { repo });
}

/** Current (or last finished) pull state; null when none ever ran. */
export async function hfPullStatus(): Promise<HfPullState | null> {
  try {
    await waitForReady();
    const res = await invoke<{ active?: HfPullState | null }>("agent_hf_pull_status");
    return res.active ?? null;
  } catch {
    return null;
  }
}

/** Cancel the running pull (no-op when none). Partial bytes are kept by Ollama. */
export async function hfPullCancel(): Promise<void> {
  await waitForReady();
  try {
    await invoke("agent_hf_pull_cancel");
  } catch (e) {
    await logError(`agent_hf_pull_cancel failed: ${String(e)}`);
  }
}

// ── Phone (GG Coder Mobile, through the relay) ───────────

export type { PhoneStatus, PairedPhone } from "@kenkaiiii/gg-protocol";

/** The phone link: relay, paired phones, and any pairing code on show. */
export async function getPhoneStatus(): Promise<PhoneStatus> {
  await waitForReady();
  return invoke<PhoneStatus>("agent_phone_status");
}

/** Set the relay phones connect through; throws with a user-facing message. */
export async function setPhoneRelay(url: string): Promise<PhoneStatus> {
  await waitForReady();
  return invoke<PhoneStatus>("agent_phone_relay", { url });
}

/** Show a fresh single-use pairing code (five minutes). */
export async function startPhonePairing(): Promise<PhoneStatus> {
  await waitForReady();
  return invoke<PhoneStatus>("agent_phone_pair", { cancel: false });
}

/** Withdraw the pairing code on show. */
export async function cancelPhonePairing(): Promise<PhoneStatus> {
  await waitForReady();
  return invoke<PhoneStatus>("agent_phone_pair", { cancel: true });
}

/** Unpair a phone; its access ends at once. */
export async function unpairPhone(id: string): Promise<PhoneStatus> {
  await waitForReady();
  return invoke<PhoneStatus>("agent_phone_unpair", { id });
}

// ── Telegram serve (remote control via Telegram) ───────────

/** Telegram config status. `configured` is false until a bot token + user id
 *  are saved; `tokenPreview` is a masked hint (never the real token). */
export interface TelegramStatus {
  configured: boolean;
  userId?: number;
  tokenPreview?: string;
}

/** Read the saved Telegram config status (masked). */
export async function getTelegramStatus(): Promise<TelegramStatus> {
  try {
    return await invoke<TelegramStatus>("agent_telegram_get");
  } catch (e) {
    await logError(`agent_telegram_get failed: ${String(e)}`);
    return { configured: false };
  }
}

/**
 * Save Telegram config. Leave `botToken` blank to keep the existing token. The
 * sidecar verifies the token via getMe; throws with a user-facing message on
 * rejection.
 */
export async function saveTelegramConfig(botToken: string, userId: string): Promise<void> {
  await waitForReady();
  await invoke("agent_telegram_save", { botToken, userId });
}

export interface ServeStatus {
  running: boolean;
  configured: boolean;
}

/** Read whether the Telegram serve loop is running + whether it's configured. */
export async function getServeStatus(): Promise<ServeStatus> {
  try {
    return await invoke<ServeStatus>("agent_serve_status");
  } catch (e) {
    await logError(`agent_serve_status failed: ${String(e)}`);
    return { running: false, configured: false };
  }
}

/** Start the Telegram serve loop. Throws with a user-facing message on failure. */
export async function startServe(): Promise<void> {
  await waitForReady();
  await invoke("agent_serve_start");
}

/** Stop the Telegram serve loop. */
export async function stopServe(): Promise<void> {
  await waitForReady();
  await invoke("agent_serve_stop");
}

/**
 * Start (or reuse) the live preview. `url` is a dev server address the user
 * typed. `inApp` is true from the window's preview panel, false from the
 * browser path, and left out to keep whatever the window last chose.
 */
export async function startLivePreview(
  url?: string,
  opts: { inApp?: boolean } = {},
): Promise<LivePreviewStatus> {
  await waitForReady();
  return invoke<LivePreviewStatus>("live_preview_start", {
    url: url ?? null,
    ...(opts.inApp !== undefined ? { inApp: opts.inApp } : {}),
  });
}

/** Stop the live preview and close its session. */
export async function stopLivePreview(): Promise<LivePreviewStatus> {
  await waitForReady();
  return invoke<LivePreviewStatus>("live_preview_stop");
}

export async function getLivePreviewStatus(): Promise<LivePreviewStatus> {
  await waitForReady();
  return invoke<LivePreviewStatus>("live_preview_status");
}

/** One of the project's pages, read from its framework's file-based routes. */
export interface LivePreviewPage {
  /** Its path on the dev server, e.g. `/checkout/payment`. */
  route: string;
  name: string;
  /** The framework's route group, else the first path segment ("" for `/`). */
  group: string;
  /** The file that renders it, relative to the project. */
  file: string;
}

/**
 * How a project shows its UI: a web dev server, plain pages, a desktop app's
 * web windows, a phone app, a native desktop app, or a command-line app.
 */
export type PreviewStack =
  | { kind: "web" }
  | { kind: "site" }
  | { kind: "desktop"; shell: string }
  | {
      kind: "mobile";
      framework: "Expo" | "React Native" | "Flutter" | "iOS" | "Android";
      /** Which simulators can show here (absent from an older sidecar). */
      tools?: { ios: boolean; android: boolean; idb: boolean };
    }
  | { kind: "native"; toolkit: string }
  | { kind: "cli"; language: string };

export interface LivePreviewPages {
  pages: LivePreviewPage[];
  /** Absent from an older sidecar. */
  stack?: PreviewStack;
  /** False when the project has no dev script and no web entry point. */
  hasWebApp: boolean;
  /** How the project's dev server starts, e.g. `pnpm dev`. */
  devCommand: string | null;
  /** Where the web app lives in the project ("" for the project itself). */
  appDir: string;
}

/** This window project's pages for the preview strip. */
export async function getLivePreviewPages(): Promise<LivePreviewPages> {
  await waitForReady();
  return invoke<LivePreviewPages>("live_preview_pages");
}

// ── MCP server management (mirrors `ggcoder mcp`) ────────────

/** Outcome of adding an MCP server from a pasted command line. */
export interface AddMcpResult {
  ok: boolean;
  name: string;
  /** Whether the probe connection succeeded (the config is saved regardless). */
  connected: boolean;
  toolCount: number;
  error?: string;
  /** True when the server needs an interactive OAuth login before it connects. */
  requiresAuth?: boolean;
  /** Every server the paste added (JSON can hold several); the fields above are the first. */
  added?: McpAddedServer[];
}

/** List configured MCP servers with live connection status + tool counts.
 *  `cwd` scopes the project servers to a specific project path (global servers
 *  always show); omit for the window's current project. Throws on failure. */
export async function listMcpServers(cwd?: string): Promise<McpServerRow[]> {
  try {
    await waitForReady();
    const res = await invoke<{ servers: McpServerRow[] }>("agent_mcp_list", {
      cwd: cwd ?? null,
    });
    return res.servers ?? [];
  } catch (e) {
    await logError(`agent_mcp_list failed: ${String(e)}`);
    throw e;
  }
}

/** Add MCP servers from pasted text: a `claude mcp add …` line, docs JSON, an
 *  install link, a URL or a launch command. `cwd` is required
 *  for project scope (the target project path). Throws with a user-facing
 *  message on parse/save failure. */
export async function addMcpServer(
  line: string,
  scope: "global" | "project",
  cwd?: string,
): Promise<AddMcpResult> {
  await waitForReady();
  return invoke<AddMcpResult>("agent_mcp_add", { line, scope, cwd: cwd ?? null });
}

/** MCP servers set up in other apps (Claude Desktop, Cursor, VS Code…), each
 *  marked `added` when a server of that name is already configured for `cwd`. */
export async function listMcpImportSources(cwd?: string): Promise<McpImportSource[]> {
  await waitForReady();
  const res = await invoke<{ sources: McpImportSource[] }>("agent_mcp_import_sources", {
    cwd: cwd ?? null,
  });
  return res.sources ?? [];
}

/** Import servers from other apps by app + name; one result per item, in order.
 *  `cwd` is required for project scope. */
export async function importMcpServers(
  items: { app: string; name: string }[],
  scope: "global" | "project",
  cwd?: string,
): Promise<McpAddedServer[]> {
  await waitForReady();
  const res = await invoke<{ results: McpAddedServer[] }>("agent_mcp_import", {
    items,
    scope,
    cwd: cwd ?? null,
  });
  return res.results ?? [];
}

/** Begin an interactive OAuth login for a remote (HTTP) MCP server. Returns
 *  immediately; progress + outcome arrive via subscribe() `mcp_auth_*` events.
 *  `cwd` is required for project scope. Throws a user-facing message on failure
 *  to start (e.g. not an HTTP server, server not found). */
export async function loginMcpServer(
  name: string,
  scope: "global" | "project",
  cwd?: string,
): Promise<void> {
  await waitForReady();
  await invoke("agent_mcp_login", { name, scope, cwd: cwd ?? null });
}

/** Remove an MCP server by name. `cwd` is required for project scope. Returns
 *  whether it existed. */
export async function removeMcpServer(
  name: string,
  scope: "global" | "project",
  cwd?: string,
): Promise<{ removed: boolean }> {
  try {
    await waitForReady();
    return await invoke<{ removed: boolean }>("agent_mcp_remove", {
      name,
      scope,
      cwd: cwd ?? null,
    });
  } catch (e) {
    await logError(`agent_mcp_remove failed: ${String(e)}`);
    return { removed: false };
  }
}

// Single Tauri listener for the whole app, fanned out to local subscribers.
// Registering the OS-level listener once at module scope (not per React mount)
// eliminates the StrictMode/HMR double-mount race where two async `listen()`
// calls leave two live listeners updating two independent state trees.
const localSubscribers = new Set<(e: SidecarEvent) => void>();
let tauriListenerStarted = false;

function ensureTauriListener(): void {
  if (tauriListenerStarted) return;
  tauriListenerStarted = true;
  void appWindow.listen<SidecarEvent>("agent-event", (e) => {
    for (const fn of localSubscribers) fn(e.payload);
  });
}

/**
 * Subscribe to forwarded agent events. Synchronous add/remove against the local
 * fan-out — no async cleanup window, so exactly one render tree sees events.
 */
export function subscribe(onEvent: (e: SidecarEvent) => void): () => void {
  ensureTauriListener();
  localSubscribers.add(onEvent);
  return () => localSubscribers.delete(onEvent);
}

/**
 * Backstop for `waitForReady`. The Rust shell already ends a failed start with
 * its real reason (via `sidecar_port` / `sidecar-error`) and waits up to 180s
 * for a daemon that is slow to come up — first launch after an install or
 * update can sit in macOS's Gatekeeper/XProtect scan for well over 30s.
 */
const READY_BACKSTOP_MS = 200_000;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Wait until this window's agent session exists. Rejects with the concrete
 * reason as soon as the shell reports the start failed (spawn failure, crash
 * loop, session creation error) instead of a generic timeout.
 */
export async function waitForReady(): Promise<void> {
  const immediate = await invoke<number | null>("sidecar_port").catch((error: unknown) => {
    throw new Error(errorText(error));
  });
  if (typeof immediate === "number") return;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const unlisteners: Array<() => void> = [];
    const settle = (error?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(poll);
      for (const unlisten of unlisteners) unlisten();
      if (error === undefined) resolve();
      else reject(new Error(error));
    };
    const timeout = setTimeout(
      () => settle("The agent is taking too long to start."),
      READY_BACKSTOP_MS,
    );
    const track = (pending: Promise<() => void>): void => {
      pending
        .then((unlisten) => {
          if (settled) unlisten();
          else unlisteners.push(unlisten);
        })
        .catch(() => {});
    };
    track(appWindow.listen<number>("sidecar-ready", () => settle()));
    track(appWindow.listen<string>("sidecar-error", (event) => settle(String(event.payload))));
    const poll = setInterval(() => {
      void invoke<number | null>("sidecar_port").then(
        (port) => {
          if (typeof port === "number") settle();
        },
        (error: unknown) => settle(errorText(error)),
      );
    }, 500);
  });
}

/**
 * Restart this window's failed agent start. If the shared daemon itself gave
 * up, the shell respawns it with a fresh retry budget. Pair with re-hydrating.
 */
export async function retryWindowSession(): Promise<void> {
  await invoke("retry_window_session");
}

export type {
  AgentStreamFrame,
  AgentStreamInput,
  AgentStreamOwner,
  Proof,
  ProofStage,
  ProofSummary,
  VisualMedia,
} from "@kenkaiiii/gg-protocol";

/** This window's project Proofs, newest first. */
export async function listProofs(): Promise<ProofSummary[]> {
  await waitForReady();
  const r = await invoke<{ proofs: ProofSummary[] }>("agent_proofs");
  return r.proofs;
}

/** One Proof as it stands now. */
export async function getProof(id: string): Promise<Proof> {
  await waitForReady();
  const r = await invoke<{ proof: Proof }>("agent_proof", { id });
  return r.proof;
}

// Only the bytes are shared. A mounted card may still need its URL after eviction.
const mediaBlobs = new Map<string, Promise<Blob>>();
const MAX_MEDIA_BLOBS = 40;

export async function proofMediaUrl(path: string, mediaType: string): Promise<string> {
  let pending = mediaBlobs.get(path);
  if (!pending) {
    pending = (async () => {
      await waitForReady();
      const bytes = await invoke<ArrayBuffer>("agent_proof_media", { path });
      return new Blob([bytes], { type: mediaType });
    })();
    mediaBlobs.set(path, pending);
    pending.catch(() => {
      if (mediaBlobs.get(path) === pending) mediaBlobs.delete(path);
    });
    if (mediaBlobs.size > MAX_MEDIA_BLOBS) mediaBlobs.delete(mediaBlobs.keys().next().value!);
  }
  return URL.createObjectURL(await pending);
}

export interface AgentStreamStatus {
  source: "browser" | "device" | null;
  owner: AgentStreamOwner;
  watching: boolean;
}

export async function getAgentStreamStatus(): Promise<AgentStreamStatus> {
  await waitForReady();
  return invoke<AgentStreamStatus>("agent_stream_status");
}

/** Start or stop live frames of the agent's browser or device (`agent_stream` events). */
export async function watchAgentStream(on: boolean): Promise<AgentStreamStatus> {
  await waitForReady();
  return invoke<AgentStreamStatus>("agent_stream_watch", { on });
}

/** Take over, give back, or send input while the user drives. */
export async function sendAgentStreamInput(
  input: AgentStreamInput,
): Promise<{ owner: AgentStreamOwner }> {
  await waitForReady();
  return invoke<{ owner: AgentStreamOwner }>("agent_stream_input", { input });
}

const runText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const runPath = (v: unknown): v is string =>
  runText(v) && /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(v) && !v.includes("\0");

function runEvidence(v: unknown): v is WorkspaceEvidence {
  return (
    checklistObject(v) &&
    runPath(v.path) &&
    (v.kind === "image" ||
      v.kind === "video" ||
      (v.kind === "proof" &&
        runText(v.id) &&
        runText(v.stage) &&
        ["plan", "running", "pass", "fail", "partial"].includes(v.stage)))
  );
}

function runSide(v: unknown): v is WorkspaceRunSide {
  const counts = (row: unknown, keys: string[]) =>
    row === null ||
    (checklistObject(row) &&
      keys.every((k) => {
        const n = row[k];
        return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
      }));
  return (
    checklistObject(v) &&
    runText(v.model) &&
    runText(v.branch) &&
    (v.cwd === null || runPath(v.cwd)) &&
    (v.sessionPath === null || runPath(v.sessionPath)) &&
    runText(v.status) &&
    ["starting", "running", "checking", "completed", "failed", "cancelled", "stale"].includes(
      v.status,
    ) &&
    (v.error === null || runText(v.error)) &&
    (v.checkError === null || runText(v.checkError)) &&
    Array.isArray(v.checks) &&
    v.checks.every(
      (c) =>
        checklistObject(c) &&
        runText(c.command) &&
        runText(c.status) &&
        ["pending", "running", "passed", "failed", "cancelled"].includes(c.status) &&
        (c.failure === undefined || typeof c.failure === "string"),
    ) &&
    counts(v.patch, ["files", "additions", "deletions", "binary"]) &&
    counts(v.usage, ["inputTokens", "outputTokens", "cacheRead", "cacheWrite"]) &&
    Array.isArray(v.evidence) &&
    v.evidence.every(runEvidence)
  );
}

function validRun(v: unknown, request: WorkspaceRunRequest): v is WorkspaceRun {
  if (
    !checklistObject(v) ||
    !runText(v.runId) ||
    v.conversationId !== request.conversationId ||
    !runText(v.head) ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v.head) ||
    !runText(v.status) ||
    ![
      "starting",
      "running",
      "cancelling",
      "completed",
      "partial",
      "failed",
      "cancelled",
      "stale",
    ].includes(v.status) ||
    !Array.isArray(v.sides) ||
    v.sides.length !== 2 ||
    !v.sides.every(runSide)
  )
    return false;
  const [a, b] = v.sides;
  if (
    !a ||
    !b ||
    a.model === b.model ||
    a.branch === b.branch ||
    (a.cwd && a.cwd === b.cwd) ||
    (a.sessionPath && a.sessionPath === b.sessionPath)
  )
    return false;
  return request.action === "start"
    ? a.model === request.models[0] && b.model === request.models[1]
    : !request.runId || v.runId === request.runId;
}

export async function nextSteps(request: NextStepsRequest): Promise<NextStepsSnapshot> {
  await waitForReady();
  const result = await invoke<unknown>("agent_next_steps", { request });
  if (
    checklistObject(result) &&
    result.conversationId === request.conversationId &&
    result.runId === request.runId &&
    Array.isArray(result.steps) &&
    result.steps.length <= 5 &&
    result.steps.every(
      (step: unknown, index) =>
        checklistObject(step) &&
        step.id === index + 1 &&
        runText(step.text) &&
        step.text.length <= 320 &&
        (step.after === undefined ||
          (typeof step.after === "number" &&
            Number.isInteger(step.after) &&
            step.after >= 1 &&
            step.after <= index)) &&
        (step.branch === undefined ||
          (runText(step.branch) && /^gg\/next-[a-z0-9-]+$/.test(step.branch))) &&
        typeof step.status === "string" &&
        ["available", "sent", "waiting", "running", "completed", "failed", "blocked"].includes(
          step.status,
        ),
    )
  ) {
    return { conversationId: request.conversationId, runId: request.runId, steps: result.steps };
  }
  throw new Error("Unreadable next steps.");
}

async function workspaceRun(request: WorkspaceRunRequest): Promise<WorkspaceRunResponse> {
  await waitForReady();
  let result: unknown;
  try {
    result = await invoke<unknown>("agent_workspace_run", { request });
  } catch (e) {
    throw sidecarReason(e);
  }
  if (checklistObject(result)) {
    const { state, reason, run } = result;
    if ((state === "idle" || state === "unsupported" || state === "stale") && runText(reason))
      return { state, reason };
    if (state === "run" && validRun(run, request)) return { state, run };
  }
  await logError("agent_workspace_run returned an unreadable comparison");
  throw new Error("The comparison was unreadable.");
}

export function startWorkspaceRun(input: WorkspaceRunStart): Promise<WorkspaceRunResponse> {
  return workspaceRun({ ...input, action: "start" });
}

export function getWorkspaceRun(
  conversationId: string,
  runId?: string,
): Promise<WorkspaceRunResponse> {
  return workspaceRun({ action: "status", conversationId, runId });
}

export function cancelWorkspaceRun(
  conversationId: string,
  runId: string,
): Promise<WorkspaceRunResponse> {
  return workspaceRun({ action: "cancel", conversationId, runId });
}

export async function keepWorkspaceRun(
  conversationId: string,
  runId: string,
  side: 0 | 1,
): Promise<WorkspaceRunResponse> {
  const result = await workspaceRun({ action: "keep", conversationId, runId, side });
  if (result.state === "run") {
    const selected = result.run.sides[side];
    if (
      !selected?.cwd ||
      !selected.sessionPath ||
      !["completed", "failed", "cancelled"].includes(selected.status)
    )
      throw new Error("This comparison is not ready to open.");
    await openSessionWindow({ mode: "code", cwd: selected.cwd, sessionPath: selected.sessionPath });
  }
  return result;
}

export type {
  ShareReviewSource,
  ShareReviewRequest,
  ShareReviewResult,
} from "@kenkaiiii/gg-protocol";
import type { ShareReviewRequest, ShareReviewResult } from "@kenkaiiii/gg-protocol";
export async function reviewExport(request: ShareReviewRequest): Promise<ShareReviewResult> {
  await waitForReady();
  const data = await invoke<ShareReviewResult>("agent_share_review", { request, save: false });
  if (
    !data ||
    !Array.isArray(data.choices) ||
    data.choices.length > 500 ||
    !data.choices.every(
      (c) =>
        typeof c?.id === "string" &&
        /^[a-f0-9]{64}$/.test(c.id) &&
        typeof c.label === "string" &&
        (c.kind === "file" || c.kind === "evidence"),
    ) ||
    (data.warning != null && typeof data.warning !== "string") ||
    (request.selected &&
      (typeof data.html !== "string" ||
        !data.html.startsWith("<!doctype html>") ||
        typeof data.digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.digest)))
  )
    throw new Error("Invalid review");
  return data;
}
export async function saveReview(request: ShareReviewRequest): Promise<boolean> {
  await waitForReady();
  const saved = await invoke<unknown>("agent_share_review", { request, save: true });
  if (typeof saved !== "boolean") throw new Error("Could not save review");
  return saved;
}
