import type { NextStepsSource } from "@kenkaiiii/gg-protocol";
import type { UserAwayReason } from "@kenkaiiii/gg-engine/internal/system-prompt.js";
import type { BackgroundSessionEnd, RunProgress, StoppedDraft } from "@kenkaiiii/gg-protocol";
import type { JiwaStore } from "../chat-agents/jiwa.js";
import type { MemoryStore } from "../chat-agents/memory.js";
import type {
  AgentSession,
  McpServerChange,
} from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import type { AskUserBridge } from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import type {
  AuthMethod,
  AuthMethodMeta,
  AuthProviderMeta,
  AppPaths,
  AuthStorage,
  LocalEndpointKind,
  LocalEndpointProbe,
  OAuthLoginCallbacks,
} from "@kenkaiiii/gg-core";
import type { WorkflowCommandSpec } from "@kenkaiiii/gg-engine/internal/core/autopilot-gate.js";
import type {
  EffectiveKenModel,
  KenModelPref,
} from "@kenkaiiii/gg-engine/internal/core/ken-model.js";
import type { ElicitationBridge } from "@kenkaiiii/gg-engine/internal/core/mcp/elicitation-bridge.js";
import type { BackgroundProcess } from "@kenkaiiii/gg-engine/internal/core/process-manager.js";
import type { RunClaim } from "@kenkaiiii/gg-engine/internal/core/run-claim.js";
import type { GoalRecord } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import type { RunLifecycle } from "@kenkaiiii/gg-engine/internal/core/run-lifecycle.js";
import type { HfSearchRow } from "../hf-pull.js";
import type { McpReadyProbe } from "./mcp-sync.js";
import type { ServeController } from "../modes/serve-mode.js";
import type { GitHubCI } from "@kenkaiiii/gg-engine/internal/utils/github-ci.js";
import type { ShellRunner } from "./shell-runs.js";
import type { UnsavedResults } from "./history-routes.js";
import type { PrCardQueue } from "./pr-card.js";
import type { HfPullState } from "@kenkaiiii/gg-protocol";
import type { PhoneControl } from "./phone-bridge/routes.js";
import type { HfPullJob, SseClient, WorkspaceMode } from "./session-types.js";
import type { Provider } from "@kenkaiiii/gg-ai";

/** Closure state of one `createSession` context that the per-session route
 *  handlers read and write. Built in `createSession`; `let` bindings are
 *  exposed as getter/setter pairs so writes land on the closure variable. */
export interface SessionRouteContext {
  session: AgentSession;
  selectionQueue: Promise<void>;
  readonly drainingStrandedQueue: boolean;
  pendingSendNext?: Promise<void>;
  sendNextEpoch?: number;
  readonly mode: WorkspaceMode;
  readonly allowConversationReferences?: boolean;
  chatAgent: "general" | "therapist" | "research";
  running: boolean;
  readonly runLifecycle: RunLifecycle;
  readonly lastRunOutcome: BackgroundSessionEnd["outcome"] | null;
  autopilot: boolean;
  /** TLDR mode as this session uses it (always false outside Code). */
  readonly tldr: boolean;
  /** Save TLDR mode app-wide and apply it to every window. */
  readonly setTldr: (on: boolean) => Promise<void>;
  readonly kenStatePayload: () => EffectiveKenModel;
  readonly footerExtras: () => {
    contextWindow: number;
    gitBranch: string | null;
    isGitRepo: boolean;
    gitDirtyFileCount: number;
    gitHubIssues: number | null;
    gitHubPRs: number | null;
    gitHubRepoUrl: string | null;
    gitHubCI: GitHubCI | null;
    tasks: BackgroundProcess[];
    additionalRoots: string[];
    worktreeOf: string | null;
    ggWorktreeOf: string | null;
    /** A Play session (a channel's captain, or a coder): Code's lists skip it. */
    play: boolean;
  };
  /** Commands the user runs themselves (`!cmd`). */
  readonly shell: ShellRunner;
  /** Tool results the transcript doesn't have yet: the rest of their step still runs. */
  readonly unsavedResults: UnsavedResults;
  /** PR cards owed to the transcript, shown when the run ends. */
  readonly prCards: PrCardQueue;
  readonly memoryStore: MemoryStore;
  readonly jiwaStore: JiwaStore;
  clientSeq: number;
  readonly clients: Set<SseClient>;
  autopilotActive: boolean;
  readonly pendingPlanForHuman: (
    offeredGeneration: number,
  ) => { planPath: string; content: string } | null;
  readonly paths: AppPaths;
  readonly host: string;
  readonly cwd: string;
  readonly asks: AskUserBridge;
  readonly runClaim: RunClaim;
  /** This window session's daemon id. */
  readonly sessionId: string;
  /** Ids of every live window session whose cwd is `cwd`, this one included. */
  readonly sessionIdsAt: (cwd: string) => string[];
  /** Apply a saved MCP server change to every open window; result per session id. */
  readonly syncMcpServer: (
    name: string,
    probe?: McpReadyProbe,
  ) => Promise<Map<string, McpServerChange | null>>;
  /** Whether any live window session in `cwd` is working right now (see goal list status). */
  readonly busyAt: (cwd: string) => boolean;
  /** Set when this session's cwd is a Goal folder; null for every other session. */
  goal: { dir: string; record: GoalRecord } | null;
  readonly broadcast: (type: string, data: unknown) => void;
  scheduledRunActive: boolean;
  /** Why nobody watches this session's runs whatever started them (Play, Goal), or null. */
  readonly awayReason: () => UserAwayReason | null;
  readonly loadWorkflowCommandSpecs: () => Promise<WorkflowCommandSpec[]>;
  autopilotCancelled: boolean;
  readonly clearPendingPlan: () => void;
  readonly runAgent: (
    label: string,
    run: () => Promise<void>,
    reviewPending?: () => boolean,
  ) => Promise<void>;
  readonly reenterPlanModeForRevision: () => Promise<void>;
  pendingPlanPath: string | null;
  readonly runAutopilotCycle: (originalRequest: string) => Promise<void>;
  readonly runStrandedQueue: () => Promise<void>;
  readonly offerPendingPlan: () => void;
  kenRunning: boolean;
  kenThread?: { source: NextStepsSource; text: string };
  readonly ensureKenSession: () => Promise<AgentSession>;
  gitBranch: string | null;
  injectedAutopilotPrompts: string[];
  readonly broadcastError: (
    type: "error" | "ken_error" | "autopilot_error",
    logLabel: string,
    err: unknown,
  ) => void;
  pendingKenModel: { provider: Provider; model: string } | null;
  readonly syncKenModel: (provider: Provider, model: string) => Promise<void>;
  kenAbort: AbortController;
  kenSession: AgentSession | null;
  readonly runTasks: (startId: string | null, all: boolean) => Promise<void>;
  readonly auth: AuthStorage;
  localProbes: LocalEndpointProbe[];
  readonly localModelBlocker: (modelId: string) => Promise<string | undefined>;
  readonly learnServedContext: (modelId: string, load: boolean) => Promise<void>;
  /** Starts a goal in its briefing when the user's message says to. */
  readonly startGoalFromMessage: (text: string) => Promise<void>;
  kenModelOverride: KenModelPref | null;
  readonly syncKenAutoModel: (provider: Provider, model: string) => Promise<void>;
  autopilotReviewing: boolean;
  taskRunAll: boolean;
  kenAutoAbort: AbortController;
  kenAutoSession: AgentSession | null;
  pendingCancelDrain: { generation: number; text: string; draft?: StoppedDraft } | null;
  readonly CANCEL_TIMEOUT_MS: number;
  /** The global Stop also ends a Fix all run (between steps too). */
  readonly stopFixAll: () => void;
  /** Why a typed prompt or `!` command can't run now (a Fix all run works this checkout), or null. */
  readonly fixAllHolds: () => Promise<string | null>;
  readonly deactivateApprovedPlan: () => void;
  readonly activateApprovedPlan: (planPath: string | undefined) => Promise<number>;
  readonly planProgressPayload: () => { total: number; completed: number[]; steps: string[] };
  /** The run in progress (start, tokens, step), or null between runs. */
  readonly runProgress: () => RunProgress | null;
  /** What a window joining mid-run can't rebuild from history: unsaved replies, armed hooks, compaction. */
  readonly liveRun: () => {
    streamingReply: string;
    kenStreamingReply: string;
    armedHooks: string[];
    compacting: boolean;
  };
  readonly authStatusPayload: () => Promise<{
    providers: (Omit<AuthProviderMeta, "methodDetails"> & {
      connected: boolean;
      connectedMethods: AuthMethod[];
      activeMethod?: AuthMethod | undefined;
      oauthExhaustedUntil?: number | undefined;
      priorityNote?: string | undefined;
      methodGuidance: AuthMethodMeta[];
      claudeCodeInstalled?: boolean | undefined;
      reauthMessage?: string | undefined;
    })[];
    localConnected: boolean;
  }>;
  readonly broadcastAll: (type: string, data: unknown) => void;
  oauthInFlight: boolean;
  readonly oauthInFlightProviders: Set<string>;
  readonly authCallbacks: () => OAuthLoginCallbacks;
  pendingCode: ((code: string) => void) | null;
  /** This window's sign-in in progress: aborting it ends the wait for the browser. */
  oauthAttempt: { readonly abort: AbortController; readonly done: Promise<void> } | null;
  readonly elicitations: ElicitationBridge;
  readonly localStatePayload: () => {
    endpoints: {
      id: string;
      label: string;
      baseUrl: string;
      kind: LocalEndpointKind;
      custom: boolean;
      reachable: boolean;
      reason?: string | undefined;
      models: {
        id: string;
        rawId: string;
        contextWindow: number;
        contextWindowKnown: boolean;
        supportsTools: boolean;
        supportsImages: boolean;
        supportsThinking: boolean;
        loaded?: boolean | undefined;
      }[];
    }[];
  };
  readonly scanLocalModels: (force: boolean) => Promise<LocalEndpointProbe[]>;
  hfPull: HfPullJob | null;
  readonly hfPullPayload: (s: HfPullJob) => HfPullState;
  readonly hfSearch: (query: string) => Promise<HfSearchRow[]>;
  readonly startHfPull: (repo: string) => Promise<HfPullState>;
  readonly cancelHfPull: () => boolean;
  serveController: ServeController | null;
  /** The phone bridge, once started (Settings › Remote › Phone). */
  readonly phone: () => PhoneControl | null;
}
