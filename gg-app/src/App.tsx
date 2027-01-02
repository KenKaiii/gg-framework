import { stoppedText, type StopSource } from "./run-stopped";
import { Icon } from "./Icon";
import { DotCritter } from "./DotCritter";
import { dotLookFor } from "./CritterMark";
import {
  Suspense,
  lazy,
  useState,
  useRef,
  useEffect,
  startTransition,
  useLayoutEffect,
  useCallback,
  useMemo,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import { createChatLayoutMotion } from "./chat-layout-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { theme } from "./theme";
import { activeChatErrorId, readChatError } from "./chat-error";
import { showScreen as showScreenNow } from "./view-transition";
import {
  waitForReady,
  retryWindowSession,
  getState,
  kickoffGoal,
  pauseGoal,
  resumeGoal,
  setCritterModel,
  getPlayState,
  addPlayFolder,
  removePlayChannel,
  removePlayFolder,
  setPlayProjectAbout,
  setPlayProjectWatch,
  refreshPlayProjectAbout,
  updatePlayChannel,
  sendPrompt as sendPromptNow,
  sendKenPrompt,
  setAutopilot,
  setTldr,
  AgentCancelError,
  type CancelFailure,
  type CancelResult,
  cancel,
  newSession,
  selectProject,
  listModels,
  switchModel,
  isSwitchModelError,
  switchKenModel,
  listCommands,
  listSkills,
  type SkillInfo,
  addWorkspaceFolder,
  removeWorkspaceFolder,
  cancelQueued,
  setQueuedMode,
  updateQueuedNext,
  sendQueuedNow,
  type AttachmentChip,
  type PromptMeta,
  type QueuedMessage,
  type PlayChannelState,
  type PlayCoderState,
  type PlayRequest,
  listHistory,
  listShellSuggestions,
  type ShellSuggestion,
  listTasks,
  type ChecklistEntry,
  runTask,
  runAllTasks,
  deleteTask,
  setKnowledgeOff,
  newWindow,
  focusWindowByOffset,
  arrangeAllWindows,
  restoreTarget,
  type RestoreTarget,
  acceptPlan as acceptPlanIPC,
  subscribe,
  windowLabel,
  setWindowTitle,
  workspaceProductName,
  type AgentState,
  type HistoryEntry,
  type HistoryPreview,
  type WorkspaceMode,
  type ModelOption,
  type SlashCommand,
  type BackgroundTask,
  type ProjectTask,
  type FileHit,
  searchFiles,
  type PromptSegment,
  answerAskUser,
  selectWorkspace,
  isSupersededSelection,
  getSettings,
  importTranscript,
  openProjectPath,
  focusWindow,
  openSessionWindow,
  setProjectHidden,
  listSessionPage,
  reportWindowSession,
  type SessionStatus,
  type WindowSessionMode,
  type PreviewStack,
  openUrl,
  type PrAnswer,
  type PrRef,
  openWhatsNewWindow,
} from "./agent";
import { isWorking } from "./session-status";
import { changesReply, latestPrCards, prCardItem, shipReply } from "./pr-card";
import { refreshShipStatus, ShipButton, shippedToast, useMergedBranch } from "./GitShipModal";
import {
  answerAskItem,
  askItemFor,
  closeAsks,
  dropSupersededAsks,
  firstOpenAskId,
  isAskUserPrompt,
  parseOpenAskPrompts,
  withOpenAsks,
} from "./ask-user";
import {
  advanceAsk,
  askFlowFor,
  backAsk,
  freshAskFlow,
  togglePick,
  type AskFlow,
} from "./ask-flow";
import { glowPlacement, glowStateFor, glowVars } from "./window-glow";
import { autosizeComposer } from "./composer-autosize";
import {
  createEntranceLifetime,
  dissolveInVisible,
  prefersReducedMotion,
  revealWhenSettled,
} from "./transcript-motion";
import { createLiveTextStore, LiveTextContext } from "./live-text";
import { resumedQueue, withQueuedRows } from "./queued-bubble";
import { keepShownRows, withLiveRows } from "./live-rows";
import { groupFromHistory } from "./subagent-groups";
import { mergeProofRows } from "./proof-items";
import { LatestToolsContext, latestToolsId } from "./ToolActivity";
import { WorkingLineSlot, type WorkingLineProps, type WorkingState } from "./WorkingLine";
import { useTaskActivity } from "./useTaskActivity";
import { useKenMentor } from "./useKenMentor";
import { useAutopilot } from "./useAutopilot";
import { parseRunProgress, runStepLabel } from "./task-activity";
import {
  parsePlanProgress,
  parseQueued,
  useAgentEvents,
  withCallsEnded,
  type EndedCall,
  type RunEnd,
} from "./useAgentEvents";
import type { CritterGroup } from "./floor-agents";
import { AsciiLane } from "./AsciiLane";
import { DigitalSand } from "./DigitalSand";
import {
  COORDINATOR_KEY,
  EMPTY_TALLY,
  coordinatorAtWork,
  goalWorkerPhases,
  tallyGoal,
  type GoalTally,
} from "./goal-progress";
import { loadModelsInto, type ModelSelect } from "./ModelSelect";
import {
  describeSchedule,
  isScheduleDraft,
  parseScheduleCommand,
  withInterval,
} from "./scheduleCommand";
import { useSchedules } from "./useSchedules";
import { appendReferencedFiles, parseReferencedFiles } from "./ReferencedFiles";
import { appendSkills, parseSkills } from "./SkillChips";
import { filterByName, hoistCommand, menuToken, type MenuToken } from "./composer-tokens";
import type { MenuCommand } from "./SlashMenu";
import { TasksModal } from "./TasksModal";
import { ChecklistScreen } from "./ChecklistScreen";
import { checklistSetupRun } from "./checklist-setup";
import { NotesModal } from "./NotesModal";
import { FoldersPanel } from "./FoldersPanel";
import { LivePreviewPanel } from "./LivePreviewPanel";
import { livePreviewAvailable } from "./livePreviewAvailable";
import { previewStart } from "./preview-start";
import { useLivePreview } from "./useLivePreview";
import { isHiddenScroller } from "./transcript-pin";
import { emptyTranscriptStatus } from "./transcript-status";
import { MOTION_STARTERS } from "./motion-starters";
import type { PlanDecision } from "./PlanDecisionNotice";
import { AsciiNotice, KenPowerBanner } from "./KenPowerBanner";
import { McpElicitModal } from "./McpElicitModal";
import { ProjectPicker } from "./ProjectPicker";
import { type DraftEnhancement, followDraftEdit, rebaseSegments } from "./PromptEnhancement";
import { chatWorkspacePath, motionWorkspacePath } from "./motion-workspace";

// Both goal forms share a file picker that other workspaces never need.
const GitPane = lazy(() => import("./GitPane").then((m) => ({ default: m.GitPane })));
const InitGitModal = lazy(() =>
  import("./InitGitModal").then((m) => ({ default: m.InitGitModal })),
);
const AppPreview = lazy(() => import("./AppPreview").then((m) => ({ default: m.AppPreview })));
const FeatureMapPanel = lazy(() =>
  import("./FeatureMapPanel").then((m) => ({ default: m.FeatureMapPanel })),
);
const FixesPanel = lazy(() => import("./FixesPanel").then((m) => ({ default: m.FixesPanel })));
const AgentBrowserPane = lazy(() =>
  import("./AgentBrowserPane").then((m) => ({ default: m.AgentBrowserPane })),
);
const PlayProjectsPane = lazy(() =>
  import("./PlayProjectsPane").then((m) => ({ default: m.PlayProjectsPane })),
);
const GoalSetup = lazy(() =>
  import("./GoalSetup").then((module) => ({ default: module.GoalSetup })),
);
const GoalSettingsModal = lazy(() =>
  import("./GoalSettingsModal").then((module) => ({ default: module.GoalSettingsModal })),
);
// Brain and plan review only open on demand, so they stay out of the first load.
const MemoryModal = lazy(() =>
  import("./MemoryModal").then((module) => ({ default: module.MemoryModal })),
);
const TranscriptJumpControls = lazy(() =>
  import("./TranscriptJumpControls").then((m) => ({ default: m.TranscriptJumpControls })),
);
const historyPages = () => import("./history-pages").catch(() => null);
const PromptOutline = lazy(() =>
  import("./PromptOutline").then((module) => ({ default: module.PromptOutline })),
);
const PlanReviewModal = lazy(() =>
  import("./PlanReviewModal").then((module) => ({ default: module.PlanReviewModal })),
);
import { HomeSuggestions, HomeView, StartGreeting, type HomeCard } from "./HomeView";
import { Pill } from "./settings-ui";
import { StudioHome } from "./StudioHome";
import {
  homeGroups,
  homeSelection,
  homeTarget,
  homeWork,
  type HomeSelection,
} from "./home-recents";
import { useListOrder } from "./list-order";
import { railStart, sessionModeOf, type EntryView } from "./app-entry-view";
import { useShell } from "./useShell";
import { usePanelState } from "./usePanelState";
import { AppShell, useShellHost } from "./AppShell";
import { NEW_LABEL, type IconRailProps, type StartMode } from "./IconRail";
import { folderName as projectFolderName, PlaySidebar } from "./PlaySidebar";
import { PlayRequestsTray } from "./PlayRequestsTray";
import { PlayProjectsKey } from "./WorkspaceHeaderActions";
import { PlayChannelNew } from "./PlayChannelNew";
import {
  PlayChannelEmpty,
  currentPlayThread,
  playPlaceOf,
  PlayTabTitle,
  PlayView,
  usePlayState,
} from "./PlayView";
import { LEAD_CRITTER, PlaySkinContext, playRunIds, type PlaySkin } from "./play-skin";
import { coderCritter } from "./play-faces";
import { playHiddenSteps } from "./play-steps";
import { PlayWorkingLine } from "./PlayWorkingLine";
import { deleteBlocked, type SessionSidebarProps } from "./SessionSidebar";
import { StatusGlyph } from "./StatusGlyph";
import { continuesSession, latestFile, useContinuations } from "./session-continuations";
import {
  adjacentVisit,
  confirmVisit,
  emptyNavigation,
  forgetVisits,
  type LastModeSession,
  type SessionVisit,
} from "./session-navigation";
import {
  bgStatus,
  pendingOpenLanded,
  useModeList,
  useSidebarProjects,
  withParkedNew,
  withoutParked,
  withPendingOpen,
  type ParkedSession,
  withPendingOpenRows,
  type PendingOpen,
  type ModeRow,
  type SidebarProject,
  type SidebarSession,
  type SidebarView,
} from "./useWindowSessions";
import { routeSessionClick, sessionView, sidebarViewFor } from "./sidebar-routing";
import { useSetupReady } from "./useSetupReady";
import { TAIL_FIRST_ROWS, useTailFirst } from "./useTailFirst";

/** How long a clicked row stays marked opening after its session opened, at most. */
const PENDING_OPEN_GRACE_MS = 3000;
// How long "Sending…" waits for a run that may never come before it goes.
const SENDING_GIVE_UP_MS = 15_000;
/** How long after a session opens the dock's growth is followed, not glided (past revealWhenSettled's cap). */
const DOCK_OPEN_SETTLE_MS = 800;
/** How long a Play thread's switch waits on its chat once the session is selected. */
const PLAY_PREVIEW_WAIT_MS = 400;
/** How long after a session starts opening each frame re-checks the chat sits at the bottom. */
const OPEN_PIN_MS = 1200;
import { forgetPreview, prefetchPreview, readyPreview } from "./session-preview";
import { nextRequest, waitingRequests } from "./needs-you";
import { useStableProps } from "./stable-props";
import { showsQueuedBubble, submitDisposition } from "./submit-disposition";
import { Toaster } from "./Toaster";
import { useWindowFocused } from "./useWindowFocused";
import { formatWorkspaceTitle } from "./workspace-title";
import {
  IMPLEMENT_PLAN_PROMPT,
  firstPromptTitle,
  firstUserPrompt,
  sessionTitleOf,
} from "./chat-title";
import { SettingsScreen, type SettingsTabId } from "./SettingsScreen";
import { markPhoneAppSeen, phoneAppSeen } from "./phone-app";
import { PromptSendProvider, warmMarkdown } from "./Markdown";
import { TranscriptSkeleton } from "./Skeleton";
import type { DeleteTarget } from "./SessionDialogs";

const sessionDialogs = () => import("./SessionDialogs");
const DeleteGoalModal = lazy(() => sessionDialogs().then((m) => ({ default: m.DeleteGoalModal })));
const DeleteSessionModal = lazy(() =>
  sessionDialogs().then((m) => ({ default: m.DeleteSessionModal })),
);
const DeleteSessionsModal = lazy(() =>
  sessionDialogs().then((m) => ({ default: m.DeleteSessionsModal })),
);
const RenameSessionModal = lazy(() =>
  sessionDialogs().then((m) => ({ default: m.RenameSessionModal })),
);
import {
  hideRows,
  hideSessions,
  markHidden,
  nextAfterDelete,
  pruneHidden,
  type HiddenSessions,
} from "./session-deletes";
import { recoverPromptLabel } from "./prompt-labels";
import { playSound } from "./sounds";
import { countPlanSteps } from "./plan-steps";
import { toast } from "./toast";
import { takeNewBlockedSkillMessages } from "./blocked-skills";
import { collapseSecurityRows, takeNewSecurityNotices } from "./security-notices";
import {
  MAX_ATTACHMENT_BYTES,
  stoppedAttachments,
  attachmentBytes,
  attachmentChips,
  toWire,
  type PendingAttachment,
  textAttachment,
} from "./attachments";
import { SelectionActions } from "./SelectionActions";
import { ModelNamesContext, mergeModelSwitches } from "./model-switch";
import { toQuote } from "./selection-quote";
import type { ConversationTurn, NextStepsSource } from "./agent";
import type { QueueActions } from "./TranscriptRow";
import { TranscriptRows } from "./TranscriptRows";
import { useFinalReplies } from "./TimeMarker";
import { nextId, lastIssuedId, type Item, type LiveToolEntry } from "./transcript-item";
import { TranscriptPool } from "./TranscriptPool";
import { createTranscriptCache, sameConversation } from "./transcript-cache";
import { useTranscriptScroll } from "./useTranscriptScroll";
import { useTrayIntents } from "./useTrayIntents";
import { useAttachments } from "./useAttachments";
import { useDragOverlay, useWindowFileDrop } from "./useFileDrop";
import { DeckMenu, DeckSwitches, TitleBarActions } from "./WorkspaceHeaderActions";
import { useFeatureMap } from "./useFeatureMap";
import { fixAllBadge } from "./fix-all";
import { useFixAll } from "./useFixAll";
import { noteMeta, noteText, usePreviewNotes } from "./preview-notes";
import type { PickedOnPage } from "./AppPreview";
import type { GitPaneState, GitSection } from "./GitPane";
import { CodePanelTabs, type CodeView } from "./SidePanelTabs";
import {
  closePanel,
  openTab,
  shownTab,
  toggleTab,
  type SidePanelOpen,
  type SidePanelTab,
} from "./side-panel";
import { needsALook } from "./feature-map";
import { useAppPreview } from "./useAppPreview";
import { devUrlFor, pickedLabel } from "./preview-pages";
import { sessionKey, setProjectPinned, useSessionMarks } from "./session-marks";
import { railUnread, usePlayUnreadTracking, useUnreadSnapshot } from "./session-unread";
import { draftKey, useSessionDrafts } from "./session-drafts";
import { useSessionAttachments, useSessionSelection } from "./session-attachments";
import { dockGlides, nextDockHeight } from "./dock-height";
import { createReaderPlace } from "./scroll-anchor";
import { Deck, type DeckPanelId } from "./Deck";
import { doubleCheckPrompt, hasConversation, setDoubleCheck, useDoubleCheck } from "./double-check";
import { useChecklist } from "./useChecklist";
import { useProjectNotes } from "./useProjectNotes";
import { useTranscriptExport } from "./useTranscriptExport";
import { useWindowOrder } from "./useWindowOrder";
import { Composer, type ShellMenu } from "./Composer";
import { SidebarUpdate } from "./SidebarUpdate";
import { usePromptHistory } from "./usePromptHistory";
import { usePromptEnhance } from "./usePromptEnhance";
import { shellCommandFromInput, shellItemFromHistory, useShellRuns } from "./useShellRuns";
import { filterShellSuggestions, shellEnterPicks } from "./shell-menu";
import { BOOT_DATA_WAIT_MS, isAppReady, markAppReady } from "./boot";
import "./App.css";
import "./Deck.css";
import { NewProjectModal } from "./NewProjectModal";
import "./Studio.css";
import "./Play.css";

// No Play thread on screen: no rows grouped.
const NO_PLAY_RUNS: ReadonlySet<number> = new Set();
const NO_PLAY_HIDDEN: ReadonlySet<number> = new Set();

const PLAY_LAST_KEY = "gg.play.last";

/** The channel Play's rail key opens next time (shared by every window). */
function rememberPlayChannel(id: string): void {
  try {
    localStorage.setItem(PLAY_LAST_KEY, id);
  } catch {
    /* storage blocked: Play opens the newest channel instead */
  }
}

/** The channel you were last in, else the newest one, else null. */
export function lastPlayChannel(channels: readonly PlayChannelState[]): PlayChannelState | null {
  let last: string | null = null;
  try {
    last = localStorage.getItem(PLAY_LAST_KEY);
  } catch {
    /* storage blocked */
  }
  const remembered = channels.find((c) => c.id === last);
  if (remembered) return remembered;
  return [...channels].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

const INPUT_PLACEHOLDER = "Ask anything, @ to mention, / for commands";

// Info row shown when a video attachment is sent to a model without native
// video analysis. Shared by the live send path and history restore so the
// resumed transcript matches the live one exactly.
const VIDEO_CAPABILITY_WARNING =
  "This model can't watch video directly. The agent can still extract frames or audio with ffmpeg if needed — switch to a video-capable model (Kimi, MiniMax, MiMo) for native video analysis.";

// `/schedule` lives in the webview, not the sidecar's command registry: it
// registers a recurring timer instead of prompting the agent. Declared here so
// the palette can still discover it alongside the real slash commands.
const SCHEDULE_COMMAND: SlashCommand = {
  name: "schedule",
  aliases: ["sched"],
  description: "Run a prompt on a repeating schedule — <prompt> | 15m | [times]",
  source: "built-in",
};

// `/rename` is run by the app (it opens the rename box), never sent to the agent.
const RENAME_COMMAND: MenuCommand = {
  name: "rename",
  aliases: [],
  description: "Rename this session",
  source: "built-in",
  icon: "pen",
};

export type { Item, TranscriptImage } from "./transcript-item";

type OpeningReadout = NonNullable<HistoryPreview["readout"]> & {
  taskCount?: number;
};

function readoutOf(
  state: AgentState,
  tokens = state.contextTokens ?? 0,
  tasks = state.tasks,
): OpeningReadout {
  return {
    provider: state.provider,
    model: state.model,
    thinkingLevel: state.thinkingLevel ?? null,
    supportedThinkingLevels: state.supportedThinkingLevels ?? [],
    planMode: state.planMode === true,
    contextWindow: state.contextWindow ?? 0,
    contextTokens: tokens,
    taskCount: Array.isArray(tasks) ? tasks.filter((task) => task.exitCode === null).length : 0,
    running: state.running,
    kenRunning: state.kenRunning === true,
    reviewPending: state.reviewPending === true,
  };
}

type RunBoundary = { startedAt: number | null };

function reconcileRun(state: AgentState, change: RunBoundary | null): AgentState {
  if (!change) return state;
  const running = change.startedAt !== null;
  return {
    ...state,
    running,
    runState: running ? "running" : "idle",
    runProgress: running ? change : undefined,
    streamingReply: undefined,
  };
}

/** What the title row shows of a clicked session before its state loads. */
interface OpeningHead {
  conversationId?: string;
  sessionLabel?: string;
  cwd: string;
  sessionPath: string | null;
  title: string | null;
  chatAgent?: SidebarSession["chatAgent"];
  git?: GitPaneState;
  workingStatus?: SessionStatus;
  readout?: HistoryPreview["readout"];
}

function showSessionNotices(st: AgentState): void {
  for (const message of takeNewBlockedSkillMessages(st.blockedSkills, localStorage)) {
    toast(message, "warning", 8000);
  }
  for (const message of takeNewSecurityNotices(st.installedThreats, localStorage)) {
    toast(message, "warning", 12000);
  }
}

function gitHeaderOf({
  cwd,
  ggWorktreeOf,
  isGitRepo,
  gitBranch,
  gitDirtyFileCount,
  gitHubRepoUrl,
  gitHubPRs,
  gitHubIssues,
  gitHubCI,
}: GitPaneState): GitPaneState {
  return {
    cwd,
    ggWorktreeOf,
    isGitRepo,
    gitBranch,
    gitDirtyFileCount,
    gitHubRepoUrl,
    gitHubPRs,
    gitHubIssues,
    gitHubCI,
  };
}

function openingHeadOf(
  session: SidebarSession,
  project: SidebarProject,
  preview?: HistoryPreview,
): OpeningHead {
  return {
    cwd: project.path,
    conversationId: session.conversationId,
    sessionPath: session.path,
    title: session.title || null,
    sessionLabel: session.sessionLabel ?? preview?.sessionLabel,
    workingStatus: isWorking(session.status) ? session.status : undefined,
    readout: session.readout,
    chatAgent: session.chatAgent,
  };
}

// On restore, saved replies can arrive before either the sidebar or /state knows the conversation.
function savedReplyConversation(items: readonly Item[]): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "assistant" && item.completedReply) return item.completedReply.conversationId;
  }
}

/** " in <folder>" for a suggestion's wording, or nothing. */
function folderNameOf(cwd: string | undefined): string {
  const name = cwd?.split(/[\\/]/).filter(Boolean).pop();
  return name ? ` in ${name}` : "";
}

/**
 * The transcript rows for a session's saved history (the agent's /history, or a
 * preview of it read before the session opens): what reopening shows, 1:1 with live.
 */
function itemsFromHistory(
  history: readonly HistoryEntry[],
  pendingShellRuns: Parameters<typeof shellItemFromHistory>[2],
  runStartedAt: number | null,
  runChanged = false,
  issueId = nextId,
): Item[] {
  const rows = collapseSecurityRows(
    // A run that ended since the read finished its images too.
    (runChanged ? history.filter((h) => !h.generatingImage) : history).map((h): Item => {
      // Tool-produced images (screenshots, generate_image) — reconstructed
      // from persisted ImageContent blocks, downsampled by the sidecar.
      if (h.toolImages && h.toolImages.length > 0)
        return {
          kind: "images",
          id: issueId(),
          images: h.toolImages.map((img) => ({ src: img.src, path: img.path })),
        };
      if (h.generatingImage)
        return { kind: "generating_image", id: issueId(), ...h.generatingImage };
      if (h.toolVideos && h.toolVideos.length > 0)
        return { kind: "videos", id: issueId(), videos: h.toolVideos };
      if (h.proof) return { kind: "proof", id: issueId(), proof: h.proof };
      // A run of tool calls, folded as a finished live block would be.
      if (h.tools && h.tools.calls.length > 0) {
        const last = h.tools.calls[h.tools.calls.length - 1];
        // A run stays live between calls, even when every command has returned.
        const inRun = (at?: number) =>
          runStartedAt !== null && at !== undefined && at >= runStartedAt;
        const going = h.tools.calls.some((c) => (!runChanged && c.running) || inRun(c.at));
        return {
          kind: "tools",
          id: issueId(),
          tools: h.tools.calls.map((c) => ({
            toolCallId: c.id,
            name: c.name,
            args: c.args,
            status:
              c.running && (!runChanged || inRun(c.at)) ? ("running" as const) : ("done" as const),
            isError: c.isError,
            ...(c.result !== undefined ? { result: c.result } : {}),
            ...(c.at !== undefined ? { at: c.at } : {}),
          })),
          startedAt: h.tools.calls[0]?.at,
          ...(going ? {} : { endedAt: last?.at ?? 0 }),
          ...(h.tools.turnMs !== undefined ? { turnMs: h.tools.turnMs } : {}),
          ...(h.tools.questionWaitMs !== undefined
            ? { questionWaitMs: h.tools.questionWaitMs }
            : {}),
        };
      }
      // Sub-agents restore as they stand now, under the ids their live updates use.
      if (h.subagentGroup && h.subagentGroup.length > 0)
        return groupFromHistory(issueId(), h.subagentGroup, runChanged);
      if (
        h.ask &&
        isAskUserPrompt(h.ask.prompt) &&
        h.ask.prompt.questions.every((q) => typeof h.ask?.answers?.[q.id] === "string")
      ) {
        const { prompt, answers, answeredBy } = h.ask;
        return { kind: "ask", id: issueId(), prompt, answers, answeredBy, sent: true };
      }
      if (h.hook) return { kind: "hook", id: issueId(), hook: h.hook };
      // A resumed compacted session shows the quiet compaction notice in
      // place of the raw summary body (counts aren't persisted).
      if (h.compacted)
        return {
          kind: "compaction",
          id: issueId(),
          status: "done",
          originalCount: h.compactionCounts?.originalCount,
          newCount: h.compactionCounts?.newCount,
        };
      // Persisted display-only markers: plan-mode banner, task header,
      // error rows, and the video-capability info row — all rendered
      // identically to their live counterparts.
      if (h.plan) return { kind: "plan", id: issueId(), reason: h.plan.reason };
      if (h.task) return { kind: "task", id: issueId(), title: h.task.title };
      if (h.error) {
        return {
          kind: "error",
          id: issueId(),
          ...readChatError({ ...h.error }, h.error.scope, true),
        };
      }
      if (h.security)
        return {
          kind: "security",
          id: issueId(),
          rule: h.security.rule,
          target: h.security.target,
        };
      if (h.infoKind === "video_warning")
        return { kind: "info", id: issueId(), text: VIDEO_CAPABILITY_WARNING };
      if (h.shell) return shellItemFromHistory(h.shell, issueId(), pendingShellRuns);
      if (h.checkoutNotice) return { kind: "info", id: issueId(), text: h.checkoutNotice };
      if (h.stopped) return { kind: "info", id: issueId(), text: stoppedText(h.stopped.source) };
      if (h.modelSwitch)
        return {
          kind: "model_switch",
          id: issueId(),
          from: h.modelSwitch.from,
          to: h.modelSwitch.to,
        };
      if (h.turnReview) return { kind: "turn_review", id: issueId(), turn: h.turnReview };
      if (h.prCard) return prCardItem(h.prCard, issueId());
      // Ken "Send to GG Coder" prompts: restore the shimmer label, not the
      // full prompt body (matches live).
      if (h.kenSent && h.role === "user")
        return { kind: "user", id: issueId(), text: h.text, at: h.at, kenSent: true };
      // Persisted Ken (mentor) turns: his reply restores as a Ken bubble,
      // the `@Ken` question as a Ken-tinted user bubble (matches live).
      if (h.ken && h.role === "assistant")
        return { kind: "ken", id: issueId(), text: h.text, kenSource: h.kenSource };
      if (h.ken && h.role === "user")
        return { kind: "user", id: issueId(), text: h.text, ken: true, kenSource: h.kenSource };
      // Persisted autopilot verdict marker: render identically to the
      // live item so a resumed session never shows the raw verdict text
      // (e.g. "ALL_CLEAR") the model actually replied with.
      if (h.autopilot)
        return {
          kind: "autopilot",
          id: issueId(),
          phase: h.autopilot.phase,
          reason: h.autopilot.reason,
          body: h.autopilot.body,
          copySeed: h.autopilot.copySeed,
        };
      if (h.role !== "user")
        return {
          kind: h.role,
          id: issueId(),
          text: h.text,
          at: h.at,
          completedReply: h.completedReply,
        };
      if (h.text.trim() === IMPLEMENT_PLAN_PROMPT)
        return { kind: "plan_decision", id: issueId(), decision: "accepted" };
      // App-button prompts (e.g. "Initialize Git") were shown live as a
      // friendly shimmer label, not the expanded body. The label is
      // webview-only, so recover it from the restored prompt text. Slash
      // commands are already collapsed to `/name` by the sidecar (h.command).
      const label = !h.command ? recoverPromptLabel(h.text) : null;
      // Recover @-referenced files and $-picked skills appended to the prompt
      // so resumed sessions show the same chips (and clean text) as when sent.
      const withSkills = !h.command && label === null ? parseSkills(h.text) : null;
      const parsed =
        !h.command && label === null ? parseReferencedFiles(withSkills?.text ?? h.text) : null;
      return {
        kind: "user",
        id: issueId(),
        text: parsed ? parsed.text : h.text,
        ...(h.at !== undefined ? { at: h.at } : {}),
        command: !h.attachments?.length && (h.command || label !== null),
        ...(label !== null ? { label } : {}),
        images: h.images && h.images.length > 0 ? h.images : undefined,
        ...(h.attachments && h.attachments.length > 0 ? { attachments: h.attachments } : {}),
        ...(parsed && parsed.files.length > 0 ? { files: parsed.files } : {}),
        ...(withSkills && withSkills.skills.length > 0 ? { skills: withSkills.skills } : {}),
        ...(h.enhancements && h.enhancements.length > 0 ? { enhancements: h.enhancements } : {}),
        ...(h.prAnswer ? { prAnswer: h.prAnswer } : {}),
        ...(h.play ? { play: h.play } : {}),
      };
    }),
  );
  // The same PR opened again in a later run keeps only its newest card.
  return mergeModelSwitches(mergeProofRows(latestPrCards(rows)));
}

function recalledPrompts(history: readonly HistoryEntry[]): string[] {
  return history
    .filter((h) => h.role === "user" && !(!h.command && recoverPromptLabel(h.text)))
    .map((h) => {
      const parsed = !h.command ? parseReferencedFiles(parseSkills(h.text).text) : null;
      return (parsed ? parsed.text : h.text).trim();
    })
    .filter((t, i, a) => t.length > 0 && a[i - 1] !== t);
}

function previewWorkingLine(progress: HistoryPreview["progress"]): WorkingLineProps | null {
  const run = parseRunProgress(progress?.runProgress);
  if (!run) return null;
  const { total, completed, steps } = parsePlanProgress(progress?.planProgress);
  return {
    startedAt: run.startedAt,
    activity: runStepLabel(run.step),
    updates: run.updates,
    plan: total > 0 ? { done: completed.size, total, steps } : null,
  };
}

function transcriptView(key: number, host: HTMLDivElement) {
  return { key, nodes: host.getElementsByTagName("*").length };
}

function App({ afterSetup = false }: { afterSetup?: boolean }): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [transcriptCache] = useState(() => createTranscriptCache<Item>(5));
  const viewSequence = useRef(0);
  const [view, setView] = useState({ active: 0, parked: [] as number[], warm: false });
  const liveRegionRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const chatLayout = useMemo(
    () =>
      createChatLayoutMotion(() => ({
        transcript: scrollRef.current,
        surfaces: [liveRegionRef.current, composerRef.current],
      })),
    [],
  );
  const [items, updateItems] = useState<Item[]>([]);
  const pendingPreview = useRef<Promise<HistoryPreview | null> | null>(null);
  // Until a session opening has settled (Infinity while it loads), its rows
  // land where they belong: nothing on screen is news yet, so nothing glides.
  const openSettleUntilRef = useRef(Infinity);
  // Every change to the rows is captured first, whoever makes it (the agent,
  // Ken, autopilot, a shell run, an answered question), so the rows it moves
  // glide to their new place instead of landing there in one frame.
  const setItems = useCallback(
    (update: Parameters<typeof updateItems>[0]) => {
      if (performance.now() >= openSettleUntilRef.current) chatLayout.capture();
      updateItems(update);
    },
    [chatLayout],
  );
  // Text of the reply streaming right now, grown outside `items` so each chunk
  // re-renders only that row (live-text.ts). One store for the window's life.
  const [liveText] = useState(createLiveTextStore);
  // Ken Kai (mentor agent): own running flag, token/thinking metrics, streaming
  // bubble, and `ken_*` SSE handling. Lives in its own hook; App just consumes
  // the state for rendering and delegates ken events to `handleKenEvent`.
  const { kenRunning, kenRunStartTs, handleKenEvent } = useKenMentor({
    setItems,
    nextId,
    liveText,
  });
  // Ken's face talks on the reply he is streaming right now: the last row,
  // while his run is live. Only that row's props change, so memo holds.
  const currentErrorId = useMemo(() => activeChatErrorId(items), [items]);
  const lastItem = items[items.length - 1];
  const talkingKenId = kenRunning && lastItem?.kind === "ken" ? lastItem.id : null;
  // Autopilot Ken (auto-reviewer): consumes the `autopilot_*` event family into
  // compact transcript markers + a "Ken reviewing…" flag. Separate hook, same
  // shared setItems/nextId pattern as useKenMentor.
  const { autopilotReviewing, handleAutopilotEvent } = useAutopilot({ setItems, nextId });
  const [input, setInput] = useState("");
  const [composerFull, setComposerFull] = useState(false);
  const [shellSuggestions, setShellSuggestions] = useState<ShellSuggestion[]>([]);
  const [shellIndex, setShellIndex] = useState(0);
  // The input the `!` picker was closed for (Esc or a pick); it reopens on edit.
  const [shellMenuDismissedFor, setShellMenuDismissedFor] = useState<string | null>(null);
  // The input the user last moved the picker's highlight for (↑/↓).
  const [shellNavigatedFor, setShellNavigatedFor] = useState<string | null>(null);
  // Shell-style prompt history for ↑/↓ recall in the chat input. Newest entries
  // last. `historyIndex` is null while editing a fresh draft; stepping ↑ walks
  // backwards into history, ↓ forwards. `historyDraftRef` stashes the in-progress
  // text so stepping ↓ past the newest entry restores what was being typed.
  const promptHistoryRef = useRef<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const historyDraftRef = useRef("");
  const {
    attachments,
    setAttachments,
    attachmentsLoading,
    setAttachmentsLoading,
    attachmentReadsRef,
    attachmentGenerationRef,
    clearAttachments,
    stageAttachments,
    isFileDragOver,
    setIsFileDragOver,
    fileInputRef,
    addFiles,
    removeAttachment,
  } = useAttachments();
  // The most recent prompt-enhancement result. `plain` is the text now in the
  // textarea; `segments` drive the highlighted terms in the sent bubble. Edits
  // re-anchor the segments onto the new text (followDraftEdit), keeping every
  // corrected term the edit didn't touch. `enhancing` shows the pulse on the
  // Enhance pill mid-call.
  const [enhancement, setEnhancement] = useState<DraftEnhancement | null>(null);
  const [enhancing, setEnhancing] = useState(false);
  // Composer sends so far: a change tells the composer strips (attachments,
  // @-files) to drop what the send cleared in that commit.
  const [sendCount, setSendCount] = useState(0);
  // Drives the Matrix dissolve→decode animation over the input while enhancing.
  // `newText` is null until the enhancer returns (dissolve/scramble), then the
  // enhanced text (decode). Null when no animation is playing.
  const [enhanceAnim, setEnhanceAnim] = useState<{
    oldText: string;
    newText: string | null;
  } | null>(null);
  // Holds the resolved enhancement so the animation's onDone can apply it once
  // the decode settles (rather than popping the text in mid-animation).
  const pendingEnhanceRef = useRef<{ enhanced: string; segments: PromptSegment[] } | null>(null);
  // Number of messages queued mid-run (injected as steering by the sidecar).
  const [queuedCount, setQueuedCount] = useState(0);
  // Pending queued messages, so each can be cancelled individually. Kept
  // alongside the count because the sidecar is the source of truth for both.
  const queueUpdateRef = useRef<ReturnType<typeof parseQueued>>(null);
  const runBoundaryRef = useRef<RunBoundary | null>(null);
  const [queuedMessages, updateQueuedMessages] = useState<QueuedMessage[]>([]);
  const [state, setState] = useState<AgentState | null>(null);
  // The clicked session's folder and title, for the title row while its state loads.
  const [openingHead, setOpeningHead] = useState<OpeningHead | null>(null);
  const projectHeaders = useRef(new Map<string, GitPaneState>());
  // Its row's title, the last word on what the opened session is called: some
  // (a Fix all step Ken sent) have no prompt or saved title of their own.
  const openedTitle =
    openingHead &&
    (!state ||
      (state.sessionPath &&
        openingHead.sessionPath &&
        sessionKey(state.sessionPath) === sessionKey(openingHead.sessionPath)))
      ? openingHead.title
      : null;
  // The sidebar list to keep while a switched-to workspace loads (sidebarViewFor).
  const [loadingView, setLoadingView] = useState<SidebarView | null>(null);
  // Transient "KEN IS ON"/"KEN IS OFF" takeover banner shown when Autopilot
  // is toggled. Null = not showing; the banner clears itself via `onDone`
  // once its slide-out animation finishes.
  const [kenPowerBanner, setKenPowerBanner] = useState<"on" | "off" | null>(null);
  // "TLDR IS ON/OFF", said over the chat like Ken's; the latest switch wins.
  const [tldrBanner, setTldrBanner] = useState<"on" | "off" | null>(null);
  const [running, updateRunning] = useState(false);
  // Sent while idle and waiting for the run to start: the working line says "Sending…".
  const [sending, setSending] = useState(false);
  // A mentor turn can start in the same event batch as a build, before React commits.
  const runningRef = useRef(false);
  const setRunning = useCallback((value: boolean) => {
    runningRef.current = value;
    updateRunning(value);
  }, []);
  const sendCountRef = useRef(0);
  const sendPrompt = useCallback((...args: Parameters<typeof sendPromptNow>): Promise<void> => {
    const n = ++sendCountRef.current;
    if (!runningRef.current) setSending(true);
    const sent = sendPromptNow(...args);
    // A prompt that never starts a run (a failed send, a command) mustn't leave it showing.
    const giveUp = () => {
      if (sendCountRef.current === n) setSending(false);
    };
    sent.then(() => setTimeout(giveUp, SENDING_GIVE_UP_MS), giveUp);
    return sent;
  }, []);
  useEffect(() => {
    if (running) setSending(false);
  }, [running]);
  // Last composer keystroke (0 = none since this chat opened). The first
  // keystroke after opening or a >4 min idle pause prewarms the prompt cache.
  const lastKeystrokeAtRef = useRef(0);
  // Commit the outcome with run_end: an intervening idle report revives the mid-run disk snapshot.
  const [lastRun, setLastRun] = useState<{
    outcome: RunEnd["outcome"];
    ignoreErrorsThrough: number;
  } | null>(null);
  const onRunEnd = useCallback((run: RunEnd) => {
    // A cancelled run can emit its own abort error, but later errors still count.
    setLastRun({
      outcome: run.outcome,
      ignoreErrorsThrough: run.outcome === "cancelled" ? lastIssuedId() : run.fromItemId,
    });
  }, []);
  const standaloneKen = useRef<number | null>(null);

  // Stable per window: seeded off the label, so a tiled grid never shows the
  // same glow twice, and a given window keeps its placement across reloads.
  const glowStyle = useMemo(() => glowVars(glowPlacement(windowLabel)), []);
  const glowState = glowStateFor(running, lastRun !== null);
  const cancelling = state?.runState === "cancelling";
  const [status, setStatus] = useState("connecting to agent\u2026");
  // The goal tally doesn't move the transcript; tool rows capture their own layout via setItems.
  const [liveToolFeed, setLiveToolFeed] = useState<LiveToolEntry[]>([]);
  const setQueuedMessages = useCallback(
    (update: Parameters<typeof updateQueuedMessages>[0]) => {
      if (performance.now() >= openSettleUntilRef.current) chatLayout.capture();
      updateQueuedMessages(update);
    },
    [chatLayout],
  );
  const [, setTokens] = useState(0);
  const [doneStatus, setDoneStatus] = useState<string | null>(null);
  // Pending plan awaiting review (the markdown). Non-null opens the review modal.
  const [planReview, setPlanReview] = useState<string | null>(null);
  // Bumped to remount the plan-review box (fresh, undecided) after a refused
  // Accept so the user can decide again.
  const [planReviewAttempt, setPlanReviewAttempt] = useState(0);
  // Path of the plan awaiting review, captured from `plan_exit`. Needed on accept
  // to bake the plan's `## Steps` into the agent's system prompt so it emits
  // `[DONE:n]` progress markers (drives the activity bar's Plan Steps widget).
  const planReviewPathRef = useRef<string | null>(null);
  const [planSteps, setPlanSteps] = useState<string[]>([]);
  const [planTotal, setPlanTotal] = useState(0);
  const [planDone, setPlanDone] = useState<Set<number>>(new Set());
  // Refs mirror the plan progress state for the memoized SSE event handler,
  // which intentionally does not re-capture React state on every render.
  const planTotalRef = useRef(0);
  const planDoneRef = useRef<Set<number>>(new Set());
  // Approval-time count kept only as a compatibility fallback for an older
  // sidecar whose session_reset has no canonical live-file total.
  const pendingPlanTotalRef = useRef<number | null>(null);
  // Append the approval only after the sidecar confirms the handoff.
  const pendingPlanDecisionRef = useRef<PlanDecision | null>(null);
  // Bumped each time this window switches conversation: work started before a
  // switch must not touch the conversation now on screen.
  const switchEpochRef = useRef(0);
  // The decided plan, kept on screen while the crew's payoff and the dissolve play.
  const [closingPlan, setClosingPlan] = useState<string | null>(null);
  const closingPlanRef = useRef<string | null>(null);
  useEffect(() => {
    closingPlanRef.current = closingPlan;
  });
  // A new plan to review while the last one's payoff plays: show it fresh.
  useEffect(() => {
    if (planReview === null || closingPlanRef.current === null) return;
    if (planReview === closingPlanRef.current) return;
    setClosingPlan(null);
    setPlanReviewAttempt((attempt) => attempt + 1);
  }, [planReview]);
  const [, setIsThinking] = useState(false);
  const [, setThinkingStartTs] = useState<number | null>(null);
  const [, setThinkingAccumMs] = useState(0);
  const [models, setModels] = useState<ModelOption[]>([]);
  // The background model load gave up (every retry failed). The footer
  // pickers say so instead of claiming they are still connecting.
  const [modelsFailed, setModelsFailed] = useState(false);
  // Hydration couldn't reach the agent. Shown in place of the endless
  // "connecting to agent…" line, with a way to try again.
  const [connectError, setConnectError] = useState<string | null>(null);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  // Caret offset in the composer, tracked so the `/schedule` hint can highlight
  // the slot the user is currently typing in.
  const [caret, setCaret] = useState(0);
  // `/schedule` runtime. Fires each due prompt through the normal send path,
  // skipping any occurrence that comes due mid-run rather than stacking agents.
  // In-memory for the life of the window — see useSchedules.
  const { schedules, addSchedule, stopSchedule } = useSchedules({
    queuedPrompts: useMemo(() => queuedMessages.map((m) => m.text), [queuedMessages]),
    onFire: useCallback((prompt: string) => {
      // keepInput: the user did not press Enter for this — leave whatever they
      // are typing untouched.
      submitTextRef.current(prompt, undefined, { keepInput: true, scheduled: true });
    }, []),
  });
  // `@`-mention file picker state. `mention` is the active token being typed
  // (its query + where it starts in the input); `fileMatches` is the live
  // search result; `fileIndex` is the keyboard-highlighted row.
  // The `/`, `@` or `$` word at the caret; which menu it opens depends on its trigger.
  const [mention, setMention] = useState<MenuToken | null>(null);
  const [fileMatches, setFileMatches] = useState<FileHit[]>([]);
  // The file search for the current `@` query hasn't answered yet.
  const [fileSearching, setFileSearching] = useState(false);
  const [fileIndex, setFileIndex] = useState(0);
  // `$` skills picker: the skills offered, the highlighted row, and the picked
  // ones (chips, named to the agent on send).
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [skillIndex, setSkillIndex] = useState(0);
  // Footer extras mirrored from the sidecar: live background tasks and the
  // running context-window usage (input-side tokens of the latest turn).
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [contextTokens, setContextTokens] = useState(0);
  // Project task list (the agent's `tasks` tool store), shown in the deck.
  // Updated live via the `tasks_list` SSE event while a run-all sweep advances.
  const [projectTasks, setProjectTasks] = useState<ProjectTask[]>([]);
  const [deckPanel, setDeckPanel] = useState<DeckPanelId | null>(null);
  const [nextTarget, setNextTarget] = useState<string | null>(null);
  const nextMessage = queuedMessages.find((m) => m.id === nextTarget && !m.delivering);
  // The checklist is a deck tool like Notes: open while the deck shows it.
  const showChecklist = deckPanel === "checklist";
  const setShowChecklist = useCallback((next: SetStateAction<boolean>) => {
    setDeckPanel((open) => {
      const isOpen = open === "checklist";
      const want = typeof next === "function" ? next(isOpen) : next;
      if (want) return "checklist";
      return isOpen ? null : open;
    });
  }, []);
  // The window shell: which screen shows before a session is chosen, the
  // reopened picker, the workspace mode, and the sidebar (useShell.ts).
  const shell = useShell(afterSetup);
  const {
    needsProject,
    setNeedsProject,
    workspaceMode,
    setWorkspaceMode,
    entryView,
    setEntryView,
    settingsTab,
    setSettingsTab,
    showPicker,
    setShowPicker,
  } = shell;
  const [pickerFor, setPickerFor] = useState<SidebarView | "home" | null>(null);
  const homeShown = needsProject ? entryView === "home" : showPicker && pickerFor === "home";
  // A session opened from Home's list keeps that list and Home's rail key while it
  // shows, so every mode's work stays one click away; a rail mode leaves Home.
  const [homeBrowsing, setHomeBrowsing] = useState(false);
  const [lastHome, setLastHome] = useState<HomeSelection | null>(null);
  const homeOrder = useListOrder("home");
  const homeKept = homeBrowsing && (needsProject ? entryView === "play" : !showPicker);
  // The mode a rail key is opening: its key and list show at once, before its session lands.
  const [switchTo, setSwitchTo] = useState<{
    mode: SidebarView | "home";
    keepPlayList: boolean;
  } | null>(null);
  const startingMode = switchTo?.mode;
  // A channel can be open under either list. Keep Play's own frame whole until the switch lands.
  const showPlayList = switchTo ? switchTo.keepPlayList : !homeKept;
  const folderLookup = useRef(0);
  const [playOn, setPlayOn] = useState(false);
  const [playOpening, setPlayOpening] = useState<"from-home" | "other" | null>(null);
  // Until Play lands, keep Home's list instead of flashing the underlying session's mode.
  const homeList = startingMode
    ? startingMode === "home"
    : homeShown || homeKept || (playOpening === "from-home" && !playOn);
  // Switch drafts with the preview, before the session's history is ready.
  const [openingDraft, setOpeningDraft] = useState<string | null>(null);
  // An unsaved conversation has no file key yet. Keep its original draft through a checkout move.
  const [checkoutDraft, setCheckoutDraft] = useState<string | null>(null);
  const owner = needsProject
    ? null
    : state && !state.sessionPath && checkoutDraft
      ? checkoutDraft
      : (draftKey(state, windowLabel) ?? openingDraft);
  const {
    restore: restoreStoppedText,
    source: draftSource,
    setSource: setKenSource,
  } = useSessionDrafts(owner, input, setInput, localStorage, state === null);
  const restoreStoppedFiles = useSessionAttachments(
    owner,
    attachments,
    setAttachments,
    undefined,
    state === null,
  );
  const [pickedSkills, setPickedSkills, restoreSkills] = useSessionSelection<string[]>(
    owner,
    state === null,
    [],
  );
  const [mentionedPaths, setMentionedPaths, restoreMentions] = useSessionSelection<string[]>(
    owner,
    state === null,
    [],
  );
  const [conversationTurns, setConversationTurns, restoreConversation, restoreStoppedTurns] =
    useSessionSelection<ConversationTurn[]>(owner, state === null, []);
  const [conversationToken, setConversationToken] = useState<MenuToken | null>(null);
  const previewNotes = usePreviewNotes(owner, state === null);
  const [previewPick, setPreviewPick, restorePick] = useSessionSelection<PickedOnPage | null>(
    owner,
    state === null,
    null,
  );
  const lastDrain = useRef<string | null>(null);
  const requestCancel = useCallback(
    (source: StopSource) => {
      if (cancelling) return;
      const generation = hydrateGenerationRef.current;
      const restore = ({ drained, draft }: CancelResult | CancelFailure) => {
        const id = draft?.ids?.[0];
        if (id) {
          const key = `${owner}:${id}`;
          if (lastDrain.current === key) return;
          lastDrain.current = key;
        }
        if (typeof drained === "string") restoreStoppedText(drained);
        if (draft) restoreStoppedFiles(stoppedAttachments(draft));
        const turns = draft?.conversationTurns;
        if (turns?.length)
          restoreStoppedTurns((existing) => [
            ...new Map([...existing, ...turns].map((t) => [t.turn, t])).values(),
          ]);
      };
      void cancel(source).then(restore, (error: unknown) => {
        if (error instanceof AgentCancelError) restore(error.failure);
        if (generation !== hydrateGenerationRef.current) return;
        setState((previous) =>
          previous ? { ...previous, running: true, runState: "running" } : previous,
        );
        setRunning(true);
        setStatus("cancellation failed; agent still running");
      });
    },
    [cancelling, owner, restoreStoppedText, restoreStoppedFiles, restoreStoppedTurns, setRunning],
  );
  // Setup already opened a Code session in this window.
  const [restoreChecked, setRestoreChecked] = useState(afterSetup);
  // Bumped on each workspace/session choice to force re-hydration.
  const [hydrateNonce, setHydrateNonce] = useState(0);
  const { activity, handleActivityEvent } = useTaskActivity(hydrateNonce);
  // In-flight guard for starting a new session.
  /** The added folder being removed right now (Remove folder panel). */
  const [removingFolder, setRemovingFolder] = useState<string | null>(null);
  const [newSessionBusy, setNewSessionBusy] = useState(false);
  const { exporting, exportTranscript } = useTranscriptExport();
  const { appUpdate, homeRefreshSignal, setHomeRefreshSignal } = useTrayIntents({
    // Called only after mount, once these (below) exist.
    onStart: (mode) => {
      shell.closePeek();
      setHomeBrowsing(false);
      if (mode === "play") {
        openPlay();
        return;
      }
      setPlayOpening(null);
      leavingPlayRef.current = playOn;
      if (mode === "code") showCodeHome();
      else if (mode === "goal") {
        // The goals list behind the New goal dialog, as the rail's Goal key shows it.
        showGoals();
        setNewDialog("goal");
      } else openFresh(mode);
    },
    onSettings: () => {
      shell.closePeek();
      if (!settingsShown) openSettings();
    },
  });
  // Initialize-git modal (shown via the top-right button when not yet a repo).
  const [showInitGit, setShowInitGit] = useState(false);
  // Previews can paint the session, but only the live session can take actions.
  const [hydrated, setHydrated] = useState(false);
  const [previewLine, setPreviewLine] = useState<WorkingLineProps | null>(null);
  const [openingReadout, setOpeningReadout] = useState<OpeningReadout | null>(null);
  const readouts = useRef(new Map<string, OpeningReadout>());
  const previewReadout = !hydrated && !state ? openingReadout : null;
  // Bridge a short gap in the inert footer, never a slow or superseded switch.
  const [outgoingModel, setOutgoingModel] =
    useState<Pick<ModelOption, "name" | "provider" | "endpoint">>();
  const heldCaption = !hydrated && !state && !previewReadout?.model ? outgoingModel : undefined;
  useEffect(() => {
    if (!heldCaption) return;
    const timer = window.setTimeout(() => setOutgoingModel(undefined), 250);
    return () => window.clearTimeout(timer);
  }, [heldCaption]);
  const listedModel = openingHead?.readout;
  const previewName =
    previewReadout?.modelName ??
    (listedModel?.model === previewReadout?.model ? listedModel?.modelName : undefined);
  // Fresh drafts and known-empty previews start centered before history arrives.
  const [openingEmpty, setOpeningEmpty] = useState(false);
  // The restored session's chat is on screen from its preview (the splash can lift).
  const [bootShown, setBootShown] = useState(false);
  // This window's code session while nothing's been sent in it: its file has no
  // messages yet, so no sidebar list has it once the window leaves.
  const unsentSession: ParkedSession | null =
    hydrated &&
    !needsProject &&
    workspaceMode === "code" &&
    state &&
    !state.goal &&
    // Play's sessions never park in Code's list.
    !state.play &&
    state.sessionPath &&
    items.length === 0
      ? { cwd: state.cwd, sessionPath: state.sessionPath, conversationId: state.conversationId }
      : null;
  // Those this window left, still listed in the sidebar; opened again here, one
  // is this window's own row once more.
  const [parkedNew, setParkedNew] = useState<readonly ParkedSession[]>([]);
  const openSessionPath = state?.sessionPath;
  useEffect(() => {
    if (openSessionPath)
      setParkedNew((p) =>
        p.some((s) => s.sessionPath === openSessionPath)
          ? p.filter((s) => s.sessionPath !== openSessionPath)
          : p,
      );
  }, [openSessionPath]);
  // First transcript id that should animate in. Everything restored by a
  // hydrate gets a lower id, so reopening a session (or switching projects)
  // lands instantly and only rows that arrive live afterwards rise into place.
  // Infinity while hydrating: nothing animates until the history is settled.
  const [liveFromId, setLiveFromId] = useState(Number.POSITIVE_INFINITY);
  const entrances = useMemo(() => createEntranceLifetime(liveFromId), [liveFromId]);
  // Children consume before playback; this parent effect settles the newest
  // message too, in case its row's own effect never ran.
  useLayoutEffect(() => {
    const last = items[items.length - 1];
    if (last) entrances.settle(last.id);
  }, [entrances, items]);

  const readyRef = useRef(false);
  // Bumped by every hydrate. Lets work that outlives a hydrate (a project
  // switch, or re-selecting a session) tell whether its result is still wanted.
  const hydrateGenerationRef = useRef(0);
  // Mirror of `state` for use inside the memoized event handler (which doesn't
  // re-capture state). Lets turn_end pick the right context-token formula by
  // provider without re-subscribing the SSE listener on every state change.
  const stateRef = useRef<AgentState | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Bumped each time the transcript is reloaded from the session file.
  const [transcriptEpoch, setTranscriptEpoch] = useState(0);
  const [historyBefore, setHistoryBefore] = useState<number>();
  const [earlierWorkers, setEarlierWorkers] = useState<HistoryPreview["earlierWorkers"]>();
  const pageRequest = useRef<Promise<unknown> | null>(null);
  const resyncPrompts = useRef<string[] | null>(null);
  const resetPages = useCallback((before?: number, workers?: HistoryPreview["earlierWorkers"]) => {
    setEarlierWorkers(workers);
    resyncPrompts.current = null;
    pageRequest.current = null;
    setHistoryBefore(before);
  }, []);
  const loadOlder = useCallback(
    async (reveal?: (id: number) => void) => {
      if (historyBefore === undefined || pageRequest.current) return;
      const generation = hydrateGenerationRef.current;
      const request = Promise.all([listHistory(historyBefore), historyPages()]);
      pageRequest.current = request;
      const [page, pages] = await request;
      if (pageRequest.current !== request) return;
      pageRequest.current = null;
      if (generation !== hydrateGenerationRef.current || !page.history.length || !pages) return;
      const { rows, prompts: earlier } = pages.earlierPage(
        page,
        historyBefore,
        promptHistoryRef.current[0],
        (entries, id) => itemsFromHistory(entries, [], null, false, id),
        recalledPrompts,
      );
      setHistoryBefore(page.before);
      if (!rows.length) return;
      promptHistoryRef.current.unshift(...earlier);
      setHistoryIndex((index) => (index === null ? null : index + earlier.length));
      reveal?.(rows[0].id);
      updateItems((current) => mergeProofRows(latestPrCards(pages.prependRows(rows, current))));
    },
    [historyBefore],
  );
  const readEarlier = hydrated && historyBefore !== undefined ? loadOlder : undefined;
  // NOTE: the build-session event machine's private refs (streaming bubble id,
  // rAF buffer, per-run accumulators, sub-agent / compaction group ids) now live
  // inside the useAgentEvents hook. Only the cross-cutting refs that App's render
  // + other handlers also touch (stateRef above, the plan refs + stickToBottom
  // below) stay here and are passed into the hook.

  const {
    stickToBottomRef,
    lastScrollTopRef,
    noteTranscriptViewport,
    readerPlaceRef,
    onHostChange,
    switchReading,
    preserveReading,
    restoring,
    places,
    jumpToPrompt,
    scrollToBottom,
    maybeScrollToBottom,
    following,
    windowStart,
    visibleItems,
    firstNewId,
    windowRef,
    newMarkerRef,
    onTranscriptScroll,
    onTranscriptWheel,
    jumpToLatest,
    jumpToNew,
    jumpToAsk,
  } = useTranscriptScroll({
    items,
    scrollRef,
    chatLayout,
    loadOlder: readEarlier,
    before: hydrated ? (historyBefore ?? 0) : undefined,
    hydrating: !hydrated,
  });
  // A Play to-do's View from another session: jump to its question once that session has loaded.
  const pendingAskJumpRef = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const want = pendingAskJumpRef.current;
    if (!want || !hydrated) return;
    if (Date.now() - want.at > 20_000) {
      pendingAskJumpRef.current = null;
      return;
    }
    if (!items.some((it) => it.kind === "ask" && it.prompt.id === want.id)) return;
    pendingAskJumpRef.current = null;
    requestAnimationFrame(() => jumpToAsk(want.id));
  }, [items, hydrated, jumpToAsk]);
  // A long reopened conversation paints its newest rows first.
  // The newest rows fill the view once they reach a screen past its top (an unmeasured view counts as full).
  const transcriptFilled = useCallback((): boolean => {
    const el = scrollRef.current;
    return !el || el.clientHeight === 0 || el.scrollHeight >= el.clientHeight * 1.5;
  }, [scrollRef]);
  const holdReader = useCallback(
    (el: HTMLElement) => {
      if (!stickToBottomRef.current && readerPlaceRef.current?.hold())
        lastScrollTopRef.current = el.scrollTop;
    },
    [lastScrollTopRef, stickToBottomRef, readerPlaceRef],
  );
  const mountedItems = useTailFirst(
    visibleItems,
    transcriptEpoch,
    () => {
      // A reader can scroll up before the older rows have finished mounting.
      if (stickToBottomRef.current) scrollToBottom();
      else if (scrollRef.current) holdReader(scrollRef.current);
    },
    transcriptFilled,
    restoring || (view.warm && !hydrated),
  );
  const opening = state === null && !needsProject && workspaceMode === "code";
  const openingLine = opening && !running ? previewLine : null;
  // Until the session's state arrives, its preview says whether a turn is going.
  const shownRunning =
    running ||
    (!hydrated &&
      !state &&
      (previewReadout?.running ?? Boolean(openingHead?.workingStatus || openingLine)));
  // The preview owns the time lane until history catches up, even if state already says idle.
  const finalReplyTimes = useFinalReplies(items, shownRunning || openingLine !== null);
  const newestToolsId = useMemo(() => latestToolsId(items), [items]);
  // The chat's last row ends in its own time lane (a finished turn's reply or tool
  // block), so the working line's slot can fold away.
  const lastItemId = items[items.length - 1]?.id;
  const tailHasTimeLane =
    items.length === 0 ||
    lastItem?.kind === "pr_card" ||
    (lastItemId !== undefined && finalReplyTimes.get(lastItemId) !== undefined);

  const setDragOverActive = useDragOverlay({ isFileDragOver, setIsFileDragOver });

  // Add text to the end of the draft, after `separator`, and focus the message box.
  const appendToDraft = useCallback((text: string, separator = " "): void => {
    if (!text) return;
    const append = (prev: string): string => {
      if (!prev.trim()) return text;
      if (separator === " ") return `${prev}${/\s$/.test(prev) ? "" : " "}${text}`;
      return `${prev.replace(/\s+$/, "")}${separator}${text}`;
    };
    setInput(append);
    // A live enhancement's `plain` is the current draft, so the same append
    // re-anchors its highlights; a stale one is discarded on the next edit/send.
    setEnhancement((current) =>
      current ? followDraftEdit(current, current.plain, append(current.plain)) : null,
    );
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const quoteSelection = useCallback(
    (text: string) => appendToDraft(toQuote(text), "\n\n"),
    [appendToDraft],
  );
  const attachSelection = useCallback(
    (text: string) => {
      void stageAttachments(async () => [textAttachment("selection.md", text)]);
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [stageAttachments],
  );

  const insertDroppedFolderPaths = useCallback(
    (paths: string[]): void => {
      if (paths.length > 0) appendToDraft(paths.join(" "));
    },
    [appendToDraft],
  );

  // A captured transaction follows once after autosizing; don't force layout twice.
  useLayoutEffect(() => {
    if (!chatLayout.capturing()) maybeScrollToBottom();
  }, [items, windowStart, running, doneStatus, queuedCount, chatLayout, maybeScrollToBottom]);

  // …and keep re-pinning while the chrome below the transcript ANIMATES its
  // height. The queued-message strip (`.queued-bar`) slides open over 260ms, the
  // attachment / referenced-file bars and the live tool panel do the same; every
  // frame of that animation steals a few more pixels from the transcript AFTER
  // the layout effect above has already run, which is why a just-queued user
  // bubble ends up sliding under the composer while a normal send (no strip, no
  // height animation) looks fine. A ResizeObserver on the transcript viewport
  // fires on each of those frames, so the newest row stays visible for the whole
  // transition. It complements the layout effect rather than replacing it: an RO
  // only fires when the VIEWPORT resizes, so content growth (streaming tokens,
  // images) still needs the effect above. Shrinking the viewport never fires a
  // scroll event (scrollTop stays valid), so the stick-to-bottom pin survives and
  // a user scrolled up reading is still left alone.
  //
  // Attached through a callback ref, not an effect on `scrollRef.current`: the
  // transcript unmounts whenever a picker/home view takes over the window, and a
  // mount-time effect would observe a stale (or null) node after it comes back.
  const transcriptAnchorOffRef = useRef<(() => void) | null>(null);
  const suspendedView = useRef<ReturnType<typeof transcriptView> | undefined>(undefined);
  const attachTranscript = useCallback(
    (el: HTMLDivElement | null) => {
      onHostChange(!!el);
      // Leaving through a picker or Play detaches the host before the next session is chosen.
      suspendedView.current =
        !el && scrollRef.current ? transcriptView(view.active, scrollRef.current) : undefined;
      scrollRef.current = el;
      if (el) {
        lastScrollTopRef.current = el.scrollTop;
        noteTranscriptViewport(el);
      }
      transcriptAnchorOffRef.current?.();
      transcriptAnchorOffRef.current = null;
      readerPlaceRef.current = null;
      if (!el || typeof ResizeObserver === "undefined") return;
      readerPlaceRef.current = createReaderPlace(el);
      // Width changes resize nearly every row. Correct scroll once, before that paint.
      const rows = new ResizeObserver(() => {
        if (scrollRef.current !== el || isHiddenScroller(el)) return;
        if (noteTranscriptViewport(el)) chatLayout.resized();
        if (stickToBottomRef.current) scrollToBottom();
        else holdReader(el);
      });
      rows.observe(el, { box: "border-box" });
      for (const child of el.children) rows.observe(child);
      const added = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node instanceof Element) rows.observe(node);
          for (const node of record.removedNodes) if (node instanceof Element) rows.unobserve(node);
        }
      });
      added.observe(el, { childList: true });
      transcriptAnchorOffRef.current = () => {
        rows.disconnect();
        added.disconnect();
      };
    },
    [
      scrollToBottom,
      stickToBottomRef,
      chatLayout,
      lastScrollTopRef,
      noteTranscriptViewport,
      holdReader,
      readerPlaceRef,
      onHostChange,
      view.active,
    ],
  );

  // The dock floats over the conversation's bottom edge, so the transcript
  // doesn't shrink when it grows (a wrapping draft, a panel opening). Its
  // height goes to the frame as --dock-h, which the transcript reserves as
  // bottom padding; a pinned chat then follows the bottom in the same frame,
  // so the newest message is never left behind the dock.
  //
  // A callback ref, like the transcript's: the dock unmounts whenever a picker
  // takes over the window, and must be observed afresh when it comes back.
  const transcriptFrameRef = useRef<HTMLDivElement>(null);
  const [promptSlot, setPromptSlot] = useState<HTMLDivElement | null>(null);
  const dockElRef = useRef<HTMLDivElement | null>(null);
  const dockRoRef = useRef<ResizeObserver | null>(null);
  // A session opening grows the dock as its live run lands (tool feed, activity
  // bar): that's the chat arriving, followed in place, never glided up from below.
  useLayoutEffect(() => {
    openSettleUntilRef.current = hydrated ? performance.now() + DOCK_OPEN_SETTLE_MS : Infinity;
  }, [hydrated, hydrateNonce]);
  const syncDockHeight = useCallback((): boolean => {
    const dock = dockElRef.current;
    const frame = transcriptFrameRef.current;
    if (!dock || !frame) return false;
    const height = nextDockHeight(dock, frame.style.getPropertyValue("--dock-h"));
    if (height === null) return false;
    frame.style.setProperty("--dock-h", height);
    return true;
  }, []);
  const dockRef = useCallback(
    (dock: HTMLDivElement | null) => {
      dockRoRef.current?.disconnect();
      dockRoRef.current = null;
      dockElRef.current = dock;
      if (!dock) return;
      const apply = (): void => {
        const frame = transcriptFrameRef.current;
        if (!frame) return;
        const current = frame.style.getPropertyValue("--dock-h");
        const next = nextDockHeight(dock, current);
        if (next === null) return;
        // A step nobody captured (a panel opening, a draft wrapping or being
        // deleted). The transcript has not heard yet, so its rows are still
        // where they were: capture them here and glide, instead of following.
        // Mid-resize the box just follows: gliding rows on every frame of a
        // drag made the whole chat jitter.
        const glide = dockGlides(current, next, {
          settling: performance.now() < openSettleUntilRef.current,
          capturing: chatLayout.capturing(),
          resizing:
            document.documentElement.hasAttribute("data-resizing") ||
            !!dock.closest("[data-shell-split], [data-shell-dock], [data-dragging]"),
        });
        if (glide) chatLayout.capture();
        frame.style.setProperty("--dock-h", next);
        if (!glide) maybeScrollToBottom();
        else if (chatLayout.commit(stickToBottomRef.current, scrollToBottom) && scrollRef.current)
          lastScrollTopRef.current = scrollRef.current.scrollTop;
      };
      apply();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(apply);
      observer.observe(dock);
      dockRoRef.current = observer;
    },
    [chatLayout, lastScrollTopRef, maybeScrollToBottom, scrollToBottom, stickToBottomRef],
  );

  // Whether the hydrating commit brought restored history (read just below).
  const restoredRowsRef = useRef(false);
  // The transcript on screen while hydrating is a remembered copy (transcriptCache):
  // the fresh one replaces it in place, with no hide-and-dissolve.
  const cachedViewRef = useRef(false);
  // The rows on screen now, for a load deciding whether it changes them.
  const shownItemsRef = useRef<readonly Item[]>([]);
  useLayoutEffect(() => {
    restoredRowsRef.current = items.length > 0;
    shownItemsRef.current = items;
    // A ready frame can reconcile an empty transcript without actually adding a row.
    if (items.length > 0) pendingPreview.current = null;
  }, [items]);
  // A long restore mounts its older rows a couple of frames late (useTailFirst).
  const tailPendingRef = useRef(false);
  useLayoutEffect(() => {
    tailPendingRef.current = mountedItems.length < visibleItems.length;
  }, [mountedItems, visibleItems]);

  // While a session opens (its preview, then its load, then its older rows
  // mounting), every frame checks the chat is still at the bottom before it
  // paints. Growth the observers can't see (a margin, a marker settling) would
  // otherwise show one frame short of the bottom, then slide. Only for the
  // opening's first moments, so an idle chat costs nothing.
  useEffect(() => {
    let frame = 0;
    const until = performance.now() + OPEN_PIN_MS;
    const guard = (): void => {
      const el = scrollRef.current;
      if (el && stickToBottomRef.current && el.scrollHeight - el.clientHeight - el.scrollTop > 1)
        scrollToBottom();
      if (performance.now() < until) frame = requestAnimationFrame(guard);
    };
    frame = requestAnimationFrame(guard);
    return () => cancelAnimationFrame(frame);
  }, [hydrateNonce, transcriptEpoch, hydrated, scrollRef, stickToBottomRef, scrollToBottom]);

  // Settle the scroll position after a session hydrates. The single layout-effect
  // scroll above runs the instant `items` is set, but the transcript keeps
  // growing afterward — web fonts swap in (FOUT reflows text taller), code blocks
  // and markdown finish laying out — which leaves the view pinned a little above
  // the true bottom. Re-pin across the next two frames and once fonts are ready,
  // gated on stick-to-bottom so it never yanks the view if the user scrolled up.
  // Only a cold launch needs the font-settling curtain. On a switch the tail
  // is already pinned, even when history beats the preview.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!hydrated || !el) return;
    const showNow = isAppReady() || cachedViewRef.current || !stickToBottomRef.current;
    cachedViewRef.current = false;
    let cancelled = false;
    const fontsReady = document.fonts?.ready;
    void fontsReady?.then(() => {
      if (!cancelled) maybeScrollToBottom();
    });
    if (restoredRowsRef.current && !showNow) {
      const cancelReveal = revealWhenSettled(el, maybeScrollToBottom, {
        ready: fontsReady,
        busy: () => tailPendingRef.current,
      });
      return () => {
        cancelled = true;
        cancelReveal();
      };
    }
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      maybeScrollToBottom();
      if (scrollRef.current && !showNow) dissolveInVisible(scrollRef.current);
      raf2 = requestAnimationFrame(maybeScrollToBottom);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [hydrated, hydrateNonce, maybeScrollToBottom, stickToBottomRef]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const windowFocused = useWindowFocused();
  const sendDisabled =
    attachmentsLoading ||
    previewNotes.blocked ||
    (!input.trim() &&
      attachments.length === 0 &&
      mentionedPaths.length === 0 &&
      pickedSkills.length === 0 &&
      !previewNotes.hasText);
  // While a session opens (its state cleared until it loads) the preview and
  // map keep their place: unmounting and remounting them on every switch
  // stalled the very frame the new session appeared in.
  const previewNow = livePreviewAvailable(workspaceMode, needsProject, state);
  const [canLivePreview, setCanLivePreview] = useState(previewNow);
  if (!opening && previewNow !== canLivePreview) setCanLivePreview(previewNow);
  const livePreview = useLivePreview(canLivePreview);

  const { handleWindowDragEnter, handleWindowDragOver, handleWindowDragLeave, handleWindowDrop } =
    useWindowFileDrop({
      setDragOverActive,
      stageAttachments,
      attachmentGenerationRef,
      insertDroppedFolderPaths,
      addFiles,
    });

  // Preview rows can arrive before state. Keep the name the user clicked until then.
  const savedTitle = state ? state.sessionTitle : (openedTitle ?? undefined);
  const sessionLabel = state ? state.sessionLabel : openingHead?.sessionLabel;
  const chatTitle =
    workspaceMode === "chat" ? (sessionLabel ?? savedTitle ?? firstUserPrompt(items)) : null;
  const chatHeaderTitle =
    workspaceMode === "chat" ? sessionTitleOf(chatTitle ?? openedTitle, "New chat") : null;

  // Keep the native window title aligned with the visible title-bar context.
  useEffect(() => {
    const fallbackTitle = homeShown
      ? "GG Home"
      : workspaceProductName(workspaceMode, Boolean(state?.goal));
    const title =
      chatHeaderTitle !== null && !needsProject && !showPicker
        ? `${chatHeaderTitle} · ${fallbackTitle}`
        : !needsProject && !showPicker && state?.goal
          ? `${state.goal.name} · ${fallbackTitle}`
          : !needsProject && !showPicker
            ? formatWorkspaceTitle(
                state?.ggWorktreeOf ?? state?.cwd,
                state?.gitBranch,
                fallbackTitle,
                state?.gitDirtyFileCount,
                state?.gitHubIssues ?? null,
                state?.gitHubPRs ?? null,
              )
            : fallbackTitle;
    setWindowTitle(title);
  }, [
    chatHeaderTitle,
    homeShown,
    needsProject,
    showPicker,
    state?.cwd,
    state?.ggWorktreeOf,
    state?.gitBranch,
    state?.gitDirtyFileCount,
    state?.gitHubIssues,
    state?.gitHubPRs,
    state?.goal,
    workspaceMode,
  ]);

  // Auto-grow the chat textarea, keeping the transcript's scroll position
  // intact across the measurement (see composer-autosize.ts for why both
  // halves matter).
  const autosizeInput = useCallback(
    (instant = false) => {
      chatLayout.still(() => {
        const full = autosizeComposer(
          inputRef.current,
          scrollRef.current,
          stickToBottomRef.current,
          instant,
        );
        setComposerFull(full);
      });
    },
    [chatLayout, stickToBottomRef],
  );

  // useLayoutEffect (not useEffect) so the height is recomputed BEFORE the
  // browser paints. This matters most when the enhance animation tears down and
  // hands its multi-line text back to the textarea: with a post-paint effect the
  // textarea would flash at its default height for one frame, then resize — a
  // visible layout shift. Sizing pre-paint makes the handoff seamless.
  //
  // enhanceAnim is a dependency because the textarea is position:absolute during
  // the animation (stretched to the overlay's height), so a measurement taken
  // then is wrong; re-running once it clears sizes the now-in-flow textarea.
  useLayoutEffect(() => {
    autosizeInput(!hydrated);
  }, [input, enhanceAnim, hydrated, autosizeInput]);

  // The first paint of a session must reserve the incoming draft's full height.
  useLayoutEffect(() => {
    if (hydrated) return;
    if (syncDockHeight()) maybeScrollToBottom();
  }, [hydrated, input, attachments, syncDockHeight, maybeScrollToBottom]);

  // History anchoring and autosizing have landed. Commit the final scroll
  // position before paint; only the displayed positions move, never scrollTop.
  useLayoutEffect(() => {
    // Nothing to commit while the transcript is hidden behind another view
    // (a goal's Workers): it has no size, so any offset taken now is wrong.
    if (needsProject || (scrollRef.current !== null && isHiddenScroller(scrollRef.current))) {
      chatLayout.cancel();
      return;
    }
    // The dock's new height reaches the transcript here, not a frame later
    // through its observer: the transaction has to measure where rows will
    // really rest, or it finds nothing to move and the observer snaps them.
    if (chatLayout.capturing()) syncDockHeight();
    if (chatLayout.commit(stickToBottomRef.current, scrollToBottom) && scrollRef.current) {
      lastScrollTopRef.current = scrollRef.current.scrollTop;
    }
  });
  useLayoutEffect(() => () => chatLayout.cancel(), [chatLayout, hydrateNonce]);

  // The height is only recomputed when `input` changes, so anything else that
  // re-wraps the draft leaves it stale until the next keystroke — the input
  // sitting at the wrong height and then settling as you type.
  //
  // Width is the recurring one: Cmd +/- zoom, a window resize, a sibling bar
  // appearing. Stale is worse than a jump here — overflow is pinned hidden below
  // the cap, so re-wrapped lines are clipped rather than scrollable.
  // Watch the viewport for the 40vh cap, not the input's own height (a loop).
  // Attached via a callback ref because the composer unmounts whenever a
  // picker/home view takes over the window.
  //
  // The resize runs on the next frame, not inside the callback: autosizing
  // changes this same textarea's height (and width, via is-multiline), and
  // resizing an observed element from its own callback leaves a notification
  // undelivered, which WebKit reports as "ResizeObserver loop completed with
  // undelivered notifications" on every send.
  const inputRoRef = useRef<{ observer: ResizeObserver; cancel: () => void } | null>(null);
  const attachInput = useCallback(
    (el: HTMLTextAreaElement | null) => {
      inputRef.current = el;
      // Turn off macOS inline predictive text in the composer. WebKit lays the
      // grey suggested words out INSIDE the textarea, so a suggestion that runs
      // past the line end adds a wrapped line to scrollHeight; the next
      // keystroke's autosize grows the box to fit it, and the box drops back the
      // moment the suggestion is dismissed. That is the composer "randomly
      // growing a line and going back" while typing. WKWebView shows these by
      // default and the configuration switch is unreliable, so use the HTML
      // attribute (WebKit 18+). Not in React's DOM types, hence setAttribute.
      el?.setAttribute("writingsuggestions", "false");
      // A box mounted around a kept draft (back from Home, a picker or another
      // session) starts one line tall: `input` didn't change, so the effect
      // above won't size it. Size it now, before the dock is measured.
      if (el?.value && el.clientWidth > 0) autosizeInput(true);
      inputRoRef.current?.observer.disconnect();
      inputRoRef.current?.cancel();
      inputRoRef.current = null;
      if (!el || typeof ResizeObserver === "undefined") return;
      let lastWidth = el.clientWidth;
      let lastViewportHeight = window.innerHeight;
      let frame = 0;
      const ro = new ResizeObserver(() => {
        const width = el.clientWidth;
        const viewportHeight = window.innerHeight;
        if (width === lastWidth && viewportHeight === lastViewportHeight) return;
        lastWidth = width;
        lastViewportHeight = viewportHeight;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = 0;
          autosizeInput();
        });
      });
      ro.observe(el);
      ro.observe(document.documentElement);
      inputRoRef.current = { observer: ro, cancel: () => cancelAnimationFrame(frame) };
    },
    [autosizeInput],
  );

  // Re-measure once font metrics are settled: an early draft (a restored one,
  // or fast typing right at launch) can be measured before the final face is
  // resolved, wrapping a line further and leaving the box a line too tall.
  // `ready` specifically: WebKit never dispatches `loadingdone`, so a listener
  // there would be dead code.
  useEffect(() => {
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) autosizeInput();
    });
    return () => {
      cancelled = true;
    };
  }, [autosizeInput]);

  // Keyboard shortcuts for multi-window navigation (Cmd/Ctrl+N, New, is with the rail's props).
  //   Cmd/Ctrl+Shift+N    → new project window
  //   Cmd/Ctrl+`          → cycle forward through windows (reading order)
  //   Cmd/Ctrl+Shift+`    → cycle backward
  //   Cmd/Ctrl+Shift+A    → auto-arrange all windows into a clean grid
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      // New window: Cmd/Ctrl + Shift + N.
      if (e.key.toLowerCase() === "n" && !e.altKey && e.shiftKey) {
        e.preventDefault();
        void newWindow();
        return;
      }
      // Cycle windows: Cmd/Ctrl + Backquote (Shift = backward).
      // Use e.code (physical key) — Shift turns ` into ~, but code stays stable.
      if (e.code === "Backquote" && !e.altKey) {
        e.preventDefault();
        void focusWindowByOffset(e.shiftKey ? -1 : 1);
        return;
      }
      // Auto-arrange all windows: Cmd/Ctrl + Shift + A.
      if (e.shiftKey && (e.key === "a" || e.key === "A") && !e.altKey) {
        e.preventDefault();
        void arrangeAllWindows();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useWindowOrder(inputRef);

  // A goal cut off by a daemon restart (found on reconnect) carries on, or
  // asks its briefing question again. The sidecar ignores it when nothing was
  // cut off or a run is already going.
  const resumeCutOffGoal = useCallback(() => {
    void resumeGoal().catch((e: unknown) =>
      toast(
        `Couldn't pick the goal back up: ${e instanceof Error ? e.message : String(e)}`,
        "error",
      ),
    );
  }, []);

  // Build-session SSE handling + assistant-streaming helpers live in the
  // useAgentEvents hook (mirrors useKenMentor). It owns the event machine's
  // private refs + the streaming helpers; App keeps owning the build-session
  // state (its render + other handlers use it) and passes the setters +
  // cross-cutting refs in. App consumes `handleEvent` (for the SSE subscription)
  // and the two helpers it still calls directly (`pushItem`, `endStreamingText`).
  const focusComposer = useCallback(() => inputRef.current?.focus(), []);
  const shellRuns = useShellRuns({ setItems, nextId, liveText, focusComposer, toast });
  const {
    shellTrusted,
    detachShellRuns,
    adoptShellRuns,
    refreshShellTrust,
    revokeShellTrust,
    submitShell,
    markShellShared,
    handleShellEvent,
  } = shellRuns;
  // Before paint, so a restored command's row never misses an output frame.
  useLayoutEffect(() => adoptShellRuns(items), [items, adoptShellRuns]);
  const shellActions = useMemo(
    () => ({ confirm: shellRuns.confirm, stop: shellRuns.stop }),
    [shellRuns.confirm, shellRuns.stop],
  );
  // Play: open in this window (a channel's captain, or one of its coders).
  const play = usePlayState(playOn || restoreChecked);
  // A page over the main panel: no channels yet, or a channel before its captain starts
  // (no projects, or projects still being read).
  const [playPage, setPlayPage] = useState<
    { kind: "none" } | { kind: "channel"; id: string } | null
  >(null);
  // Leaving Play for another mode: Play stays on screen until that mode's screen
  // lands, and goes in the same update, so its chat never shows without its frame.
  const leavingPlayRef = useRef(false);
  const showScreen = useCallback((update: () => void): void => {
    folderLookup.current++;
    showScreenNow(() => {
      if (leavingPlayRef.current) {
        leavingPlayRef.current = false;
        setPlayOn(false);
        setPlayPage(null);
      }
      setSwitchTo(null);
      update();
    });
  }, []);
  const refreshCommandList = useCallback(() => {
    const generation = hydrateGenerationRef.current;
    void listCommands().then((cmds) => {
      if (hydrateGenerationRef.current === generation && cmds.length > 0) setCommands(cmds);
    });
  }, []);
  const { handleEvent, pushItem, endStreamingText, forgetSession } = useAgentEvents({
    setItems,
    onClearHistory: resetPages,
    nextId,
    handleKenEvent,
    handleAutopilotEvent,
    handleShellEvent,
    handleActivityEvent,
    setState,
    setTasks,
    setProjectTasks,
    setStatus,
    setRunning,
    setLiveToolFeed,
    setTokens,
    setContextTokens,
    setDoneStatus,
    setIsThinking,
    setThinkingStartTs,
    setThinkingAccumMs,
    setPlanTotal,
    setPlanDone,
    setPlanSteps,
    setPlanReview,
    setQueuedCount,
    setQueuedMessages,
    setAttachments: clearAttachments,
    refreshCommandList,
    setModels,
    stateRef,
    planDoneRef,
    planTotalRef,
    planReviewPathRef,
    pendingPlanTotalRef,
    pendingPlanDecisionRef,
    stickToBottomRef,
    liveText,
    onGoalNeedsResume: resumeCutOffGoal,
    onRunEnd,
    onPlayState: play.setState,
  });

  // The latest event handler, for hydrate: depending on it directly would
  // re-run hydrate (and reload the session) every time the handler changes.
  const handleEventRef = useRef(handleEvent);
  useLayoutEffect(() => {
    handleEventRef.current = handleEvent;
  }, [handleEvent]);

  // Calls that ended during each history read under way: that history may still show them going.
  const endedCallsRef = useRef(new Set<Map<string, EndedCall>>());
  const trackEndedCalls = useCallback(() => {
    const ended = new Map<string, EndedCall>();
    endedCallsRef.current.add(ended);
    return ended;
  }, []);

  // Run the connect/ready flow against the current sidecar and hydrate state,
  // models, and commands. Re-invoked after a project switch respawns the
  // sidecar (its port changes, so we re-wait for readiness).
  const hydrate = useCallback(async (): Promise<void> => {
    const liveAfter = lastIssuedId();
    const queueAtStart = queueUpdateRef.current;
    const generation = ++hydrateGenerationRef.current;
    readyRef.current = false;
    setHydrated(false);
    setLiveFromId(Number.POSITIVE_INFINITY);
    setStatus("connecting to agent\u2026");
    setConnectError(null);
    setModelsFailed(false);
    try {
      await waitForReady();
      if (hydrateGenerationRef.current !== generation) return;
      readyRef.current = true;
      // Retries: this is the only unprompted model load, and an empty list
      // disables the picker for the whole session (see loadModelsWithRetry).
      // Deliberately NOT awaited — nothing below needs the list, and blocking on
      // the backoff would hold the transcript behind up to ~4s of retries on
      // exactly the slow-booting machines the retry exists for. The picker
      // fills itself in when an answer arrives, unless this hydrate has since
      // been superseded (project switch) — then the old sidecar's answer is
      // dropped rather than overwriting the new project's picker.
      void loadModelsInto(
        listModels,
        setModels,
        () => hydrateGenerationRef.current !== generation,
      ).then((ok) => {
        if (!ok && hydrateGenerationRef.current === generation) setModelsFailed(true);
      });
      // Update the inert controls as soon as state arrives, even on a long transcript.
      const runAtStart = runBoundaryRef.current;
      const session = getState().catch(() => null);
      void session.then((next) => {
        if (hydrateGenerationRef.current !== generation || !next) return;
        const change = runAtStart !== runBoundaryRef.current ? runBoundaryRef.current : null;
        setOpeningReadout(readoutOf(reconcileRun(next, change)));
        if (next.mode !== "code" || next.play) return;
        if (next.isGitRepo === undefined && !next.gitBranch) return;
        const git = gitHeaderOf(next);
        setOpeningHead((head) => {
          if (head)
            return head.cwd === next.cwd
              ? { ...head, conversationId: next.conversationId ?? head.conversationId, git }
              : head;
          if (next.goal) return null;
          return {
            cwd: next.cwd,
            conversationId: next.conversationId,
            sessionPath: next.sessionPath ?? null,
            title: next.sessionTitle ?? null,
            sessionLabel: next.sessionLabel,
            git,
          };
        });
      });
      // A slow picker must not hold the transcript or controls. A live refresh wins the race.
      function preload<T>(read: () => Promise<T[]>, set: React.Dispatch<SetStateAction<T[]>>) {
        const initial: T[] = [];
        set(initial);
        void read().then((list) => {
          if (hydrateGenerationRef.current !== generation || !list.length) return;
          set((current) => (current === initial ? list : current));
        });
      }
      const ended = trackEndedCalls();
      const transcript = listHistory();
      preload(listCommands, setCommands);
      preload(listTasks, setProjectTasks);
      const [snapshot, latest] = await Promise.all([session, transcript]);
      const place =
        snapshot?.sessionPath &&
        places.get({ path: snapshot.sessionPath, conversationId: snapshot.conversationId });
      const pages =
        place && latest.before && place.before !== undefined && latest.before > place.before
          ? await historyPages()
          : null;
      const { history, before, prefix } =
        pages && place
          ? await pages.restoreBookmark(
              latest,
              place,
              shownItemsRef.current,
              () => hydrateGenerationRef.current === generation,
            )
          : { ...latest, prefix: undefined };
      endedCallsRef.current.delete(ended);
      if (hydrateGenerationRef.current !== generation) return;
      const change = runAtStart !== runBoundaryRef.current ? runBoundaryRef.current : null;
      const st = snapshot && reconcileRun(snapshot, change);
      // Everything the session brought, applied as one transition with the
      // reveal in `finally`: one commit (rows, state and chrome together, so
      // nothing paints half-loaded), its render split across frames.
      const queue = resumedQueue(parseQueued(st?.queued), queueAtStart, queueUpdateRef.current);
      startTransition(() => {
        if (st) {
          setState(st);
          showSessionNotices(st);
          setRunning(st.running);
          setStatus(st.runState === "cancelling" ? "cancelling..." : "ready");
          // The stream's `ready` frame usually lands before a switch clears this
          // window's view, so this answer is applied the same way: run progress,
          // plan steps, plan review, Ken, background processes.
          if (hydrateGenerationRef.current === generation) {
            handleEventRef.current({
              type: "ready",
              data: { ...st, queued: queue, fromState: true },
            });
          }
        } else {
          setConnectError("Couldn't read this session from the agent.");
        }
        void listSkills().then((list) => {
          if (hydrateGenerationRef.current === generation) setSkills(list);
        });
        const pendingShellRuns = Array.isArray(st?.pendingShellRuns) ? st.pendingShellRuns : [];
        void refreshShellTrust();
        resetPages(before, latest.earlierWorkers);
        const shown = shownHistoryRef.current;
        shownHistoryRef.current = null;
        // A preview arriving during this read is history too, not a newly sent prompt.
        const historyThrough = Math.max(liveAfter, shown?.through ?? 0);
        if (history.length > 0) {
          // Seed ↑/↓ recall from the resumed prompts (chronological), so history
          // works after reopening a session — not just within the live one. App-
          // button prompts (shimmer labels) weren't typed by the user, so skip
          // them; everything else the user actually entered is included.
          promptHistoryRef.current = [...(prefix?.prompts ?? []), ...recalledPrompts(history)];
          // Already on screen from its preview, unchanged: keep those rows, so
          // nothing redraws (or moves) as the session finishes opening.
          const runStart = st?.running
            ? (parseRunProgress(st.runProgress)?.startedAt ?? null)
            : null;
          const unchanged =
            shown !== null &&
            !change &&
            shown.runStart === runStart &&
            pendingShellRuns.length === 0 &&
            JSON.stringify(shown.history) === JSON.stringify(history);
          if (!unchanged) {
            preserveReading(
              st?.sessionPath
                ? { path: st.sessionPath, conversationId: st.conversationId }
                : undefined,
            );
            const tail = itemsFromHistory(history, pendingShellRuns, runStart, !!change);
            const loaded = prefix
              ? mergeProofRows(latestPrCards([...prefix.items, ...tail]))
              : tail;
            // A remembered view (another mode's session, say) the load starts the
            // same as keeps its rows mounted, so switching back doesn't redraw it.
            const keepView = cachedViewRef.current;
            const now = shownItemsRef.current;
            const matched = keepView && now.length > 0 ? keepShownRows(loaded, now) : null;
            const reuses = matched && matched[0]?.id === now[0].id;
            // A reloaded transcript gives every worker a new row key; the goal
            // header's tally starts again from it (see tallySource).
            if (!reuses) setTranscriptEpoch((epoch) => epoch + 1);
            setItems((prev) => {
              const next = withCallsEnded(
                withLiveRows(loaded, prev, liveText, historyThrough),
                ended,
              );
              if (matched && next === loaded && prev === now) return matched;
              return keepView ? keepShownRows(next, prev) : next;
            });
          }
        } else if (cachedViewRef.current) {
          setItems((prev) => withLiveRows([], prev, liveText, historyThrough));
        }
        // History rebuilds answered questions; only open ones need the live state.
        const openAsks = parseOpenAskPrompts(st?.openAskPrompts);
        if (openAsks.length > 0 && hydrateGenerationRef.current === generation) {
          setItems((prev) => withOpenAsks(prev, openAsks, (ask) => askItemFor(ask, nextId())));
        }
        // Messages still queued for the agent aren't in history yet: show them
        // as queued bubbles again, as they were before the window switched away.
        if (queue && queue.messages.length > 0 && hydrateGenerationRef.current === generation) {
          setItems((prev) => withQueuedRows(prev, queue.messages, nextId));
        }
        // A goal's coordinator speaks first: the sidecar starts its reply once,
        // the first time the new goal is opened, and streams it like any turn.
        if (st?.goal?.needsKickoff && hydrateGenerationRef.current === generation) {
          void kickoffGoal().catch((e: unknown) =>
            toast(
              `Couldn't start the goal's first reply: ${e instanceof Error ? e.message : String(e)}`,
              "error",
            ),
          );
        }
        // A goal cut off mid-work (the app closed while it worked) carries on
        // by itself when its window opens again.
        if (st?.goal?.needsResume && hydrateGenerationRef.current === generation) {
          void resumeGoal().catch((e: unknown) =>
            toast(
              `Couldn't pick the goal back up: ${e instanceof Error ? e.message : String(e)}`,
              "error",
            ),
          );
        }
      });
    } catch (err) {
      if (hydrateGenerationRef.current !== generation) return;
      const message = err instanceof Error ? err.message : String(err);
      setStatus(`agent failed to start: ${message}`);
      setConnectError(message);
      // A remembered copy would hide the error behind an old transcript.
      if (cachedViewRef.current) setItems([]);
    } finally {
      // Reveal the footer + chrome now that everything we know about the
      // session is in hand — one fade-in, no staggered reflow. A transition:
      // its render (the whole chrome) is split across frames instead of
      // freezing one, so nothing on screen stutters as a session finishes opening.
      if (hydrateGenerationRef.current === generation) {
        // A late preview must not interrupt the pending history commit.
        pendingPreview.current = null;
        startTransition(() => {
          setLiveFromId(lastIssuedId() + 1);
          setOpeningEmpty(false);
          setHydrated(true);
          setPreviewLine(null);
          setOpeningReadout(null);
        });
      }
    }
  }, [
    places,
    resetPages,
    preserveReading,
    refreshShellTrust,
    setItems,
    setRunning,
    liveText,
    trackEndedCalls,
  ]);

  // A switch underway (its id): the view already shows the session being
  // opened, so the old session's last events are not this view's.
  const switchingRef = useRef<number | null>(null);
  const [awaitingPreview, setAwaitingPreview] = useState(false);
  const switchSeqRef = useRef(0);
  const warmIntent = useRef(0);
  useEffect(
    () => () => {
      warmIntent.current++;
    },
    [],
  );
  // The preview history on screen while its session opens, to compare with what loads.
  const shownHistoryRef = useRef<{
    history: readonly HistoryEntry[];
    through: number;
    runStart: number | null;
  } | null>(null);
  function trackPreview(history: HistoryEntry[], line: WorkingLineProps | null): void {
    shownHistoryRef.current = {
      history,
      through: lastIssuedId(),
      runStart: line?.startedAt ?? null,
    };
    setPreviewLine(line);
  }
  function showPendingPreview(read: Promise<HistoryPreview | null>, boot?: RestoreTarget): void {
    pendingPreview.current = read;
    void read.then((preview) => {
      if (pendingPreview.current !== read) return;
      pendingPreview.current = null;
      if (!preview) return;
      const { readout, sessionLabel } = preview;
      // A restored window has no clicked row to supply the name before /state arrives.
      if (sessionLabel) {
        setOpeningHead((head) => {
          if (head) return head.sessionLabel ? head : { ...head, sessionLabel };
          return boot ? { ...boot, sessionLabel, title: sessionLabel } : null;
        });
      }
      // A late transcript preview must never replace a newer /state readout.
      if (readout)
        setOpeningReadout((current) =>
          current?.running !== undefined ? current : { ...readout, taskCount: current?.taskCount },
        );
      if (!preview.history.length) {
        if (!boot) setOpeningEmpty(true);
        return;
      }
      const line = previewWorkingLine(preview.progress);
      const rows = itemsFromHistory(preview.history, [], line?.startedAt ?? null);
      cachedViewRef.current = true;
      trackPreview(preview.history, line);
      setTranscriptEpoch((epoch) => epoch + 1);
      setItems((prev) => (prev.length === 0 ? rows : prev));
      if (boot) setBootShown(true);
    });
  }

  // The event stream dropped and came back: what happened meanwhile (tool rows,
  // finished tools, text) never arrived, so the transcript is read again, keeping
  // what is still streaming.
  const streamLostRef = useRef<number | null>(null);
  const resyncSeq = useRef(0);
  const resyncTranscript = useCallback(
    async (liveAfter: number): Promise<void> => {
      const generation = hydrateGenerationRef.current;
      const seq = ++resyncSeq.current;
      const sent: string[] = [];
      resyncPrompts.current = sent;
      const queueAtStart = queueUpdateRef.current;
      // A queued row can be promoted while the read is pending, before history includes it.
      const queuedIds = new Set(
        shownItemsRef.current
          .filter((item) => item.kind === "user" && item.queued)
          .map((item) => item.id),
      );
      const runAtStart = runBoundaryRef.current;
      const ended = trackEndedCalls();
      const [snapshot, latest] = await Promise.all([getState().catch(() => null), listHistory()]);
      const pages = latest.before && !stickToBottomRef.current ? await historyPages() : null;
      const { history, before } = pages
        ? await pages.historyToBookmark(
            latest,
            historyBefore ?? 0,
            () => seq === resyncSeq.current && hydrateGenerationRef.current === generation,
          )
        : latest;
      endedCallsRef.current.delete(ended);
      if (seq !== resyncSeq.current || hydrateGenerationRef.current !== generation) return;
      streamLostRef.current = null;
      resyncPrompts.current = null;
      if (!snapshot) return;
      const change = runAtStart !== runBoundaryRef.current ? runBoundaryRef.current : null;
      const st = reconcileRun(snapshot, change);
      const pendingShellRuns = Array.isArray(st.pendingShellRuns) ? st.pendingShellRuns : [];
      const openAsks = parseOpenAskPrompts(st.openAskPrompts);
      // A queue update (including Stop or cancellation) supersedes the state read.
      const queue = resumedQueue(parseQueued(st.queued), queueAtStart, queueUpdateRef.current);
      if (queue && queueAtStart === queueUpdateRef.current) {
        queueUpdateRef.current = queue;
        handleEventRef.current({ type: "queued", data: queue });
      }
      const runStart = st.running ? (parseRunProgress(st.runProgress)?.startedAt ?? null) : null;
      const restored =
        history.length > 0 ? itemsFromHistory(history, pendingShellRuns, runStart, !!change) : null;
      if (restored) {
        resetPages(before, latest.earlierWorkers);
        if (before !== undefined || historyBefore !== undefined) {
          const prompts = recalledPrompts(history);
          for (const text of sent) if (prompts[prompts.length - 1] !== text) prompts.push(text);
          promptHistoryRef.current = prompts;
          setHistoryIndex(null);
        }
        preserveReading();
        setTranscriptEpoch((epoch) => epoch + 1);
      }
      setItems((prev) => {
        const loaded = restored
          ? withCallsEnded(withLiveRows(restored, prev, liveText, liveAfter, queuedIds), ended)
          : prev;
        const rows = queue ? withQueuedRows(loaded, queue.messages, nextId) : loaded;
        return withOpenAsks(rows, openAsks, (ask) => askItemFor(ask, nextId()));
      });
    },
    [
      liveText,
      setItems,
      trackEndedCalls,
      preserveReading,
      resetPages,
      historyBefore,
      stickToBottomRef,
    ],
  );
  useEffect(() => {
    const unsub = subscribe((event) => {
      if (switchingRef.current !== null) return;
      if (event.type === "queued") queueUpdateRef.current = parseQueued(event.data);
      // A standalone mentor turn supersedes the old result, never a concurrent build.
      if (event.type === "ken_run_start" && !runningRef.current) {
        standaloneKen.current = lastIssuedId();
        setLastRun(null);
      }
      if (event.type === "ken_run_end" && standaloneKen.current !== null) {
        setLastRun({
          outcome: (event.data as { cancelled?: boolean })?.cancelled ? "cancelled" : "done",
          ignoreErrorsThrough: standaloneKen.current,
        });
        standaloneKen.current = null;
      }
      if (event.type === "session_reset") resyncSeq.current++;
      if (event.type === "session_reset" || event.type === "run_start") {
        standaloneKen.current = null;
        setLastRun(null);
      }
      if (event.type === "run_start" || event.type === "run_end") {
        const startedAt =
          event.type === "run_start"
            ? (parseRunProgress(event.data)?.startedAt ?? Date.now())
            : null;
        runBoundaryRef.current = { startedAt };
        setOpeningReadout((current) => current && { ...current, running: startedAt !== null });
      }
      if (event.type === "tool_call_end") {
        const { toolCallId, isError, result } = event.data as Record<string, unknown>;
        for (const ended of endedCallsRef.current)
          ended.set(String(toolCallId ?? ""), {
            isError: Boolean(isError),
            ...(typeof result === "string" ? { result } : {}),
          });
      }
      if (event.type === "connection_lost") {
        resyncSeq.current++;
        streamLostRef.current ??= lastIssuedId();
      }
      handleEvent(event);
      if (event.type === "ready" && streamLostRef.current !== null) {
        void resyncTranscript(streamLostRef.current);
      }
    });
    return () => unsub();
  }, [handleEvent, resyncTranscript]);

  // Re-read the slash commands: each workspace root brings its own
  // `.gg/commands` (a goal's attached repos, `/add-dir`). An answer from a
  // superseded hydrate (project switch) is dropped.
  const refreshCommands = useCallback((): void => {
    const generation = hydrateGenerationRef.current;
    refreshCommandList();
    void listSkills().then((list) => {
      if (hydrateGenerationRef.current === generation) setSkills(list);
    });
  }, [refreshCommandList]);
  // Roots added or removed mid-session (they arrive with the footer extras).
  const rootsKey = (state?.additionalRoots ?? []).join("\n");
  const rootsSeenRef = useRef(rootsKey);
  useEffect(() => {
    if (!hydrated || rootsSeenRef.current === rootsKey) return;
    rootsSeenRef.current = rootsKey;
    refreshCommands();
  }, [hydrated, rootsKey, refreshCommands]);

  // Boot-time/reload workspace recovery: Rust keeps THIS window's active target
  // for its lifetime. A restored app launch and a WebKit content-process reload
  // therefore both hydrate straight back into the existing daemon session.
  useEffect(() => {
    if (afterSetup) return;
    void restoreTarget()
      .then((target) => {
        if (target) {
          setWorkspaceMode(target.mode);
          // No crossfade on boot: there's no previous screen to fade from.
          resetForChosenProject(target.sessionPath ?? undefined, { restoring: true });
          // Its chat shows as soon as the daemon can read it, before the
          // window's own session has started.
          const restored = target.sessionPath;
          if (restored) showPendingPreview(prefetchPreview(restored, target.cwd, false), target);
        }
      })
      .finally(() => setRestoreChecked(true));
    // Mount-only: the native target remains stable for this window's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A session on screen from its preview while the switch to it is under way: its
  // load waits for that. `home`: opened from a start screen, so a failed switch goes back there.
  const deferredLoadRef = useRef<{ home: boolean } | null>(null);
  useEffect(() => {
    // Only the main window auto-connects to its default project. Secondary
    // (project-*) windows show the picker first and connect on selection.
    // hydrateNonce forces a re-run when re-selecting a session in an already-
    // connected window (needsProject stays false there).
    if (!needsProject && deferredLoadRef.current === null) void hydrate();
  }, [needsProject, hydrate, hydrateNonce]);

  const refreshProjectTasks = useCallback((read: Promise<ProjectTask[]>) => {
    const generation = hydrateGenerationRef.current;
    void read.then((list) => {
      if (hydrateGenerationRef.current === generation) setProjectTasks(list);
    });
  }, []);
  // Open Tasks in the deck, refreshing the list from the sidecar first so it
  // reflects any tasks the agent just added.
  const openTasks = useCallback(() => {
    setDeckPanel("todo");
    refreshProjectTasks(listTasks());
  }, [refreshProjectTasks]);
  const closeDeckPanel = useCallback(
    (id: DeckPanelId) => setDeckPanel((open) => (open === id ? null : open)),
    [],
  );

  const {
    checklistLoad,
    setChecklistLoad,
    checklistRunId,
    setChecklistRunId,
    checklistNotice,
    setChecklistNotice,
    checklistRunRef,
    checklistFetchRef,
    openChecklist,
    refreshChecklist,
  } = useChecklist({ showChecklist, setShowChecklist, inputRef });

  // Run a single task: the sidecar opens a fresh session and streams progress
  // back (session_reset → task_start → run_start/…/run_end). Close the list so
  // the transcript is visible while it runs.
  const handleRunTask = useCallback(
    (id: string) => {
      closeDeckPanel("todo");
      void runTask(id);
    },
    [closeDeckPanel],
  );

  // Run every pending task sequentially (a fresh session each), in order.
  const handleRunAllTasks = useCallback(() => {
    closeDeckPanel("todo");
    void runAllTasks();
  }, [closeDeckPanel]);

  const handleDeleteTask = useCallback(
    (id: string) => refreshProjectTasks(deleteTask(id)),
    [refreshProjectTasks],
  );

  const { notes, handleNotesChange } = useProjectNotes(state?.cwd);

  // Pin Ken to a model (or null → clear the pin, follow GG Coder). The
  // sidecar's ken_model_change broadcast updates state; the .then is just a
  // faster local echo of the same payload.
  function onSelectKenModel(modelId: string | null): void {
    if (state && modelId !== null && state.kenModelOverride && modelId === state.kenModel) return;
    if (state && modelId === null && !state.kenModelOverride) return;
    const generation = hydrateGenerationRef.current;
    void switchKenModel(modelId).then((res) => {
      if (hydrateGenerationRef.current !== generation) return;
      if (!res) {
        // Without this the picker just snaps back and the click looks ignored.
        toast("Couldn't switch Ken's model.", "error");
        return;
      }
      setState((s) =>
        s
          ? {
              ...s,
              kenProvider: res.kenProvider,
              kenModel: res.kenModel,
              kenModelOverride: res.kenModelOverride,
            }
          : s,
      );
    });
  }

  // A Goal window's footer: the model GG Goals' workers ("critters") run on.
  function onSelectCritterModel(modelId: string | null): void {
    const current = state?.goal?.critterModel ?? null;
    if (modelId === current) return;
    const generation = hydrateGenerationRef.current;
    void setCritterModel(modelId)
      .then((res) => {
        if (hydrateGenerationRef.current !== generation) return;
        setState((s) =>
          s?.goal ? { ...s, goal: { ...s.goal, critterModel: res.critterModel } } : s,
        );
      })
      .catch((e: unknown) =>
        // Otherwise the picker just snaps back and the click looks ignored.
        toast(e instanceof Error ? e.message : String(e), "error"),
      );
  }

  function onSelectModel(modelId: string, options?: { confirmPaid?: boolean }): void {
    if (state && modelId === state.model) return;
    const generation = hydrateGenerationRef.current;
    void switchModel(modelId, options).then((res) => {
      if (hydrateGenerationRef.current !== generation) return;
      if (isSwitchModelError(res)) {
        // The sidecar refuses with a reason worth reading ("Ollama isn't
        // running at …", "has no tool calling"). Show it — otherwise the
        // picker just snaps back with no explanation.
        toast(res.error, "error");
        return;
      }
      // Sakana Fugu easter egg: blow the fugu horn when a Fugu model is picked.
      if (res.model.startsWith("fugu")) playSound("fugu");
      setState((s) =>
        s
          ? {
              ...s,
              provider: res.provider,
              model: res.model,
              thinkingLevel: res.thinkingLevel,
              supportedThinkingLevels: res.supportedThinkingLevels,
            }
          : s,
      );
    });
  }

  const contextWindow = state?.contextWindow ?? previewReadout?.contextWindow ?? 0;
  const shownTokens = previewReadout?.contextTokens ?? contextTokens;
  const context = useMemo(
    () => (contextWindow > 0 ? { tokens: shownTokens, window: contextWindow } : null),
    [shownTokens, contextWindow],
  );

  // `/schedule ` (past the command token) swaps the palette for the argument
  // hint. An invalid draft is blocked from being sent to the agent.
  const scheduleDraft = isScheduleDraft(input);
  const scheduleParse = scheduleDraft ? parseScheduleCommand(input) : null;
  // Drives the composer's invalid affordance; submit() enforces the block.
  const scheduleInvalid = scheduleParse !== null && !scheduleParse.ok;
  // Commit lives in the top-right button, not the slash menu.
  const COMMIT_NAMES = ["commit", "setup-commit"];
  // `/schedule` is handled entirely in the webview (it registers a timer rather
  // than prompting the agent), so the sidecar's registry never lists it. Inject
  // it here or it would be undiscoverable — typing `/sch` would show nothing.
  const menuCommands = [SCHEDULE_COMMAND, ...commands].filter(
    (c) => !COMMIT_NAMES.includes(c.name),
  );

  // `@Ken` is the mentor-agent address, not a file mention. When the input leads
  // with it (case-insensitive, word-boundary so `@kennedy.ts` still picks files),
  // Ken is "active": the file picker is suppressed and the input is tinted in
  // Ken's color with a shimmering marker, so it's obvious the message goes to Ken.
  const kenActive = workspaceMode === "code" && /^@ken\b/i.test(input.trimStart());
  const kenSource =
    kenActive && draftSource?.conversationId === state?.conversationId ? draftSource : undefined;
  // Split the input for the `@Ken` highlight overlay: any leading whitespace,
  // the literal `@Ken` token (preserving the user's casing), then the rest. Only
  // the token shimmers; lead+rest render in the normal input color.
  const kenInputParts = (() => {
    const m = /^(\s*)(@ken)/i.exec(input);
    if (!m) return null;
    return { lead: m[1], token: m[2], rest: input.slice(m[1].length + m[2].length) };
  })();
  // `@`-mention picker: open whenever a mention token is active and the search
  // returned at least one file. Clamp the highlighted row to the result count.
  // Never open while `@Ken` is active — that token addresses Ken, not a file.
  // `!cmd`: the input runs a command instead of messaging the agent.
  const shellMode = workspaceMode === "code" && shellCommandFromInput(input) !== null;
  // Entering `!` loads the picker's commands (history counts change per run).
  useEffect(() => {
    if (!shellMode) return;
    let live = true;
    void listShellSuggestions().then((list) => {
      if (live) setShellSuggestions(list);
    });
    return () => {
      live = false;
    };
  }, [shellMode]);
  const shellMatches = useMemo(
    () => (shellMode ? filterShellSuggestions(shellSuggestions, input.slice(1)) : []),
    [shellMode, shellSuggestions, input],
  );
  const shellMenu: ShellMenu | null =
    shellMatches.length > 0 && shellMenuDismissedFor !== input
      ? {
          matches: shellMatches,
          activeIndex: shellIndex % shellMatches.length,
          setActiveIndex: setShellIndex,
          navigate: (delta) => {
            const n = shellMatches.length;
            setShellIndex((i) => (((i + delta) % n) + n) % n);
            setShellNavigatedFor(input);
          },
          enterPicks: shellEnterPicks(input, shellNavigatedFor),
          pick: (s) => {
            const next = `!${s.command}`;
            setInput(next);
            setShellIndex(0);
            // A picked command is complete: close the picker until the user edits it.
            setShellMenuDismissedFor(next);
            requestAnimationFrame(() => {
              const el = inputRef.current;
              if (!el) return;
              el.focus();
              el.setSelectionRange(next.length, next.length);
            });
          },
          dismiss: () => setShellMenuDismissedFor(input),
          trusted: shellTrusted,
          revokeTrust: () => void revokeShellTrust(),
        }
      : null;
  // The word at the caret opens its menu, which stays open (empty or loading)
  // while the word is there. `@Ken` and `!cmd` drafts get none of them.
  const menuTokenShown = mention !== null && !kenActive && !shellMode ? mention : null;
  // Command names the agent runs, for moving a mid-sentence one to the front.
  const commandNames = useMemo(
    () => new Set(commands.flatMap((c) => [c.name, ...c.aliases].map((n) => n.toLowerCase()))),
    [commands],
  );
  // Every `/command` the menu offers, coloured where it's typed.
  const menuCommandNames = new Set(
    menuCommands.flatMap((c) => [c.name, ...c.aliases].map((n) => n.toLowerCase())),
  );
  // A saved session can be renamed from the `/` menu.
  const canRename = Boolean(state?.sessionPath) && !state?.goal && items.length > 0;
  const renameCommand: MenuCommand = commandNames.has("rename")
    ? { ...RENAME_COMMAND, name: "gg:rename" }
    : RENAME_COMMAND;
  const slashQuery = menuTokenShown?.trigger === "/" ? menuTokenShown.query : null;
  const slashMatches: MenuCommand[] =
    slashQuery !== null
      ? filterByName(canRename ? [renameCommand, ...menuCommands] : menuCommands, slashQuery)
      : [];
  const slashOpen = slashQuery !== null;
  // Clamp so a shrinking match list never points past the end.
  const clampedSlashIndex = slashMatches.length > 0 ? slashIndex % slashMatches.length : 0;
  const fileQuery = menuTokenShown?.trigger === "@" ? menuTokenShown.query : null;
  const mentionOpen = fileQuery !== null;
  const offerConversation =
    fileQuery === "" && previewNow && hydrated && !state?.play && !scheduleDraft;
  const fileCount = fileMatches.length + (offerConversation ? 1 : 0);
  const clampedFileIndex = fileCount > 0 ? fileIndex % fileCount : 0;
  const skillQuery = menuTokenShown?.trigger === "$" ? menuTokenShown.query : null;
  const skillOpen = skillQuery !== null;
  const skillMatches = useMemo(
    () =>
      skillQuery !== null
        ? filterByName(
            skills.filter((sk) => !pickedSkills.includes(sk.name)),
            skillQuery,
          )
        : [],
    [skills, skillQuery, pickedSkills],
  );
  const clampedSkillIndex = skillMatches.length > 0 ? skillIndex % skillMatches.length : 0;
  // Opening the `$` menu rereads the skills, so ones added since show up.
  useEffect(() => {
    if (!skillOpen) return;
    let live = true;
    void listSkills().then((list) => {
      if (live && list.length > 0) setSkills(list);
    });
    return () => {
      live = false;
    };
  }, [skillOpen]);
  // Footer background-tasks indicator only shows while something is actually
  // running (exited tasks shouldn't keep the bar item around).

  // True when `text` is a known workflow command invocation (first token).
  function isWorkflowCommand(text: string): boolean {
    if (!text.startsWith("/")) return false;
    const name = text.slice(1).split(" ")[0]?.toLowerCase() ?? "";
    return commands.some(
      (c) => c.name.toLowerCase() === name || c.aliases.some((a) => a.toLowerCase() === name),
    );
  }

  // Until the project is a git repo, setting up commits is pointless — offer
  // "Initialize Git" first (modal collects visibility + repo name, then drives
  // the agent). isGitRepo can be undefined on older sidecars / before hydrate;
  // only treat an explicit `false` as "not a repo".
  const gitState = state ?? (opening ? (openingHead?.git ?? null) : null);
  const needsGitInit = gitState?.isGitRepo === false;
  // Default repo name = the project folder name.
  const defaultRepoName = (state?.cwd ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

  /** Put text in the composer with the caret at the end, ready to finish and send. */
  function fillComposer(text: string): void {
    setInput(text);
    setCaret(text.length);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(text.length, text.length);
    });
  }

  const { askKen } = useStableProps({
    askKen(source: NextStepsSource) {
      setDeckPanel(null);
      setMention(null);
      setConversationToken(null);
      setKenSource(source);
      const draft = kenActive ? input : `@Ken ${input}`;
      fillComposer(/^@ken:?$/i.test(draft.trimStart()) ? `${draft} ` : draft);
    },
  });

  /**
   * Fill the interval slot from a preset chip. Replaces an existing interval
   * rather than appending, so clicking `1h` after `15m` swaps it instead of
   * producing a second bar. Keeps focus in the composer so typing continues.
   */
  function fillScheduleInterval(preset: string): void {
    const { text, caret: caretAt } = withInterval(input, preset);
    setInput(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caretAt, caretAt);
      setCaret(caretAt);
    });
  }

  /** Drop the typed menu word from the draft; returns the text and where the caret goes. */
  function withoutToken(token: { from: number; to: number }): { text: string; at: number } {
    const head = input.slice(0, token.from);
    let tail = input.slice(token.to);
    // Don't leave two spaces where the word was.
    if ((head === "" || /\s$/.test(head)) && tail.startsWith(" ")) tail = tail.slice(1);
    return { text: head + tail, at: head.length };
  }

  /** Put the caret at `at` once the new draft has rendered. */
  function placeCaret(at: number): void {
    setCaret(at);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(at, at);
    });
  }

  function pickSlashCommand(cmd: MenuCommand): void {
    const token = mention?.trigger === "/" ? mention : { from: 0, to: input.length };
    setSlashIndex(0);
    setMention(null);
    if (cmd === renameCommand) {
      // Run here, not by the agent: the word goes and the rename box opens.
      const { text, at } = withoutToken(token);
      setInput(text);
      setEnhancement((current) => followDraftEdit(current, input, text));
      placeCaret(at);
      if (state?.sessionPath)
        setSessionDialog({ kind: "rename", path: state.sessionPath, title: reportTitle });
      return;
    }
    // Swap just the typed word for the command; the rest of the draft stays.
    const head = input.slice(0, token.from);
    const tail = input.slice(token.to);
    const word = `/${cmd.name}`;
    const next = head + word + (tail.startsWith(" ") ? "" : " ") + tail;
    setInput(next);
    setEnhancement((current) => followDraftEdit(current, input, next));
    // Keep the caret state in sync with the filled text, so an argument hint
    // (e.g. `/schedule`) highlights the right slot instead of a stale offset.
    placeCaret(head.length + word.length + 1);
  }

  /** "Remove folder": drop one of the folders added with "Add folder". */
  async function removeFolder(root: string): Promise<void> {
    setRemovingFolder(root);
    try {
      const { additionalRoots } = await removeWorkspaceFolder(root);
      const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
      toast(`Removed ${name}. GG no longer works in it.`, "success");
      if (additionalRoots.length === 0) closeDeckPanel("folders");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setRemovingFolder(null);
    }
  }

  /** "Add folder" in the More panel: one more folder GG can work in. */
  async function addFolder(): Promise<void> {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Add a folder GG can work in",
    });
    if (typeof selected !== "string") return;
    try {
      const { root } = await addWorkspaceFolder(selected);
      const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
      toast(`Added ${name}. GG can work in it now.`, "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  }

  // Sync the `/`, `@` and `$` menus to the word at the caret on every change.
  function updateMention(text: string, caret: number): void {
    const token = menuToken(text, caret);
    setMention((prev) =>
      prev &&
      token &&
      prev.trigger === token.trigger &&
      prev.query === token.query &&
      prev.from === token.from &&
      prev.to === token.to
        ? prev
        : token,
    );
  }

  // Debounced file search whenever the `@` query changes. `@Ken` never gets
  // here (no menu token while it's active), so it spawns no file lookup.
  useEffect(() => {
    if (fileQuery === null) {
      setFileMatches([]);
      setFileSearching(false);
      return;
    }
    let cancelled = false;
    setFileSearching(true);
    const t = setTimeout(() => {
      void searchFiles(fileQuery).then((files) => {
        if (!cancelled) {
          setFileMatches(files);
          setFileIndex(0);
          setFileSearching(false);
        }
      });
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [fileQuery]);

  // Pick a file: drop the typed `@query` from the input, add the file as a chip
  // (deduped), and restore the caret where the token was. The path lives in chip
  // state, never in the textarea text.
  function pickMentionFile(file: FileHit): void {
    if (mention === null) return;
    const { text: next, at } = withoutToken(mention);
    setInput(next);
    setEnhancement((current) => followDraftEdit(current, input, next));
    setMentionedPaths((prev) => (prev.includes(file.path) ? prev : [...prev, file.path]));
    setMention(null);
    setFileMatches([]);
    placeCaret(at);
  }

  // Pick a skill: like a file, the typed `$word` goes and the skill becomes a chip.
  function pickSkill(skill: SkillInfo): void {
    if (mention === null) return;
    const { text: next, at } = withoutToken(mention);
    setInput(next);
    setEnhancement((current) => followDraftEdit(current, input, next));
    setPickedSkills((prev) => (prev.includes(skill.name) ? prev : [...prev, skill.name]));
    setMention(null);
    setSkillIndex(0);
    placeCaret(at);
  }

  function removeSkillChip(name: string): void {
    setPickedSkills((prev) => prev.filter((x) => x !== name));
  }

  // Drop a referenced-file chip.
  function removeMentionChip(p: string): void {
    setMentionedPaths((prev) => prev.filter((x) => x !== p));
  }

  // Submit arbitrary text as if typed + entered. Shared by the input, the
  // top-right commit button, and the workspace directory picker. `label` shows
  // a friendly shimmer phrase in the transcript while the full `text` is still
  // sent to the agent.
  //
  // `keepInput` is for sends the user did not initiate right now — a scheduled
  // prompt firing on its interval. Those must NOT clear the composer, or a
  // schedule that comes due mid-sentence deletes what the user was typing.
  function submitText(...args: Parameters<typeof startText>): boolean {
    return startText(...args) !== null;
  }

  function startText(
    text: string,
    label?: string,
    opts?: {
      keepInput?: boolean;
      scheduled?: boolean;
      prAnswer?: PrAnswer;
      onError?: (error: unknown) => void;
    },
  ) {
    const trimmed = text.trim();
    // Mid-run this QUEUES as steering, exactly like a typed message (see
    // submit()): the sidecar injects it into the running loop. Dropping it
    // instead would be silent — the folder picker especially, which gives no
    // hint that the directory you just chose went nowhere.
    const disposition = submitDisposition(trimmed, readyRef.current, running);
    if (disposition === "ignore") return null;
    chatLayout.capture();
    markShellShared();
    // A send that supersedes an open question is consumed the moment it lands
    // (the sidecar releases the parked call), so it must not wear the queued
    // look for the one frame before that — see showsQueuedBubble.
    const supersedesQuestion = hasOpenAsk();
    const queued = showsQueuedBubble(disposition, supersedesQuestion);
    dismissOpenAsks();
    // A user send always re-pins to the bottom — they want to see their message.
    stickToBottomRef.current = true;
    const id = nextId();
    pushItem({
      kind: "user",
      id,
      text: trimmed,
      at: Date.now(),
      command: label !== undefined || isWorkflowCommand(trimmed),
      ...(label !== undefined ? { label } : {}),
      ...(queued ? { queued: true } : {}),
      ...(opts?.prAnswer ? { prAnswer: opts.prAnswer } : {}),
    });
    if (!opts?.keepInput) {
      setInput("");
      setSlashIndex(0);
    }
    if (disposition !== "queue") endStreamingText();
    // `scheduled` tells the sidecar nobody is watching this run, so an
    // ask_user in it gets the short (autopilot) deadline.
    const sent = sendPrompt(
      trimmed,
      [],
      opts?.scheduled || opts?.prAnswer
        ? {
            ...(opts.scheduled ? { scheduled: true } : {}),
            ...(opts.prAnswer ? { prAnswer: opts.prAnswer } : {}),
          }
        : undefined,
    );
    if (opts?.prAnswer?.answer === "ship") {
      const epoch = switchEpochRef.current;
      void sent.catch(() => {
        if (epoch === switchEpochRef.current) setItems((prev) => prev.filter((it) => it.id !== id));
        toast("Couldn't send the merge request. Check GitHub before retrying.", "error");
      });
    } else if (opts?.onError) void sent.catch(opts.onError);
    return { sent, id };
  }

  async function sendReviewNotes(prompt: string, label: string): Promise<boolean> {
    const post = startText(prompt, label, { keepInput: true });
    if (!post) return false;
    const epoch = switchEpochRef.current;
    updatePanel({ expanded: false });
    setDeckPanel(null);
    try {
      await post.sent;
      return true;
    } catch {
      if (epoch === switchEpochRef.current)
        setItems((prev) => prev.filter((it) => it.id !== post.id));
      toast("Couldn't send your review notes. Try again when GG is ready.", "error");
      return false;
    }
  }

  // Scheduled prompts fire from a ticker that is set up once, so it can't close
  // over this render's `submitText`. The ref keeps the ticker pointed at the
  // current one without re-creating the interval on every render.
  const submitTextRef = useRef(submitText);
  submitTextRef.current = submitText;

  // Return to chat without consuming the draft. Setup items run their command
  // (/init, /knowledge); audits require a recorded result, never an inferred pass.
  function handleRunChecklistItem(item: ChecklistEntry): void {
    const setupCommand = checklistSetupRun(item.id)?.command ?? null;
    const setup = setupCommand !== null;
    const prompt = setupCommand ?? item.runPrompt;
    if (prompt === null || running || checklistRunRef.current || !readyRef.current) return;
    const run = { id: item.id, checkedAt: item.checkedAt, expectsRecord: !setup };
    checklistRunRef.current = run;
    setChecklistRunId(item.id);
    setChecklistNotice(null);
    const failed = (): void => {
      if (checklistRunRef.current !== run) return;
      checklistRunRef.current = null;
      setChecklistRunId(null);
      setChecklistNotice({
        id: item.id,
        checkedAt: item.checkedAt,
        message: setupCommand
          ? `Couldn't start ${setupCommand}. Try again.`
          : "Couldn't start this check. Try again.",
      });
    };
    if (
      submitText(prompt, setupCommand ?? `Checking ${item.title}`, {
        keepInput: true,
        onError: failed,
      })
    ) {
      setShowChecklist(false);
    } else {
      failed();
    }
  }

  // Saved per user in ~/.gg; the next turn of any session here hears the change.
  const [knowledgeSwitching, setKnowledgeSwitching] = useState(false);
  async function handleSetKnowledgeOff(item: ChecklistEntry, off: boolean): Promise<void> {
    if (knowledgeSwitching) return;
    setKnowledgeSwitching(true);
    setChecklistNotice(null);
    try {
      await setKnowledgeOff(off);
      await refreshChecklist();
    } catch {
      setChecklistNotice({
        id: item.id,
        checkedAt: item.checkedAt,
        message: `Couldn't turn project knowledge ${off ? "off" : "on"}. Try again.`,
      });
    } finally {
      setKnowledgeSwitching(false);
    }
  }

  // Git actions go to the agent without changing the draft.
  function askAgentFromGit(prompt: string, label: string): boolean {
    if (!submitText(prompt, label, { keepInput: true })) return false;
    updatePanel({ expanded: false });
    setDeckPanel(null);
    return true;
  }

  // /commit is built in, even while the project's slash menu is still loading.
  function reviewAndCommit(): boolean {
    return !running && !sending && askAgentFromGit("/commit", "Committing…");
  }

  // Is a question still waiting on the user? Checked at send time only — the
  // transcript can run to thousands of rows, so this must not scan on every
  // keystroke-driven render.
  function hasOpenAsk(): boolean {
    return items.some((it) => it.kind === "ask" && it.sent !== true && it.cancelled !== true);
  }

  // A prompt sent while a question band is open supersedes it: the user chose
  // to say something else entirely. The sidecar releases the parked tool call
  // when that prompt lands, so the band can never be answered again — drop it
  // instead of leaving dead buttons in the transcript.
  const dismissOpenAsks = useCallback(() => {
    setItems(dropSupersededAsks);
  }, [setItems]);

  // Stable, so passing it doesn't defeat the transcript rows' memo. Queue events
  // own the outcome: a confirmed cancel removes the bubble (useAgentEvents).
  const queueActions = useMemo<QueueActions>(
    () => ({
      chooseModel: (id) => {
        setNextTarget(id);
        setDeckPanel("sendNext");
      },
      update: async (id, edit) => {
        try {
          if (await updateQueuedNext(id, edit)) return true;
          toast("This message could not be changed. Check the queue and try again.", "warning");
        } catch (error) {
          toast(
            error instanceof Error ? error.message : "Couldn't update the queued message.",
            "error",
          );
        }
        return false;
      },
      cancel: (id) =>
        void cancelQueued(id).then((result) => {
          if (result === null) toast("Couldn't cancel the queued message.", "error");
        }),
      setMode: (id, mode) => void setQueuedMode(id, mode),
      sendNow: (id) => void sendQueuedNow(id),
      // Only a confirmed cancel hands the text back, so it is never sent twice.
      edit: (id, text) =>
        void cancelQueued(id).then((cancelled) => {
          if (cancelled) appendToDraft(text, "\n\n");
        }),
    }),
    [appendToDraft],
  );
  // Sub-agent groups for the critter floor. Recomputed with `items`, but the
  // floor compares group identities and ignores token-only re-renders.
  const critterGroups = useMemo(
    () =>
      items.filter(
        (item): item is Extract<Item, { kind: "subagent_group" }> & CritterGroup =>
          item.kind === "subagent_group",
      ),
    [items],
  );

  // Click handler for the "Send to GG Coder" button on Ken's recommended prompts.
  // Pushes a shimmering "Sent to GG Coder" user bubble (the full prompt body went
  // to GG Coder, but the transcript shows the short Ken-colored label, like a
  // slash command shows `/name`), then sends the prompt to the build session.
  // A failed send drops the bubble and says so; resolving false lets the
  // prompt block re-enable its button.
  const sendKenRecommendedPrompt = useCallback(
    async (text: string): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed || !readyRef.current) return false;
      stickToBottomRef.current = true;
      dismissOpenAsks();
      const bubbleId = nextId();
      pushItem({ kind: "user", id: bubbleId, text: trimmed, at: Date.now(), kenSent: true });
      endStreamingText();
      try {
        await sendPrompt(trimmed, [], { kenSent: true });
        return true;
      } catch (error) {
        setItems((prev) => prev.filter((it) => it.id !== bubbleId));
        pushItem({
          kind: "error",
          id: nextId(),
          ...readChatError(
            {
              headline: "Ken's prompt wasn't sent",
              message: error instanceof Error ? error.message : String(error),
              guidance: "Click Send to GG Coder again when the agent is ready.",
              reason: "network",
            },
            "error",
          ),
        });
        return false;
      }
    },
    [pushItem, endStreamingText, dismissOpenAsks, stickToBottomRef, setItems, sendPrompt],
  );

  // Record answers for an `ask_user` band, and settle the parked tool call once
  // every question in it has one — the band carries no send button, so the last
  // answer IS the send. App owns the merge because an answer can also arrive
  // from the composer, outside the band.
  //
  // The POST is optimistic: a failed one means the question already timed out or
  // the run was cancelled, and re-opening the band would hand the user a button
  // that can no longer reach anyone.
  //
  // The finished answer moves to the end of the conversation (see
  // answerAskItem): it reads as sent the way a typed prompt does, and the chat
  // follows it down even when the question was far up in the scrollback.
  const answerAsk = useCallback(
    (itemId: number, promptId: string, delta: Record<string, string | string[]>) => {
      const result = answerAskItem(
        windowRef.current.items,
        itemId,
        delta,
        (it) => (it.kind === "ask" ? it.prompt.questions : []),
        nextId,
      );
      if (result.completed) {
        // Sending is the user's own action: back to the bottom, like submit.
        stickToBottomRef.current = true;
        void answerAskUser(promptId, "answer", result.completed).catch(() => {});
      }
      setItems(result.items);
    },
    [setItems, stickToBottomRef, windowRef],
  );

  // A PR card's buttons reply with fixed words and name the card in the
  // prompt's meta, so the answer holds even if the user edits the words.
  // Request changes arms the answer for the next composer send.
  const pendingPrAnswerRef = useRef<PrAnswer | null>(null);
  const shipPr = useCallback((pr: PrRef) => {
    pendingPrAnswerRef.current = null;
    submitTextRef.current(shipReply(pr), undefined, {
      keepInput: true,
      prAnswer: { url: pr.url, answer: "ship" },
    });
  }, []);
  const requestPrChanges = useCallback((pr: PrRef) => {
    pendingPrAnswerRef.current = { url: pr.url, answer: "changes" };
    setInput(changesReply(pr));
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  }, []);

  // The open question is asked in the message box (AskPanel), oldest first.
  // Its page, picks and the text typed on pages already left start over
  // whenever a different question takes the box.
  const openAskItem = useMemo(() => {
    const id = firstOpenAskId(items);
    const it = id === null ? undefined : items.find((row) => row.id === id);
    return it?.kind === "ask" ? it : null;
  }, [items]);
  const doubleCheckOn = useDoubleCheck();
  const goalHeader = state ? Boolean(state.goal) : opening && loadingView === "goal";
  const shownKen = hydrated || state ? kenRunning : previewReadout?.kenRunning === true;
  const shownReview =
    hydrated || state ? autopilotReviewing : previewReadout?.reviewPending === true;
  const doubleCheck = doubleCheckPrompt({
    on: doubleCheckOn,
    code:
      workspaceMode === "code" &&
      Boolean(state || openingHead || openingDraft) &&
      !goalHeader &&
      !playOn,
    started:
      hasConversation(items) ||
      // A saved session still loading counts, so the prompt doesn't blink on a switch.
      (!hydrated &&
        openingDraft !== null &&
        !openingEmpty &&
        !parkedNew.some((s) => sessionKey(s.sessionPath) === openingDraft)),
    idle: !shownRunning && !sending && !shownKen && !shownReview && openAskItem === null,
    empty:
      input === "" &&
      !attachmentsLoading &&
      attachments.length === 0 &&
      mentionedPaths.length === 0 &&
      pickedSkills.length === 0 &&
      conversationTurns.length === 0 &&
      previewPick === null &&
      previewNotes.draft.length === 0,
  });
  const openAskPromptId = openAskItem?.prompt.id ?? null;
  const openAskItemId = openAskItem?.id ?? null;
  const [askFlowState, setAskFlowState] = useState<AskFlow>(() => freshAskFlow(null));
  const askFlow = askFlowFor(askFlowState, openAskItemId);
  const askQuestion = openAskItem?.prompt.questions[askFlow.page] ?? null;
  const updateAskFlow = (change: (flow: AskFlow) => AskFlow): void =>
    setAskFlowState((cur) => change(askFlowFor(cur, openAskItemId)));

  function pickAskOption(value: string): void {
    const q = askQuestion;
    if (!q) return;
    updateAskFlow((flow) => ({
      ...flow,
      picks: { ...flow.picks, [q.id]: togglePick(q, flow.picks[q.id] ?? [], value) },
    }));
  }

  function askBack(): void {
    if (!openAskItem) return;
    const back = backAsk(openAskItem.prompt, askFlow, input);
    if (!back) return;
    setAskFlowState(back.flow);
    setInput(back.input);
    setMention(null);
  }

  // Next stores this page's answer; the last page sends every answer at once.
  function submitAskPage(): void {
    if (!openAskItem) return;
    const step = advanceAsk(openAskItem.prompt, askFlow, input);
    if (step.kind === "stay") return;
    setSlashIndex(0);
    setMention(null);
    if (step.kind === "page") {
      setAskFlowState(step.flow);
      setInput(step.input);
      return;
    }
    chatLayout.capture();
    setInput("");
    answerAsk(openAskItem.id, openAskItem.prompt.id, step.answers);
  }

  // × or Esc: the agent hears the user dismissed it, and the chat says it was cancelled.
  function closeAsk(): void {
    if (!openAskPromptId) return;
    void answerAskUser(openAskPromptId, "cancel").catch(() => {});
    setItems((prev) => closeAsks(prev, [openAskPromptId]));
  }

  // ── Goal ──
  // Pause stops the current run and its workers (the same cancel as Stop) and
  // keeps the goal put, even across restarts; resume carries it on.
  const setGoalPaused = useCallback(
    (paused: boolean) => {
      const act = paused
        ? pauseGoal().then(() => {
            if (running) requestCancel("goal_pause");
          })
        : resumeGoal().then((resumed) => {
            // Nothing was cut short: the goal had simply finished.
            if (!resumed && !state?.goal?.paused) {
              toast(
                "Nothing to carry on: the goal finished. Tell GG Goals what's next in the chat.",
              );
            }
          });
      void act.catch((e: unknown) =>
        toast(
          `Couldn't ${paused ? "pause" : "resume"} the goal: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        ),
      );
    },
    [running, requestCancel, state?.goal?.paused],
  );
  // A started goal: the header counts its workers' tasks and offers pause.
  const activeGoalId = state?.goal?.phase === "active" ? state.goal.id : null;
  // When the current run began, for the activity bar's timer.
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  // A question waiting in the transcript means the run is waiting on the user,
  // even when the window reopened after it was asked (the activity reducer
  // only sees the ask arrive live): say so instead of "Working...".
  const openQuestion = useMemo(
    () =>
      items.find((item) => item.kind === "ask" && !item.sent && !item.cancelled && !item.deferred),
    [items],
  );
  const barActivity = useMemo(
    () =>
      running && openQuestion && !activity.waitingForAnswer
        ? {
            ...activity,
            phase: "attention" as const,
            label: "Your decision needed",
            detail: "Answer the question in chat to continue.",
            waitingForAnswer: true,
            startedAt: activity.startedAt ?? runStartedAt,
          }
        : activity,
    [running, openQuestion, activity, runStartedAt],
  );
  useEffect(() => {
    setRunStartedAt((prev) => (running ? (prev ?? Date.now()) : null));
  }, [running]);
  const kenWorking = workspaceMode === "code" && shownKen && !shownReview;
  const workingState: WorkingState = cancelling
    ? "stopping"
    : barActivity.connectionLost || barActivity.interrupted
      ? "interrupted"
      : barActivity.label === "Retrying…"
        ? "retrying"
        : barActivity.waitingForAnswer || barActivity.phase === "attention"
          ? "waiting"
          : "working";
  // A read-only turn over unchecked earlier work says so in the chat, once per run.
  const warnedRunRef = useRef<number | null>(null);
  useEffect(() => {
    const warning = activity.workspaceWarning;
    const endedAt = activity.endedAt;
    if (!hydrated || !warning || endedAt === null || warnedRunRef.current === endedAt) return;
    warnedRunRef.current = endedAt;
    const text =
      warning === "Earlier checks failed"
        ? "Earlier checks in this session failed, and this turn didn't change that."
        : "Earlier work in this session is still unchecked.";
    setItems((prev) => [...prev, { kind: "info", id: nextId(), text }]);
  }, [activity.workspaceWarning, activity.endedAt, hydrated, setItems]);
  const goalWorkers = useMemo(
    () => (activeGoalId ? goalWorkerPhases(critterGroups, earlierWorkers) : []),
    [activeGoalId, critterGroups, earlierWorkers],
  );
  // The header's counts: workers working now, tasks done and failed so far
  // (see goal-progress). Counting starts afresh for each goal.
  // A fresh snapshot replaces the previous session's entire worker timeline.
  const tallySource = `${activeGoalId ?? ""}:${transcriptEpoch}`;
  const tallyInput = useMemo(
    () => [
      ...goalWorkers,
      // GG Goals itself, while it does hands-on work (it's never a finished task).
      ...(running && coordinatorAtWork(liveToolFeed)
        ? [{ key: COORDINATOR_KEY, phase: "working" as const }]
        : []),
    ],
    [goalWorkers, running, liveToolFeed],
  );
  const [tallyState, setTallyState] = useState<{ source: string; tally: GoalTally }>({
    source: "",
    tally: EMPTY_TALLY,
  });
  useEffect(() => {
    if (!activeGoalId) return;
    setTallyState((prev) => {
      const base = prev.source === tallySource ? prev.tally : EMPTY_TALLY;
      const tally = tallyGoal(base, tallyInput);
      return prev.source === tallySource && tally === prev.tally
        ? prev
        : { source: tallySource, tally };
    });
  }, [activeGoalId, tallySource, tallyInput]);
  const goalTally = useMemo(
    () =>
      !activeGoalId
        ? null
        : tallyState.source === tallySource
          ? tallyState.tally
          : tallyGoal(EMPTY_TALLY, tallyInput),
    [activeGoalId, tallyState, tallySource, tallyInput],
  );

  const { recordHistory, navigateHistory } = usePromptHistory({
    loadOlder: readEarlier,
    resyncPrompts,
    promptHistoryRef,
    historyDraftRef,
    historyIndex,
    setHistoryIndex,
    setInput,
    inputRef,
  });

  const { runEnhance, onEnhanceAnimDone, enhanceHintVisible } = usePromptEnhance({
    input,
    setInput,
    inputRef,
    enhancing,
    setEnhancing,
    setEnhanceAnim,
    pendingEnhanceRef,
    enhancement,
    setEnhancement,
    hydrated: hydrated || owner !== null,
    sessionEpoch: switchEpochRef,
    slashOpen,
    mentionOpen: mentionOpen || skillOpen,
    scheduleDraft,
  });

  // A send that never reached the agent must not look delivered: drop its
  // bubble, say what happened, and hand the draft back. Anything the user has
  // typed or staged since is never overwritten.
  function restoreFailedSend(
    failed: {
      bubbleId: number;
      epoch: number;
      pick?: PickedOnPage | null;
      restoreNotes?: () => void;
      draft: string;
      attachments: PendingAttachment[];
      mentionedPaths: string[];
      conversationTurns?: ConversationTurn[];
      skills?: string[];
      kenSource?: NextStepsSource;
      scope: "error" | "ken_error";
    },
    error: unknown,
  ): void {
    failed.restoreNotes?.();
    restoreConversation(failed.conversationTurns ?? []);
    if (failed.epoch !== switchEpochRef.current) {
      // These callbacks captured the sending session, not the newly visible composer.
      restoreStoppedText(failed.draft, failed.kenSource);
      restoreStoppedFiles(failed.attachments);
      restoreMentions(failed.mentionedPaths);
      restoreSkills(failed.skills ?? []);
      restorePick(failed.pick ?? null);
      if (owner) transcriptCache.remember(owner, []);
      toast("A message wasn't sent. Check the draft in its original session.", "error");
      return;
    }
    setItems((prev) => prev.filter((it) => it.id !== failed.bubbleId));
    pushItem({
      kind: "error",
      id: nextId(),
      ...readChatError(
        {
          headline: "Your message wasn't sent",
          message: error instanceof Error ? error.message : String(error),
          guidance: "Your draft is back in the message box. Send it again when the agent is ready.",
          reason: "network",
        },
        failed.scope,
      ),
    });
    if (failed.kenSource) restoreStoppedText(failed.draft, failed.kenSource);
    else setInput((cur) => (cur === "" ? failed.draft : cur));
    if (failed.attachments.length > 0)
      setAttachments((cur) => (cur.length === 0 ? failed.attachments : cur));
    if (failed.mentionedPaths.length > 0)
      setMentionedPaths((cur) => (cur.length === 0 ? failed.mentionedPaths : cur));
    restorePick(failed.pick ?? null);
    const failedSkills = failed.skills ?? [];
    if (failedSkills.length > 0) setPickedSkills((cur) => (cur.length === 0 ? failedSkills : cur));
  }

  function selectNextModel(model: string, options?: { confirmPaid?: boolean }): void {
    if (nextMessage) void queueActions.update(nextMessage.id, { model, ...options });
    else toast("That message is no longer queued.", "warning");
  }

  function submit(): void {
    if (!hydrated || switchingRef.current !== null || deckPanel === "sendNext") return;
    if (attachmentReadsRef.current > 0) {
      toast("Attachments are still loading. Please wait.");
      return;
    }
    // While a question is open the box answers it: the agent's tool call is
    // blocked on it, so this text is the ANSWER, not a new prompt. Only composer
    // sends count; a command or scheduled prompt firing through submitText()
    // must not consume the answer.
    if (openAskItem) {
      submitAskPage();
      return;
    }
    const trimmed = input.trim();
    if (!readyRef.current) return;
    if (doubleCheck !== null) {
      setSendCount((n) => n + 1);
      submitText(doubleCheck);
      return;
    }
    if (previewNotes.blocked) return;
    if (
      !trimmed &&
      !previewNotes.hasText &&
      attachments.length === 0 &&
      mentionedPaths.length === 0 &&
      pickedSkills.length === 0
    )
      return;

    // `!cmd` runs a command for the user, in the project folder, with no agent
    // turn. Attachments and file chips stay in the composer for the next message.
    const shellCommand = workspaceMode === "code" ? shellCommandFromInput(input) : null;
    if (shellCommand !== null) {
      if (!shellCommand) return;
      chatLayout.capture();
      recordHistory(trimmed);
      stickToBottomRef.current = true;
      submitShell(shellCommand, state?.cwd ?? "");
      setInput("");
      setSlashIndex(0);
      setMention(null);
      return;
    }

    // `/schedule` registers a recurring prompt instead of sending anything now.
    // An invalid draft is refused outright — sending it would run the raw command
    // text as a prompt — and the hint above the composer already says why.
    if (isScheduleDraft(input)) {
      const result = parseScheduleCommand(input);
      if (!result.ok) return;
      chatLayout.capture();
      addSchedule(result.value);
      // Confirm in the transcript, otherwise pressing Enter looks like it did
      // nothing: the first run is a whole interval away, so there is no other
      // feedback until then.
      pushItem({
        kind: "user",
        id: nextId(),
        text: trimmed,
        command: true,
        label: `Scheduled · ${describeSchedule(result.value)}`,
      });
      recordHistory(trimmed);
      stickToBottomRef.current = true;
      setInput("");
      setSlashIndex(0);
      return;
    }

    if (setup.checked && !setup.providerConnected && !gateSetup()) return;

    // `@Ken <prompt>` (case-insensitive, optional colon) routes to Ken Kai, the
    // read-only mentor agent — NOT GG Coder. Ken runs concurrently with any
    // build run; his reply streams into a magenta bubble via ken_* events.
    const kenMatch = workspaceMode === "code" ? /^@ken\b:?\s*/i.exec(trimmed) : null;
    if (kenMatch) {
      if (attachments.length > 0) {
        toast("Ken cannot receive attachments. Remove @Ken to send them to GG.", "warning");
        return;
      }
      const question = trimmed.slice(kenMatch[0].length).trim();
      if (!question) return;
      chatLayout.capture();
      setSendCount((n) => n + 1);
      recordHistory(trimmed);
      stickToBottomRef.current = true;
      const kenBubbleId = nextId();
      const kenFailed = {
        bubbleId: kenBubbleId,
        epoch: switchEpochRef.current,
        draft: input,
        attachments: [],
        mentionedPaths,
        kenSource,
        scope: "ken_error" as const,
      };
      // Reply-specific questions arrive with ken_run_start, including on reconnect.
      if (!kenSource) pushItem({ kind: "user", id: kenBubbleId, text: trimmed, ken: true });
      setInput("");
      setSlashIndex(0);
      setMention(null);
      setMentionedPaths([]);
      setEnhancement(null);
      void sendKenPrompt(question, kenSource).catch((e: unknown) =>
        restoreFailedSend(kenFailed, e),
      );
      return;
    }

    if (!running && queuedMessages.some((m) => m.modelError)) {
      toast("Retry, change or cancel the paused message first.", "warning");
      return;
    }

    // Over this the sidecar refuses the whole request, so stop here with the draft intact.
    const totalBytes = attachmentBytes(attachments);
    if (totalBytes > MAX_ATTACHMENT_BYTES) {
      const mb = (bytes: number): number => Math.ceil(bytes / (1024 * 1024));
      toast(
        `Attachments are too big to send (${mb(totalBytes)} MB). The limit is ${mb(MAX_ATTACHMENT_BYTES)} MB per message.`,
        "error",
      );
      return;
    }

    // A picked element rides as meta: the agent gets its context, the bubble a chip.
    const pick = previewPick;
    const marks = previewNotes.draft;
    const message = noteText(trimmed, marks);
    const pickMeta: PromptMeta | undefined = marks.length
      ? {
          livePreview: {
            ...noteMeta(marks, (url) => devUrlFor(url, appPreview.status?.target)),
            inApp: true,
          },
        }
      : pick
        ? {
            livePreview: {
              url: devUrlFor(pick.url, appPreview.status?.target),
              element: pick.element,
              inApp: true,
            },
          }
        : undefined;
    const withConversation = (chips: AttachmentChip[] | undefined): AttachmentChip[] | undefined =>
      conversationTurns.length
        ? [
            ...(chips ?? []),
            ...conversationTurns.map((turn) => ({
              kind: "file" as const,
              name: `Conversation: ${turn.text.slice(0, 48)}`,
            })),
          ]
        : chips;
    const withPick = (chips: AttachmentChip[] | undefined): AttachmentChip[] | undefined =>
      marks.length
        ? [
            ...(chips ?? []),
            {
              kind: "file",
              name: `${marks.length} preview ${marks.length === 1 ? "mark" : "marks"}`,
            },
          ]
        : pick
          ? [...(chips ?? []), { kind: "file", name: pickedLabel(pick.element) }]
          : chips;
    // A `/command` typed mid-sentence still runs: the agent only expands one
    // that starts the message, so it goes first on the wire. The bubble keeps
    // the words as typed.
    const wireText = noteText(hoistCommand(trimmed, commandNames), marks);
    const isCommand = attachments.length === 0 && isWorkflowCommand(wireText);
    // Referenced files and picked skills are appended to the prompt as small
    // blocks so the agent knows what to read and load; the bubble shows chips.
    const prompt = appendSkills(
      mentionedPaths.length > 0 ? appendReferencedFiles(wireText, mentionedPaths) : wireText,
      pickedSkills,
    );
    const sentSkills = pickedSkills.length > 0 ? pickedSkills : undefined;
    const bubbleId = nextId();
    const failed = {
      bubbleId,
      epoch: switchEpochRef.current,
      pick,
      restoreNotes: previewNotes.restore,
      draft: input,
      attachments,
      mentionedPaths,
      conversationTurns,
      skills: pickedSkills,
      scope: "error" as const,
    };
    // Carry the enhancer's highlighted segments (re-anchored through any edits)
    // into the sent bubble, aligned to the trimmed text the bubble shows.
    const sentEnhancements =
      enhancement && enhancement.plain === input
        ? (rebaseSegments(enhancement.segments, input, trimmed) ?? undefined)
        : undefined;
    // The send a PR card's Request changes armed, while that card is still here.
    const armed = pendingPrAnswerRef.current;
    const prAnswer =
      armed && items.some((it) => it.kind === "pr_card" && it.pr.url === armed.url)
        ? armed
        : undefined;
    const references = conversationTurns.map(({ source, turn }) => ({ source, turn }));
    const meta: PromptMeta | undefined =
      sentEnhancements || pickMeta || prAnswer || references.length
        ? {
            ...(references.length
              ? { conversationReference: references.length === 1 ? references[0] : references }
              : {}),
            ...(sentEnhancements ? { enhancements: sentEnhancements } : {}),
            ...pickMeta,
            ...(prAnswer ? { prAnswer } : {}),
          }
        : undefined;
    pendingPrAnswerRef.current = null;
    chatLayout.capture();
    // The strips this send clears (attachment and @-file chips) must leave in
    // the bubble's commit, or their fold resizes the transcript mid-move.
    setSendCount((n) => n + 1);
    recordHistory(trimmed);
    markShellShared();
    // Read BEFORE the dismissal clears the band: a prompt that supersedes a
    // question is consumed as soon as it lands, so it must not flash the
    // queued look on the way in (see showsQueuedBubble).
    const supersedesQuestion = hasOpenAsk();
    dismissOpenAsks();
    // A user send always re-pins to the bottom — they want to see their message.
    stickToBottomRef.current = true;
    previewNotes.sent();
    setConversationTurns([]);
    // While a run is in flight, the message is QUEUED as steering (the sidecar
    // injects it mid-loop). Attachments queue too — they're persisted and ride
    // the same native-block path when the queue drains. Queued rows render
    // dimmed until run_end clears the flag.
    if (running) {
      const queuedWire = attachments.map(toWire);
      const queuedImgs = attachments.flatMap((a) => (a.previewUrl ? [a.previewUrl] : []));
      pushItem({
        kind: "user",
        id: bubbleId,
        text: message,
        at: Date.now(),
        command: isCommand,
        images: queuedImgs.length > 0 ? queuedImgs : undefined,
        attachments: withConversation(withPick(attachmentChips(attachments))),
        files: mentionedPaths.length > 0 ? mentionedPaths : undefined,
        skills: sentSkills,
        enhancements: sentEnhancements,
        queued: showsQueuedBubble("queue", supersedesQuestion) ? true : undefined,
        ...(prompt !== message ? { queueText: prompt } : {}),
        ...(prAnswer ? { prAnswer } : {}),
      });
      setInput("");
      clearAttachments();
      setPreviewPick(null);
      setSlashIndex(0);
      setMention(null);
      setMentionedPaths([]);
      setPickedSkills([]);
      setEnhancement(null);
      void sendPrompt(prompt, queuedWire, meta).catch((e: unknown) => restoreFailedSend(failed, e));
      return;
    }
    const wire = attachments.map(toWire);
    const imgPreviews = attachments.flatMap((a) => (a.previewUrl ? [a.previewUrl] : []));
    pushItem({
      kind: "user",
      id: bubbleId,
      text: message,
      at: Date.now(),
      command: isCommand,
      images: imgPreviews.length > 0 ? imgPreviews : undefined,
      attachments: withConversation(withPick(attachmentChips(attachments))),
      files: mentionedPaths.length > 0 ? mentionedPaths : undefined,
      skills: sentSkills,
      enhancements: sentEnhancements,
      ...(prAnswer ? { prAnswer } : {}),
    });
    // Warn the user when a video attachment is sent to a model without native
    // video analysis — the agent can still use ffmpeg to extract frames/audio,
    // but can't watch the clip directly.
    if (wire.some((a) => a.kind === "video") && !(state?.supportsVideo ?? false)) {
      pushItem({
        kind: "info",
        id: nextId(),
        text: VIDEO_CAPABILITY_WARNING,
      });
    }
    setInput("");
    clearAttachments();
    setPreviewPick(null);
    setSlashIndex(0);
    setMention(null);
    setMentionedPaths([]);
    setPickedSkills([]);
    setEnhancement(null);
    endStreamingText();
    void sendPrompt(prompt, wire, meta).catch((e: unknown) => restoreFailedSend(failed, e));
  }

  // ── Plan review actions (mirror the ggcoder CLI plan overlay) ──
  // Each closes the modal, drops a critter decision row, and drives the agent with
  // the corresponding instruction via the existing prompt path.
  //
  // The decision is always sent: the box only opens once the sidecar says the
  // plan is the user's, and a prompt landing during a run queues server-side.
  // (This used to bail silently on a stale `running` value, closing the box
  // and leaving the plan in limbo.)
  function runPlanPrompt(prompt: string, decision: PlanDecision, meta?: PromptMeta): void {
    setPlanReview(null);
    pushItem({ kind: "plan_decision", id: nextId(), decision });
    endStreamingText();
    void sendPrompt(prompt, [], meta).catch((error: unknown) => {
      reportPlanDecisionFailure("Your plan decision wasn't sent", error);
    });
  }

  // A decision runs the moment it's clicked; the box stays up for its payoff.
  function decidePlan(run: () => void): void {
    setClosingPlan(planReview);
    run();
  }

  function reportPlanDecisionFailure(headline: string, error: unknown): void {
    pushItem({
      kind: "error",
      id: nextId(),
      ...readChatError({
        headline,
        message: error instanceof Error ? error.message : String(error),
        guidance: "The plan is still waiting. Decide again once the agent is ready.",
      }),
    });
  }

  async function acceptPlan(): Promise<void> {
    // Capture the step count before session_reset dismisses the review.
    const reviewed = planReview;
    const epoch = switchEpochRef.current;
    const nextPlanTotal = reviewed ? countPlanSteps(reviewed) : 0;
    // Stash a fallback for older sidecars. The current sidecar puts its canonical
    // live-file count directly on session_reset, which wins over this snapshot.
    pendingPlanTotalRef.current = nextPlanTotal;
    pendingPlanDecisionRef.current = "accepted";
    // Pin approval and implementation to the same conversation even if the window switches.
    try {
      await acceptPlanIPC(planReviewPathRef.current, { text: IMPLEMENT_PLAN_PROMPT });
    } catch (error) {
      pendingPlanDecisionRef.current = null;
      pendingPlanTotalRef.current = null;
      // The window moved on: nothing of this conversation's to show here.
      if (switchEpochRef.current !== epoch) return;
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("The plan was accepted")) {
        // Accepted, but the build didn't start: the plan is gone, so no box.
        setClosingPlan(null);
        reportPlanDecisionFailure("The build didn't start", error);
        return;
      }
      // Refused (a run still finishing) or failed: say so and re-open the box
      // so Accept can be retried.
      setClosingPlan(null);
      reportPlanDecisionFailure("The plan couldn't be accepted", error);
      setPlanReview(reviewed);
      setPlanReviewAttempt((attempt) => attempt + 1);
      return;
    }
    if (switchEpochRef.current === epoch) setPlanReview(null);
  }

  function sendPlanFeedback(feedback: string): void {
    runPlanPrompt(
      `The plan was not approved. Feedback from the user:\n\n${feedback}\n\n` +
        "Revise the plan based on this feedback, then call exit_plan again for review.",
      "feedback",
      { planRevision: true },
    );
  }

  function rejectPlan(): void {
    runPlanPrompt(
      "The plan was rejected and dismissed. Do not implement it. Wait for new instructions.",
      "rejected",
    );
  }

  // Start a fresh session on this window's project. Clears the transcript only
  // after the sidecar confirms (it emits `session_reset`, handled below).
  async function startNewSession(): Promise<void> {
    if (newSessionBusy || running) return;
    setNewSessionBusy(true);
    try {
      await newSession();
    } catch {
      // Surface nothing extra: agent.ts logged it.
    } finally {
      setNewSessionBusy(false);
    }
  }

  // Re-point this window at a freshly chosen project: clear the old transcript
  // and force a re-hydrate against the new sidecar. Bumping the nonce re-runs
  // the hydrate effect even when needsProject is already false (switching
  // sessions from the reopened picker), which flipping the boolean alone won't.
  function onProjectChosen(sessionPath?: string): void {
    showScreen(() => resetForChosenProject(sessionPath));
  }
  // A branch move rebinds the agent, not the transcript. Keep the reader's place and draft.
  async function moveToWorktree(cwd: string, sessionPath: string | null): Promise<void> {
    const id = ++switchSeqRef.current;
    const generation = ++hydrateGenerationRef.current;
    switchingRef.current = id;
    readyRef.current = false;
    setAwaitingPreview(true);
    try {
      await selectProject(cwd, sessionPath ?? undefined);
      if (switchingRef.current !== id || hydrateGenerationRef.current !== generation) return;
      const next = await getState().catch(() => null);
      if (switchingRef.current !== id || hydrateGenerationRef.current !== generation) return;
      const same = sessionPath
        ? sessionKey(sessionPath) === sessionKey(state?.sessionPath ?? "") &&
          sessionKey(sessionPath) === sessionKey(next?.sessionPath ?? "")
        : !state?.sessionPath && !next?.sessionPath && !items.length;
      // A running command's final output belongs to the old sidecar. Reconcile it from history.
      const shellRunning = shownItemsRef.current.some(
        (it) => it.kind === "shell" && it.status === "running",
      );
      if (!next || !same || next.running || next.mode !== "code" || shellRunning) {
        resetForChosenProject(sessionPath ?? undefined);
        return;
      }
      detachShellRuns();
      setItems((prev) =>
        prev.map((it) =>
          it.kind === "shell" && it.status === "confirm" ? { ...it, status: "declined" } : it,
        ),
      );
      if (!next.sessionPath) setCheckoutDraft(owner);
      streamLostRef.current = null;
      queueUpdateRef.current = null;
      handleEventRef.current({ type: "ready", data: { ...next } });
      showSessionNotices(next);
      refreshProjectTasks(listTasks());
      void listCommands().then((commands) => {
        if (generation === hydrateGenerationRef.current) setCommands(commands);
      });
      void listSkills().then((skills) => {
        if (generation === hydrateGenerationRef.current) setSkills(skills);
      });
      void refreshShellTrust();
    } finally {
      if (switchingRef.current === id) {
        switchingRef.current = null;
        setAwaitingPreview(false);
        if (hydrateGenerationRef.current === generation) readyRef.current = true;
      }
    }
  }
  /** `nextSessionPath`: the session opening, painted at once if this window showed it lately. */
  function resetForChosenProject(
    nextSessionPath?: string,
    /** `preview`: the transcript to show at once; `deferLoad`: the caller loads it once the switch lands; `head`: the title row meanwhile. */
    opts: {
      preview?: readonly Item[];
      readout?: HistoryPreview["readout"];
      deferLoad?: boolean;
      restoring?: boolean;
      head?: OpeningHead;
    } = {},
  ): void {
    // A load still under way belongs to the session being left: drop its answer.
    readyRef.current = false;
    setAwaitingPreview(false);
    chatLayout.cancel();
    const path = nextSessionPath ?? opts.head?.sessionPath;
    const nextOwner = path ? sessionKey(path) : null;
    setOpeningDraft(nextOwner);
    setCheckoutDraft(null);
    detachShellRuns();
    forgetSession();
    standaloneKen.current = null;
    streamLostRef.current = null;
    queueUpdateRef.current = null;
    hydrateGenerationRef.current++;
    // Keep only the outgoing folder's display data, never its live session or actions.
    const headers = projectHeaders.current;
    const outgoing = state ?? openingHead;
    const git = state
      ? state.mode === "code" && !state.play
        ? gitHeaderOf(state)
        : undefined
      : openingHead?.git;
    if (outgoing && git) {
      headers.delete(outgoing.cwd);
      headers.set(outgoing.cwd, git);
      if (headers.size > 12) headers.delete(headers.keys().next().value!);
    }
    setOpeningHead(opts.head ? { ...opts.head, git: headers.get(opts.head.cwd) } : null);
    // Only the title and readout travel with an opening session.
    const saved = readouts.current;
    const leaving = state?.sessionPath ?? openingDraft;
    const last = state ? readoutOf(state, contextTokens, tasks) : previewReadout;
    if (leaving && last) {
      const key = sessionKey(leaving);
      if (state || last.running !== undefined) forgetPreview(leaving);
      // History can still be loading. Save the readout but take run status from the next click.
      saved.delete(key);
      saved.set(key, {
        ...last,
        running: undefined,
        kenRunning: undefined,
        reviewPending: undefined,
      });
      if (saved.size > 16) saved.delete(saved.keys().next().value!);
    }
    const remembered = nextOwner ? saved.get(nextOwner) : undefined;
    const initial = remembered ?? opts.head?.readout;
    if (last?.model && nextOwner && !initial?.model && !opts.readout?.model) {
      const model = models.find((m) => m.id === last.model);
      setOutgoingModel({
        name:
          model?.name ??
          last.modelName ??
          (listedModel?.model === last.model ? listedModel.modelName : undefined) ??
          last.model,
        provider: model?.provider ?? last.provider,
        endpoint: model?.endpoint,
      });
    } else setOutgoingModel(undefined);
    setOpeningReadout(
      opts.readout ? { ...opts.readout, taskCount: remembered?.taskCount } : (initial ?? null),
    );
    const left = unsentSession;
    if (left && left.sessionPath !== nextSessionPath)
      setParkedNew((p) => (p.some((s) => s.sessionPath === left.sessionPath) ? p : [...p, left]));
    const cached =
      opts.preview ?? (nextSessionPath ? transcriptCache.recall(nextSessionPath) : undefined);
    const warm = path ? transcriptCache.takeView(path, cached) : undefined;
    const host = scrollRef.current;
    const settled =
      hydrated &&
      !running &&
      !sending &&
      !kenRunning &&
      !queuedMessages.length &&
      !tailPendingRef.current &&
      !connectError &&
      !planReview &&
      !currentErrorId &&
      !items.some(
        (it) =>
          (it.kind === "shell" && (it.status === "confirm" || it.status === "running")) ||
          (it.kind === "compaction" && it.status === "running") ||
          (it.kind === "user" && it.queued) ||
          (it.kind === "ask" && !it.sent && !it.cancelled) ||
          it.kind === "generating_image" ||
          liveText.get(it.id) !== undefined,
      );
    if (state?.sessionPath && settled && items.length && state.sessionPath !== path) {
      const parked = host ? transcriptView(view.active, host) : suspendedView.current;
      transcriptCache.remember(
        state.sessionPath,
        items,
        parked?.key === view.active ? parked : undefined,
      );
    }
    setView({
      active: warm ?? ++viewSequence.current,
      parked: transcriptCache.parked(),
      warm: warm !== undefined,
    });
    cachedViewRef.current = cached !== undefined;
    pendingPreview.current = null;
    shownHistoryRef.current = null;
    setPreviewLine(null);
    openSettleUntilRef.current = Infinity;
    setOpeningEmpty(
      (!path && !opts.restoring) ||
        parkedNew.some((s) => sessionKey(s.sessionPath) === nextOwner) ||
        Object.values(lastSessions.current).some(
          (s) => s.empty && sessionKey(s.sessionPath) === nextOwner,
        ),
    );
    // Rows shown before the session loads are history, not news: none rise in,
    // and a long one mounts its newest rows first.
    setLiveFromId(Number.POSITIVE_INFINITY);
    if (cached && cached.length > 0) setTranscriptEpoch((epoch) => epoch + 1);
    checklistFetchRef.current++;
    checklistRunRef.current = null;
    setDeckPanel(null);
    setChecklistRunId(null);
    setChecklistNotice(null);
    setChecklistLoad({ kind: "loading" });
    switchReading(
      leaving ? { path: leaving, conversationId: outgoing?.conversationId } : null,
      path ? { path, conversationId: opts.head?.conversationId } : null,
    );
    resetPages();
    promptHistoryRef.current = [];
    setHistoryIndex(null);
    setItems(cached ? [...cached] : []);
    // A new project has no previous layout to carry into a transaction.
    setLiveToolFeed([]);
    setState(null);
    setLoadingView(sidebarView);
    setTasks([]);
    setContextTokens(0);
    // The done line + token tail belong to the run we're navigating away from;
    // leaving them up makes a brand-new session open on someone else's
    // "Brewed up a response in 14s · 800 tokens".
    setTokens(0);
    setDoneStatus(null);
    // How the last run here ended belongs to that session, not the next one.
    setRunning(false);
    setSending(false);
    setLastRun(null);
    setPlanReview(null);
    setClosingPlan(null);
    pendingPlanDecisionRef.current = null;
    switchEpochRef.current++;
    pendingEnhanceRef.current = null;
    setEnhancing(false);
    setEnhanceAnim(null);
    setEnhancement(null);
    setMention(null);
    setConversationToken(null);
    setKenPowerBanner(null);
    setTldrBanner(null);
    warmIntent.current++;
    planTotalRef.current = 0;
    planDoneRef.current = new Set();
    setPlanTotal(0);
    setPlanDone(new Set());
    setPlanSteps([]);
    attachmentGenerationRef.current++;
    attachmentReadsRef.current = 0;
    setAttachmentsLoading(false);
    if (!nextOwner || nextOwner !== owner) {
      setAttachments([]);
      setMentionedPaths([]);
      setPickedSkills([]);
      setConversationTurns([]);
      previewNotes.reset();
      setPreviewPick(null);
    }
    setQueuedCount(0);
    updateQueuedMessages([]);
    setHydrated(false);
    setNeedsProject(false);
    deferredLoadRef.current = opts.deferLoad
      ? { home: deferredLoadRef.current?.home ?? needsProject }
      : null;
    if (!opts.deferLoad) setHydrateNonce((n) => n + 1);
  }

  // ── The Studio shell: sidebar, rail, and this window's live status ──
  const setup = useSetupReady(homeRefreshSignal);
  const [sideQuery, setSideQuery] = useState("");
  const sidebarData = useSidebarProjects(homeRefreshSignal, sideQuery);
  // Settings and a picker can open over a live workspace and close back to it.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerProject, setPickerProject] = useState<string | null>(null);
  const [newDialog, setNewDialog] = useState<"project" | "channel" | "goal" | null>(null);
  // Bumped on every rail/sidebar pick, so a picker always opens at its top
  // list (it has no Back of its own).
  const [pickerNonce, setPickerNonce] = useState(0);
  // What the sidebar lists: the mode picked on the rail, else the open
  // session's own mode; Code (projects) on Home and Settings.
  const pickedMode: SidebarView | null = needsProject
    ? entryView === "projects"
      ? "code"
      : entryView === "goals"
        ? "goal"
        : null
    : showPicker
      ? pickerFor === "home"
        ? "code"
        : pickerFor
      : null;
  const sidebarView = sidebarViewFor({
    picked: startingMode === "home" ? "code" : (startingMode ?? pickedMode),
    needsProject,
    loaded: state !== null,
    loadingView,
    goal: Boolean(state?.goal),
    mode: workspaceMode === "chat" || workspaceMode === "motion" ? workspaceMode : "code",
  });
  // Keep the cached rows while the rail opens a session, including a fresh one after a failed resume.
  const modeList = useModeList(
    sidebarView,
    sidebarData,
    startingMode && !homeList ? null : homeRefreshSignal,
    homeList,
  );

  // The launch splash lifts once the first real page is showing (Home, or the
  // restored session or its connect error) and the sidebar and start cards
  // have their data, so nothing pops in after it. Slow data waits only so long.
  const bootPageReady = restoreChecked && (needsProject || hydrated || bootShown);
  const homeReady = sidebarData.homeReady && modeList.homeReady && !!(play.state || play.error);
  const bootDataReady =
    !sidebarData.loading && !modeList.loading && setup.checked && (!homeShown || homeReady);
  useEffect(() => {
    if (!bootPageReady) return;
    if (bootDataReady) return markAppReady();
    const timer = window.setTimeout(markAppReady, BOOT_DATA_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [bootPageReady, bootDataReady]);
  // A sidebar session clicked open here and still loading.
  const [pendingOpen, setPendingOpen] = useState<(PendingOpen & { opened: Promise<void> }) | null>(
    null,
  );
  useEffect(() => {
    if (!pendingOpen) return;
    let active = true;
    let timer: number | undefined;
    const settle = (): void => {
      if (active) setPendingOpen((p) => (p === pendingOpen ? null : p));
    };
    // The window report usually wins. A session that reopened under another file never matches.
    void pendingOpen.opened.then(() => {
      if (active) timer = window.setTimeout(settle, PENDING_OPEN_GRACE_MS);
    }, settle);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pendingOpen]);
  // Settings puts its pages' list in the window's left column, in place of
  // the rail and the sessions.
  const [settingsNavSlot, setSettingsNavSlot] = useState<HTMLDivElement | null>(null);
  const settingsSide = <div className="settings-side" ref={setSettingsNavSlot} />;
  const selfBusy = running || kenRunning || autopilotReviewing;
  const currentError = useMemo(
    () => (currentErrorId === null ? null : items.find((it) => it.id === currentErrorId)),
    [items, currentErrorId],
  );
  const runError =
    currentError && (!lastRun || currentError.id > lastRun.ignoreErrorsThrough)
      ? currentError
      : null;
  // A question blocks the run on the user, so it's "ask" even mid-run; autopilot
  // reviewing between rounds is still working, so its window doesn't read done.
  const selfStatus: SessionStatus = openQuestion
    ? "ask"
    : !running && planReview !== null
      ? "plan"
      : selfBusy
        ? "run"
        : runError?.kind === "error" &&
            (runError.reason === "usage_limit" || runError.reason === "rate_limit")
          ? "limited"
          : runError || lastRun?.outcome === "failed"
            ? "bad"
            : lastRun?.outcome === "cancelled"
              ? "stop"
              : lastRun
                ? "ok"
                : "idle";
  const fullTitle =
    workspaceMode === "chat"
      ? chatTitle
      : historyBefore !== undefined && savedTitle
        ? (sessionLabel ?? savedTitle)
        : (firstPromptTitle(items, savedTitle, sessionLabel) ?? savedTitle);
  const sessionTitle = goalHeader
    ? (state?.goal?.name ?? openedTitle ?? "New goal")
    : (chatHeaderTitle ?? sessionTitleOf(fullTitle ?? openedTitle));
  // The sidebar truncates the full title to its own row width.
  const reportTitle = state?.goal
    ? state.goal.name
    : fullTitle?.replace(/\s+/g, " ").trim() || sessionTitle;
  // A Play session is reported as Play's: Code's, Chat's and Motion's lists all skip it.
  const reportMode: WindowSessionMode = state?.goal ? "goal" : state?.play ? "play" : workspaceMode;
  const [planTime, setPlanTime] = useState<number>();
  useLayoutEffect(() => setPlanTime(planReview === null ? undefined : Date.now()), [planReview]);
  const requestAt =
    openQuestion?.kind === "ask"
      ? openQuestion.prompt.requestAt
      : selfStatus === "plan"
        ? planTime
        : undefined;
  const liveCaption =
    selfStatus === "run" && reportMode === "code"
      ? (barActivity.updates[barActivity.updates.length - 1]?.now ?? barActivity.label).slice(
          0,
          160,
        )
      : undefined;
  const sessionOpen = !needsProject && restoreChecked && hydrated;
  useEffect(() => {
    void reportWindowSession({
      mode: reportMode,
      cwd: sessionOpen ? (state?.cwd ?? null) : null,
      // Without it the sidebar can't match this window to its listed session:
      // it showed the session twice, and clicking the copy reopened it.
      sessionPath: sessionOpen ? state?.sessionPath || null : null,
      ggWorktreeOf: sessionOpen ? (state?.ggWorktreeOf ?? null) : null,
      title: sessionOpen ? reportTitle : null,
      requestAt: sessionOpen ? requestAt : undefined,
      caption: sessionOpen ? liveCaption : undefined,
      branch: sessionOpen && reportMode === "code" ? (state?.gitBranch ?? undefined) : undefined,
      status: sessionOpen ? selfStatus : "idle",
      unverified:
        sessionOpen &&
        selfStatus === "ok" &&
        (lastRun?.outcome === "unverified" || activity.phase === "unverified"),
      open: sessionOpen,
    });
  }, [
    reportMode,
    sessionOpen,
    state?.cwd,
    state?.sessionPath,
    state?.ggWorktreeOf,
    reportTitle,
    selfStatus,
    requestAt,
    liveCaption,
    state?.gitBranch,
    activity.phase,
    lastRun?.outcome,
    hydrateNonce,
    transcriptEpoch,
  ]);
  // Each mode's last session in this window, so its rail key goes back to it.
  const [navigation, setNavigation] = useState(emptyNavigation);
  const requestedVisit = useRef<SessionVisit | undefined>(undefined);
  const continued = useContinuations();
  const [hiddenSessions, setHiddenSessions] = useState<HiddenSessions>(() => new Map());
  const lastSessions = useRef<Partial<Record<StartMode, LastModeSession & { empty: boolean }>>>({});
  const emptySession = items.length === 0 && !shownRunning && !sending && connectError === null;
  const stateGoal = Boolean(state?.goal);
  const statePlay = Boolean(state?.play);
  const savedVisit =
    sessionOpen &&
    !connectError &&
    !!state?.sessionPath &&
    (items.length > 0 || stateGoal || statePlay);
  useLayoutEffect(() => {
    if (!sessionOpen || switchingRef.current !== null) return;
    if (!savedVisit || !state?.sessionPath) {
      requestedVisit.current = undefined;
      return;
    }
    const visit: SessionVisit = {
      view: sessionModeOf({ goal: stateGoal, play: statePlay, mode: state.mode }),
      goalId: state.goal?.id,
      playAt: state.playAt,
      title: sessionTitle,
      sessionLabel: state.sessionLabel,
      mode: state.mode,
      cwd: state.cwd,
      sessionPath: state.sessionPath,
      conversationId: state.conversationId,
      chatAgent: state.chatAgent,
    };
    const requested = requestedVisit.current;
    requestedVisit.current = undefined;
    setNavigation((h) => confirmVisit(h, visit, requested));
  }, [
    sessionOpen,
    savedVisit,
    state?.sessionPath,
    state?.conversationId,
    state?.mode,
    state?.cwd,
    state?.chatAgent,
    state?.sessionLabel,
    state?.playAt,
    state?.goal?.id,
    stateGoal,
    statePlay,
    sessionTitle,
  ]);
  useEffect(() => {
    if (!sessionOpen || !state?.cwd) return;
    // The sidecar's own snapshot, so a half-applied switch never files a session under the wrong mode.
    const view = sessionModeOf({ goal: stateGoal, play: statePlay, mode: state.mode });
    if (state.sessionPath)
      lastSessions.current[view] = {
        empty: emptySession,
        title: sessionTitle,
        sessionLabel: state.sessionLabel,
        mode: state.mode,
        cwd: state.cwd,
        sessionPath: state.sessionPath,
        conversationId: state.conversationId,
        chatAgent: state.chatAgent,
      };
    // A fresh, empty one: going back means a fresh one again.
    else delete lastSessions.current[view];
  }, [
    sessionOpen,
    sessionTitle,
    emptySession,
    state?.sessionLabel,
    stateGoal,
    statePlay,
    state?.cwd,
    state?.mode,
    state?.sessionPath,
    state?.conversationId,
    state?.chatAgent,
  ]);

  const settingsShown = needsProject ? entryView === "settings" : settingsOpen;

  // The window's own preview panel: changes go through this session, there's no chat of its own.
  const startDevServer = useCallback((stack: PreviewStack | null) => {
    const start = previewStart(stack);
    submitTextRef.current(start.prompt, start.request, { keepInput: true });
  }, []);
  const panelSession = needsProject
    ? null
    : (state ?? openingHead)?.conversationId ||
      owner ||
      (openingHead
        ? draftKey(
            {
              mode: workspaceMode,
              cwd: openingHead.cwd,
              sessionPath: openingHead.sessionPath ?? undefined,
            },
            windowLabel,
          )
        : null);
  const panelProject = (state ?? openingHead)?.cwd ?? null;
  const appPreview = useAppPreview({
    enabled: canLivePreview && !opening,
    cwd: panelProject,
    running,
    session: panelSession,
    onStartDevServer: startDevServer,
  });
  // The Feature map shares the preview's slot: one panel at a time. Its actions run in this session.
  const canFeatureMap = canLivePreview;
  const sendFromMap = useCallback(
    (prompt: string, label: string) => submitTextRef.current(prompt, label, { keepInput: true }),
    [],
  );
  const featureMap = useFeatureMap({
    enabled: canFeatureMap && !opening,
    cwd: panelProject,
    session: panelSession,
    running,
    onSend: sendFromMap,
  });
  // Fix all lives beside the session, so its badge outlasts the fresh session each step starts.
  const fixAll = useFixAll({ enabled: canFeatureMap, cwd: state?.cwd ?? null });
  const [fixesOpen, setFixesOpen] = useState(false);
  const fixesBadge = canFeatureMap ? fixAllBadge(fixAll.state) : null;
  const [
    {
      agentView = false,
      gitOpen = false,
      gitSection = "changes",
      expanded = false,
      lastTab = null,
      pickedReview,
    },
    updatePanel,
  ] = usePanelState<{
    agentView: boolean;
    gitOpen: boolean;
    gitSection: GitSection;
    expanded: boolean;
    lastTab: SidePanelTab;
    pickedReview: string;
  }>(panelSession);
  // Paint the destination's controls immediately; preview services still wait for the session.
  const previewTools = opening && openingHead ? !goalHeader : canLivePreview;
  const canGitPane = workspaceMode === "code" && !needsProject && (previewTools || goalHeader);
  const awaitingGit = previewTools && opening && openingHead !== null && !gitState;
  const gitTabReady =
    canGitPane && !needsGitInit && Boolean(gitState?.isGitRepo || gitState?.gitBranch);
  const sideOpen: SidePanelOpen = {
    preview: previewTools && appPreview.open,
    agentView,
    map: previewTools && featureMap.open,
    git: gitTabReady && gitOpen,
  };
  const sideTab = settingsOpen || showPicker ? null : shownTab(sideOpen);
  const previewShown = sideTab === "app" || sideTab === "agent";
  const mapShown = sideTab === "map";
  const gitShown = sideTab === "git";
  const merged = useMergedBranch(
    gitTabReady && !state?.goal && !state?.play ? (state?.cwd ?? null) : null,
    state?.gitBranch,
  );
  const [dismissedMerge, setDismissedMerge] = useState<string | null>(null);
  const mergeKey = merged ? JSON.stringify([state?.cwd, state?.sessionPath, merged.number]) : null;
  if (state && (gitSection === "pulls" || gitSection === "issues") && !state.gitHubRepoUrl)
    updatePanel({ gitSection: "changes" });
  // The preview or map opened some other way: Git steps back rather than waiting under them.
  if (gitOpen && (previewShown || mapShown)) updatePanel({ gitOpen: false });
  // The panel keeps the last tab it showed, so a closing map doesn't turn into the preview mid-slide.
  if (sideTab && sideTab !== lastTab) updatePanel({ lastTab: sideTab });
  const reopenTab = lastTab === "git" && !gitTabReady ? "app" : lastTab;
  // Mount the next panel's chrome before the first click, but don't query GitHub for a closed panel.
  const defaultTab = gitTabReady ? "git" : "app";
  const asideTab: SidePanelTab = previewTools ? (sideTab ?? reopenTab ?? defaultTab) : "git";
  const [shipHost, holdShip] = useShellHost("ship-host");
  const previewState =
    appPreview.phase === "starting"
      ? "starting"
      : appPreview.phase === "stopped"
        ? "stopped"
        : appPreview.status?.running
          ? "live"
          : appPreview.phase === "none"
            ? "none"
            : "off";
  const { setOpen: setPreviewOpen, hide: hidePreview, open: previewOpen } = appPreview;
  const { setOpen: setMapOpen, open: mapOpen } = featureMap;
  // Every open and close goes through here: only what changes is set (opening the preview starts it).
  const applySide = useCallback(
    (next: SidePanelOpen) => {
      if (next.preview !== previewOpen) setPreviewOpen(next.preview);
      if (next.map !== mapOpen) setMapOpen(next.map);
      updatePanel({ agentView: next.agentView, gitOpen: next.git });
    },
    [previewOpen, mapOpen, setPreviewOpen, setMapOpen, updatePanel],
  );
  const sideOpenRef = useRef(sideOpen);
  useLayoutEffect(() => {
    sideOpenRef.current = sideOpen;
  });
  const selectSideTab = useCallback(
    (tab: SidePanelTab) => applySide(openTab(sideOpenRef.current, tab)),
    [applySide],
  );
  const selectView = useCallback(
    (view: CodeView): void => {
      if (view === "agent" || view === "app" || view === "map") selectSideTab(view);
      else {
        updatePanel({ gitSection: view });
        selectSideTab("git");
      }
    },
    [selectSideTab, updatePanel],
  );
  const reviewTurn = useCallback(
    (runId: string) => {
      updatePanel({ pickedReview: runId });
      selectView("changes");
    },
    [selectView, updatePanel],
  );
  const shownConversation = state
    ? state.conversationId
    : (openingHead?.conversationId ?? (opening ? savedReplyConversation(items) : undefined));
  const turnReview = useMemo(() => {
    const turns = items.filter(
      (it) => it.kind === "turn_review" && it.turn.conversationId === shownConversation,
    );
    const found =
      turns.find((it) => it.kind === "turn_review" && it.turn.runId === pickedReview) ??
      turns[turns.length - 1];
    return found?.kind === "turn_review" ? found.turn : undefined;
  }, [items, shownConversation, pickedReview]);
  const mergedUrl =
    merged && state?.gitHubRepoUrl
      ? `${state.gitHubRepoUrl}/pull/${merged.number}`.toLowerCase()
      : null;
  // Match the project as well as the number, before a restored page finishes mounting.
  const mergedRow = useMemo(
    () =>
      mergedUrl
        ? visibleItems.find((it) => it.kind === "pr_card" && it.pr.url.toLowerCase() === mergedUrl)
        : undefined,
    [visibleItems, mergedUrl],
  );
  const returnTarget =
    merged &&
    !shownRunning &&
    mergeKey !== dismissedMerge &&
    !(gitShown && gitSection === "branches")
      ? merged.target
      : null;
  const branchActions = useMemo(() => {
    if (!returnTarget) return null;
    return (
      <div className="key-group branch-return" role="group" aria-label="Branch suggestion">
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          title={`Currently on ${state?.gitBranch}. Switch to ${returnTarget}…`}
          onClick={() => selectView("branches")}
        >
          <Icon name="branch" size={12} />
          <span className="trunc">Switch to {returnTarget}…</span>
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label="Dismiss branch suggestion"
          title="Dismiss branch suggestion"
          onClick={() => setDismissedMerge(mergeKey)}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    );
  }, [returnTarget, state?.gitBranch, selectView, mergeKey]);
  const toggleGit = useCallback(() => {
    updatePanel({ gitSection: "changes" });
    applySide(toggleTab(sideOpenRef.current, "git"));
  }, [applySide, updatePanel]);
  // The panel's own close key: focus goes back to the title row's key for the tab it showed.
  const closeSidePanel = useCallback(() => {
    const was = shownTab(sideOpenRef.current);
    applySide(closePanel(sideOpenRef.current));
    requestAnimationFrame(() => {
      const key =
        was === "git"
          ? document.querySelector<HTMLElement>(
              "#changes-key, .wtop .git-ship, .head-trail .git-ship",
            )
          : document.getElementById("side-panel-key");
      if (key) key.focus({ preventScroll: true });
      else focusComposer();
    });
  }, [applySide, focusComposer]);
  // Older preview pages still send a single element without a placement.
  const addPreviewNote = previewNotes.add;
  const pickIntoComposer = useCallback(
    (picked: PickedOnPage) => {
      if (picked.placement) {
        addPreviewNote(picked.url, picked.element, picked.placement);
        setPreviewPick(null);
      } else setPreviewPick(picked);
      // Over the chat, the panel steps back so the message box shows.
      if (shell.asideOverlay || expanded) hidePreview();
      requestAnimationFrame(() => focusComposer());
    },
    [shell.asideOverlay, expanded, hidePreview, focusComposer, setPreviewPick, addPreviewNote],
  );
  // The page Settings opened over, so leaving it goes back there.
  const settingsReturnView = useRef<EntryView>("home");
  // Bumped to reopen Settings on a page while it's already showing.
  const [settingsVisit, setSettingsVisit] = useState(0);
  const [phoneAppNew, setPhoneAppNew] = useState(() => !phoneAppSeen());
  const openSettings = (tab: SettingsTabId = "general"): void =>
    showScreen(() => {
      setSettingsTab(tab);
      if (needsProject) {
        if (entryView !== "settings") settingsReturnView.current = entryView;
        setEntryView("settings");
      } else setSettingsOpen(true);
    });
  const closeSettings = (): void =>
    showScreen(() => {
      if (needsProject) setEntryView(settingsReturnView.current);
      else setSettingsOpen(false);
      // Settings may have changed the folder or providers.
      setHomeRefreshSignal((n) => n + 1);
    });
  const gateSetup = (): boolean => {
    if (setup.ready) return true;
    // Take the user to the missing prerequisite: the folder first, then a provider.
    if (!setup.folderSet) {
      toast("Set a workspace folder first.", "warning");
      openSettings("general");
    } else {
      toast("Connect an AI provider first.", "warning");
      openSettings("providers");
    }
    return false;
  };
  // Opening a draft needs a folder, not a model. Check the provider on send.
  const draftReady = (): boolean => !setup.checked || setup.folderSet || gateSetup();
  // A fresh chat or video in the mode's own folder, as New session does for a project.
  const openFresh = (mode: "chat" | "motion"): void => {
    if (!draftReady()) return;
    const agent = mode === "chat" ? (state?.chatAgent ?? "general") : "general";
    setSwitchTo({ mode, keepPlayList: playOn && !homeKept });
    const lookup = ++folderLookup.current;
    void getSettings()
      .then(async (settings) => {
        // A late folder lookup must not start a selection after a newer click.
        if (lookup !== folderLookup.current) return;
        const root = settings?.projectsRoot.trim() ?? "";
        if (!root) throw new Error("set a workspace folder in Settings first");
        const cwd = mode === "motion" ? motionWorkspacePath(root) : chatWorkspacePath(root);
        await selectWorkspace(mode, cwd, undefined, agent);
        showScreen(() => {
          setWorkspaceMode(mode);
          setShowPicker(false);
          setPickerFor(null);
          setSettingsOpen(false);
          resetForChosenProject();
          // Its own list (and rail key and name) while it loads, not the one it left.
          setLoadingView(mode);
        });
      })
      .catch((e: unknown) => {
        if (isSupersededSelection(e)) return;
        setSwitchTo(null);
        toast(
          `Couldn't start a new ${mode === "motion" ? "video" : "chat"}: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        );
      });
  };
  // Play: open a channel's captain or one of its coders here.
  const [playError, setPlayError] = useState<string | null>(null);
  // The Play thread being opened: while the switch clears the session state, its cached
  // rows keep the thread's layout (a channel's faces) instead of flashing as plain bubbles.
  const playOpeningRef = useRef<{
    cwd: string;
    sessionPath: string | null;
    playAt?: { channelId: string; project: string | null };
  } | null>(null);
  // The + key's New channel dialog.
  // The rail's Play key lights at once while Play opens; Play itself comes in once it's ready.
  const playAtSeqRef = useRef(0);
  useEffect(() => {
    if (playOn) setPlayOpening(null);
  }, [playOn]);
  const openPlayAt = (
    cwd: string,
    sessionPath: string | undefined,
    playAt?: { channelId: string; project: string | null },
    navigating = false,
  ): Promise<void> => {
    const seq = ++playAtSeqRef.current;
    leavingPlayRef.current = false;
    playOpeningRef.current = {
      cwd,
      sessionPath: sessionPath ?? null,
      ...(playAt ? { playAt } : {}),
    };
    // Its chat is read alongside the switch, so Play comes in once, with its rows
    // already in place, instead of over the old session and then again empty.
    const preview = sessionPath
      ? prefetchPreview(sessionPath, cwd, true).then((p) => p?.history ?? null)
      : Promise.resolve<HistoryEntry[] | null>(null);
    return selectWorkspace("code", cwd, sessionPath)
      .then(async () => {
        const history = await Promise.race([
          preview,
          new Promise<null>((resolve) =>
            window.setTimeout(() => resolve(null), PLAY_PREVIEW_WAIT_MS),
          ),
        ]);
        if (seq !== playAtSeqRef.current) return;
        showScreen(() => {
          setPlayOn(true);
          setPlayPage(null);
          setPlayError(null);
          setWorkspaceMode("code");
          setShowPicker(false);
          setPickerFor(null);
          setSettingsOpen(false);
          resetForChosenProject(
            sessionPath,
            history ? { preview: itemsFromHistory(history, [], null) } : {},
          );
          if (history) trackPreview(history, null);
          if (history?.length === 0) setOpeningEmpty(true);
        });
      })
      .catch((e: unknown) => {
        if (navigating) throw e;
        if (!isSupersededSelection(e)) enterPlay(e);
        // Another session was opened instead of Play.
        else if (seq === playAtSeqRef.current) setPlayOpening(null);
      });
  };
  /** Into Play without a thread: says why it couldn't open one. */
  const enterPlay = (error: unknown): void =>
    showScreen(() => {
      setPlayOn(true);
      setPlayError(error instanceof Error ? error.message : String(error));
      setSettingsOpen(false);
      setShowPicker(false);
      setPickerFor(null);
      if (needsProject) setEntryView("play");
    });
  /** Show Play's own page (in place of a thread) in this window. */
  const showPlayPage = (page: { kind: "none" } | { kind: "channel"; id: string }): void =>
    showScreen(() => {
      setPlayOn(true);
      setPlayPage(page);
      setPlayError(null);
      setSettingsOpen(false);
      setShowPicker(false);
      setPickerFor(null);
      if (needsProject) setEntryView("play");
    });
  /** Open a channel's captain, or its page while it has no projects or they're being read. */
  const openPlayChannel = (channel: PlayChannelState): void => {
    rememberPlayChannel(channel.id);
    if (channel.folders.length === 0 || channel.reading.length > 0)
      showPlayPage({ kind: "channel", id: channel.id });
    else void openPlayAt(channel.dir, channel.leadSessionPath);
  };
  /** Open a project's coder session; one still opening shows its channel instead. */
  const openPlayCoder = (channel: PlayChannelState, coder: PlayCoderState): void => {
    rememberPlayChannel(channel.id);
    if (coder.sessionPath)
      void openPlayAt(coder.project, coder.sessionPath, {
        channelId: channel.id,
        project: coder.project,
      });
    else openPlayChannel(channel);
  };
  /** A to-do's View: its question here, or in the session asking it, once that has loaded. */
  const viewPlayRequest = (request: PlayRequest): void => {
    const here =
      playThread !== null &&
      playThread.channel.id === request.channelId &&
      (request.project === null
        ? playThread.kind === "channel"
        : playThread.kind === "coder" &&
          request.sessionPath !== null &&
          playThread.sessionPath === request.sessionPath);
    if (here) {
      jumpToAsk(request.askId);
      return;
    }
    const channel = play.state?.channels.find((c) => c.id === request.channelId);
    if (!channel) {
      openPlay();
      return;
    }
    pendingAskJumpRef.current = { id: request.askId, at: Date.now() };
    if (request.project !== null && request.sessionPath) {
      rememberPlayChannel(channel.id);
      void openPlayAt(request.project, request.sessionPath, {
        channelId: channel.id,
        project: request.project,
      });
    } else openPlayChannel(channel);
  };
  /** Play's rail key: the channel you were last in, else the newest, else no channels yet. */
  const openPlay = (): void => {
    if (!needsProject && playOn && playThread !== null) return;
    landInPlay();
  };
  /** Into the channel you were last in, else the newest, else no channels yet, even from a thread. */
  const landInPlay = (): void => {
    // The screen stays as it is until Play can show its channel, its page or why it can't.
    leavingPlayRef.current = false;
    if (!playOn) setPlayOpening(homeKept ? "from-home" : "other");
    void getPlayState()
      .then((loaded) => {
        play.setState(loaded);
        const channel = lastPlayChannel(loaded.channels);
        if (channel) openPlayChannel(channel);
        else showPlayPage({ kind: "none" });
      })
      .catch(enterPlay);
  };
  const startMode = (mode: StartMode, project: string | null = null): void => {
    setHomeBrowsing(false);
    // A project's own list (sidebar "All sessions") always opens it.
    if (project === null) {
      // A Play session is Play's, so Code's key never "returns" to it.
      const ownMode: StartMode = state?.goal ? "goal" : state?.play ? "play" : workspaceMode;
      const start = railStart(mode, { ownMode, needsProject });
      const startAsUsual = (): void => {
        if (start === "fresh") {
          if (mode === "chat" || mode === "motion") openFresh(mode);
        } else if (start === "goals") showGoals();
        else if (start === "play") openPlay();
        else showCodeHome();
      };
      if (start === "return") {
        showScreen(() => {
          setShowPicker(false);
          setPickerFor(null);
          setSettingsOpen(false);
        });
      } else if (!reopenLast(mode, startAsUsual)) startAsUsual();
      return;
    }
    if (!gateSetup()) return;
    showScreen(() => {
      setPickerProject(project);
      setPickerNonce((n) => n + 1);
      setSettingsOpen(false);
      if (needsProject) {
        setWorkspaceMode("code");
        setEntryView("projects");
      } else {
        setPickerFor("code");
        setShowPicker(true);
      }
    });
  };
  const listedSessions = useMemo(
    () => [
      ...sidebarData.projects.flatMap((p) => p.sessions),
      ...modeList.rows.map((r) => r.session),
    ],
    [sidebarData.projects, modeList.rows],
  );
  const resolveSession = useCallback(
    (mode: StartMode, last: LastModeSession) => {
      // A compaction may have moved it to a new file since.
      const isLast = (path: string | null): boolean =>
        path !== null && continuesSession(last.sessionPath, path);
      const elsewhere = sidebarData.windows.some(
        (w) => w.label !== windowLabel && isLast(w.sessionPath),
      );
      if (elsewhere) return null;
      // Its row as the sidebar has it: a session still working in the background
      // must open as working (its row stays "Working", its chat comes fresh).
      const listed = listedSessions.find(
        (s) =>
          isLast(s.path) || (!!last.conversationId && s.conversationId === last.conversationId),
      );
      if (listed?.windowLabel && listed.windowLabel !== windowLabel) return null;
      // The sidebar lists one mode at a time: from another, only this says it's working.
      const held = sidebarData.background.find((b) => isLast(b.sessionPath));
      const session: SidebarSession = {
        key: listed?.key ?? last.sessionPath,
        conversationId: listed?.conversationId ?? last.conversationId,
        readout: listed?.readout,
        title: listed?.title || last.title,
        sessionLabel: listed?.sessionLabel ?? last.sessionLabel,
        activeMs: listed?.activeMs,
        path: latestFile(listed?.path ?? held?.sessionPath ?? last.sessionPath, continued),
        status: listed?.status ?? (held ? bgStatus(held) : "ok"),
        windowLabel: null,
        here: false,
        mode: last.mode,
        when: "",
        chatAgent: last.chatAgent,
        ...(mode === "goal" ? { goal: true } : {}),
      };
      const project: SidebarProject = {
        name: "",
        path: last.cwd,
        sessions: [session],
        busy: false,
      };
      if (!session.path || hiddenSessions.has(sessionKey(session.path))) return null;
      return { session, project };
    },
    [continued, hiddenSessions, listedSessions, sidebarData.windows, sidebarData.background],
  );
  const reopenLast = (mode: StartMode, fallback: () => void): boolean => {
    const last = lastSessions.current[mode];
    if (!last) return false;
    const route = resolveSession(mode, last);
    if (!route) return false;
    const { session, project } = route;
    if (mode !== "play") setSwitchTo({ mode, keepPlayList: playOn && !homeKept });
    // Marked opening like a sidebar click: its row stays as it is (lit, and
    // "Working" if it works) until the window reports it.
    void openAndHighlight(session, project).catch((e: unknown) => {
      if (isSupersededSelection(e)) return;
      setSwitchTo(null);
      // Gone since (deleted or moved): forget it and start as usual.
      if (lastSessions.current[mode] === last) delete lastSessions.current[mode];
      fallback();
    });
    return true;
  };
  const showHome = (): void => {
    shell.closePeek();
    if (homeKept && !startingMode) {
      setSettingsOpen(false);
      return;
    }
    folderLookup.current++;
    setHomeBrowsing(false);
    setPlayOpening(null);
    setSettingsOpen(false);
    setSideQuery("");
    setSwitchTo({ mode: "home", keepPlayList: false });
  };
  const { showDashboard } = useStableProps({
    showDashboard: () => {
      leavingPlayRef.current = playOn;
      showScreen(() => {
        setSettingsOpen(false);
        setPickerProject(null);
        if (needsProject) setEntryView("home");
        else {
          setPickerFor("home");
          setShowPicker(true);
        }
      });
    },
  });
  // Code's start page (Open a project and recent projects), with the
  // projects in the sidebar; over an open chat or goal it's an overlay.
  const showCodeHome = (): void =>
    showScreen(() => {
      setHomeBrowsing(false);
      setSettingsOpen(false);
      setPickerProject(null);
      if (needsProject) {
        setWorkspaceMode("code");
        setEntryView("code-home");
      } else {
        setPickerFor("code");
        setShowPicker(true);
      }
    });
  const showGoals = (): void => {
    showScreen(() => {
      setHomeBrowsing(false);
      setPickerProject(null);
      setPickerNonce((n) => n + 1);
      setSettingsOpen(false);
      if (needsProject) {
        setWorkspaceMode("code");
        setEntryView("goals");
      } else {
        setPickerFor("goal");
        setShowPicker(true);
      }
    });
  };
  const goNewSession = (): void => {
    if (needsProject) {
      showCodeHome();
      return;
    }
    showScreen(() => {
      setShowPicker(false);
      setSettingsOpen(false);
    });
    // Both New buttons start from the last pick in the project, even from an older session.
    const freshCode = workspaceMode === "code" && !state?.goal && !playOn && items.length > 0;
    if ((selfBusy || freshCode) && state?.cwd) {
      const cwd = state.cwd;
      void selectWorkspace(workspaceMode, cwd, undefined, state.chatAgent ?? "general")
        .then(() => onProjectChosen())
        .catch((e: unknown) => {
          if (isSupersededSelection(e)) return;
          // Rust has already retired the old session. Reconnect or show its retry screen.
          onProjectChosen();
          toast(
            `Couldn't start a new session: ${e instanceof Error ? e.message : String(e)}`,
            "error",
          );
        });
      return;
    }
    if (items.length > 0) void startNewSession();
  };
  const openAndHighlight = (session: SidebarSession, project: SidebarProject): Promise<void> => {
    folderLookup.current++;
    playAtSeqRef.current++;
    const opened = openHere(session, project);
    setPendingOpen({ session, projectPath: project.path, opened });
    return opened;
  };
  const openHere = async (session: SidebarSession, project: SidebarProject): Promise<void> => {
    if (await openAtOnce(session, project)) return;
    let sessionPath = session.path ?? undefined;
    if (sessionPath && session.source && session.source !== "ggcoder") {
      const imported = await importTranscript(sessionPath, project.path);
      if (!imported.ok) throw new Error(imported.error);
      sessionPath = imported.sessionPath;
    }
    const mode: WorkspaceMode =
      session.mode === "chat" ? "chat" : session.mode === "motion" ? "motion" : "code";
    await selectWorkspace(mode, project.path, sessionPath, session.chatAgent ?? "general");
    if (mode === "code") void refreshShipStatus(project.path);
    showScreen(() => {
      setWorkspaceMode(mode);
      setShowPicker(false);
      setSettingsOpen(false);
      // A session still working in the background has moved on since this
      // window last showed it: its remembered copy would paint, then shift.
      const working = isWorking(session.status);
      resetForChosenProject(working ? undefined : sessionPath, {
        head: openingHeadOf(session, project),
      });
      setLoadingView(sessionView(session));
    });
  };
  /**
   * Open a saved session with its chat on screen at once: a preview read ahead
   * of the click, or this window's own copy of a finished session; else the
   * skeleton until the preview lands. The session itself opens behind it and
   * then loads as usual. False when it can't (a goal, an imported transcript):
   * the caller opens it the usual way.
   */
  const openAtOnce = async (session: SidebarSession, project: SidebarProject): Promise<boolean> => {
    const sessionPath = session.path;
    if (
      !sessionPath ||
      session.goal ||
      (session.source !== undefined && session.source !== "ggcoder")
    )
      return false;
    const mode: WorkspaceMode =
      session.mode === "chat" ? "chat" : session.mode === "motion" ? "motion" : "code";
    const working = isWorking(session.status);
    const id = ++switchSeqRef.current;
    switchingRef.current = id;
    const load = (): void => {
      if (switchingRef.current !== id) return;
      switchingRef.current = null;
      deferredLoadRef.current = null;
      setHydrateNonce((n) => n + 1);
    };
    // Start selecting immediately. A warm session can paint with the row highlight.
    const selecting = selectWorkspace(
      mode,
      project.path,
      sessionPath,
      session.chatAgent ?? "general",
    );
    selecting.catch(() => {});
    pendingPreview.current = null;
    // Start the read during the click highlight, not a frame afterwards.
    const cached = working ? undefined : transcriptCache.recall(sessionPath, session.activeMs);
    const read = cached ? null : prefetchPreview(sessionPath, project.path, working);
    if (read && !readyPreview(sessionPath, working)) {
      // Give a cold preview the click frame, never hold the old session for a missing readout.
      readyRef.current = false;
      setAwaitingPreview(true);
      await Promise.race([
        read,
        selecting.catch(() => null),
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      ]);
    }
    if (switchingRef.current === id) {
      // A working session has moved on since this window showed it: only a fresh preview will do.
      const ahead = readyPreview(sessionPath, working);
      const line = previewWorkingLine(ahead?.progress);
      const fresh = ahead && itemsFromHistory(ahead.history, [], line?.startedAt ?? null);
      const shown = fresh && cached ? keepShownRows(fresh, cached) : (fresh ?? cached);
      showScreen(() => {
        setWorkspaceMode(mode);
        setShowPicker(false);
        setSettingsOpen(false);
        resetForChosenProject(sessionPath, {
          preview: shown ?? [],
          readout: ahead?.readout,
          deferLoad: true,
          head: openingHeadOf(session, project, ahead),
        });
        if (ahead) trackPreview(ahead.history, line);
        if (ahead?.history.length === 0) setOpeningEmpty(true);
        if (!shown) cachedViewRef.current = false;
        setLoadingView(sessionView(session));
      });
      if (!shown && read) showPendingPreview(read);
    }
    try {
      await selecting;
    } catch (e) {
      if (switchingRef.current === id) {
        pendingPreview.current = null;
        if (deferredLoadRef.current?.home) {
          // Opened from a start screen: there's no earlier session to load, so back to it.
          switchingRef.current = null;
          deferredLoadRef.current = null;
          showScreen(() => setNeedsProject(true));
          throw e;
        }
      }
      // Still on the session it had (or a newer click's): load what's there.
      load();
      throw e;
    }
    // The ship key's read starts with the session's own load, not after it.
    if (mode === "code" && switchingRef.current === id) void refreshShipStatus(project.path);
    load();
    return true;
  };
  // A project's + in the sidebar: a fresh session there right away, not its list.
  const newSessionIn = (cwd: string): void => {
    if (!draftReady()) return;
    const alreadyFresh =
      !needsProject &&
      workspaceMode === "code" &&
      !state?.goal &&
      state?.cwd === cwd &&
      items.length === 0 &&
      !selfBusy;
    if (alreadyFresh) {
      showScreen(() => {
        setShowPicker(false);
        setSettingsOpen(false);
      });
      return;
    }
    void selectWorkspace("code", cwd, undefined, "general")
      .then(() =>
        showScreen(() => {
          setWorkspaceMode("code");
          setShowPicker(false);
          setSettingsOpen(false);
          resetForChosenProject(undefined, { head: { cwd, sessionPath: null, title: null } });
          setLoadingView("code");
        }),
      )
      .catch((e: unknown) => {
        if (isSupersededSelection(e)) return;
        toast(
          `Couldn't start a new session: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        );
      });
  };
  // Code starts from a folder on disk: the folder picker, then a fresh session there.
  const openProjectFolder = (): void => {
    if (!draftReady()) return;
    void open({ directory: true, multiple: false, title: "Open a project" })
      .then((picked) => {
        if (typeof picked !== "string") return;
        // Removed from the sidebar earlier? Opening it again brings it back.
        void setProjectHidden(picked, false).catch(() => {});
        newSessionIn(picked);
      })
      .catch((e: unknown) =>
        toast(
          `Couldn't open the folder picker: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        ),
      );
  };
  // "Pick up where you left off": the project's newest session, opened as a
  // sidebar click would (its own window if it's open in one).
  const resumeLatest = (project: SidebarProject): void => {
    void listSessionPage(project.path, { limit: 1 })
      .then(({ sessions: [latest] }) => {
        if (!latest) {
          sidebarData.reload();
          toast(`No saved sessions to resume in ${project.name}.`);
          return;
        }
        const listed = project.sessions.find((s) => s.path === latest.path);
        onSidebarSession(
          listed ?? {
            key: latest.path,
            conversationId: latest.conversationId,
            title: latest.preview,
            sessionLabel: latest.sessionLabel,
            path: latest.path,
            status: "ok",
            windowLabel: null,
            here: false,
            mode: "code",
            when: latest.lastActiveDisplay,
            source: latest.source,
            chatAgent: latest.chatAgent,
          },
          project,
        );
      })
      .catch((e: unknown) =>
        toast(
          `Couldn't open ${project.name}: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        ),
      );
  };
  const onSidebarSession = (session: SidebarSession, project: SidebarProject): void => {
    shell.closePeek();
    const route = routeSessionClick(session, windowLabel);
    const fail = (verb: string) => (e: unknown) => {
      // Clicked another session before this one opened: that one wins, no error.
      if (isSupersededSelection(e)) return;
      toast(`Couldn't ${verb}: ${e instanceof Error ? e.message : String(e)}`, "error");
    };
    if (route.kind === "focus") {
      void focusWindow(route.label).catch(fail("switch to that window"));
    } else if (route.kind === "stay") {
      showScreen(() => {
        setShowPicker(false);
        setSettingsOpen(false);
      });
    } else {
      // Opened over a Play channel (from Home's list): Play goes in the same
      // update the session lands in, so it never shows in Play's look.
      leavingPlayRef.current = playOn;
      // The row lights up now, not when the agent has the session ready.
      void openAndHighlight(session, project).catch((e: unknown) => {
        if (!isSupersededSelection(e)) {
          leavingPlayRef.current = false;
          setSwitchTo(null);
        }
        fail("open that session")(e);
      });
    }
  };
  useEffect(() => {
    if (pendingOpen && pendingOpenLanded(sidebarData.projects, modeList.rows, pendingOpen))
      setPendingOpen(null);
  }, [pendingOpen, sidebarData.projects, modeList.rows]);
  const marks = useSessionMarks();
  // Deleted here: hidden from every list at once, not when the lists next load.
  useEffect(() => {
    setHiddenSessions((hidden) =>
      pruneHidden(hidden, {
        projects: [sidebarData.projects, sidebarData.homeProjects],
        rows: [modeList.rows, modeList.homeRows],
      }),
    );
  }, [sidebarData.projects, sidebarData.homeProjects, modeList.rows, modeList.homeRows]);
  const sideProjects = useMemo(
    () =>
      hideSessions(
        withPendingOpen(withParkedNew(sidebarData.projects, parkedNew, marks), pendingOpen),
        hiddenSessions,
      ),
    [sidebarData.projects, parkedNew, pendingOpen, marks, hiddenSessions],
  );
  const sideModeList = useMemo(
    () => ({
      loading: modeList.loading,
      error: modeList.error,
      rows: hideRows(withPendingOpenRows(modeList.rows, pendingOpen), hiddenSessions),
    }),
    [modeList.rows, modeList.loading, modeList.error, pendingOpen, hiddenSessions],
  );
  const unreadSnapshot = useUnreadSnapshot();
  const unreadViews = useMemo(
    () =>
      railUnread(
        unreadSnapshot,
        sidebarData.projects.flatMap((p) => p.sessions),
      ),
    [unreadSnapshot, sidebarData.projects],
  );
  // The Play thread this window shows, its sidebar, and the skin its rows draw in.
  const playThread = currentPlayThread(play.state, state, playOpeningRef.current);
  const playShown = playOn && !needsProject;
  const replyConversation =
    !playOn && !state?.play && (previewNow || (opening && !goalHeader))
      ? shownConversation
      : undefined;
  // The window report can lag behind the session that is already live.
  const replyPending =
    !replyConversation ||
    !hydrated ||
    !state ||
    (!!pendingOpen && pendingOpen.session.conversationId !== state.conversationId);
  const playChannel = playThread?.kind === "channel" ? playThread.channel : null;
  usePlayUnreadTracking(
    play.state?.channels,
    playShown && windowFocused && playChannel ? playChannel.id : null,
  );
  const playThreadChannel = playThread?.channel ?? null;
  const playChannels = play.state?.channels;
  const playCoderProject = playThread?.kind === "coder" ? playThread.project : null;
  // A reply's Open work link: openPlayAt is rebuilt every render, the skin isn't.
  const openPlayWorkRef = useRef<(project: string, sessionPath: string) => void>(() => {});
  openPlayWorkRef.current = (project, sessionPath) => {
    if (!playThreadChannel) return;
    void openPlayAt(project, sessionPath, { channelId: playThreadChannel.id, project });
  };
  const playSkin = useMemo<PlaySkin | null>(() => {
    if (!playShown) return null;
    const lead = playThreadChannel?.lead ?? null;
    const coders = playThreadChannel?.folders ?? [];
    return {
      // Your bubbles take the captain's tint in a channel, grey with a coder (its face is ink).
      tint: playCoderProject ? "grey" : (lead?.critter.tint ?? "grey"),
      agent: playCoderProject
        ? {
            name: projectFolderName(playCoderProject),
            critter: coderCritter(playChannels, playThreadChannel, playCoderProject),
          }
        : { name: lead?.name ?? "Play", critter: lead?.critter ?? LEAD_CRITTER },
      faces: Object.fromEntries([
        ...(lead ? [[lead.name, lead.critter] as const] : []),
        ...coders.map(
          (f) => [projectFolderName(f), coderCritter(playChannels, playThreadChannel, f)] as const,
        ),
      ]),
      channel: playCoderProject === null && playThreadChannel !== null,
      onOpenCoder: (project, sessionPath) => openPlayWorkRef.current(project, sessionPath),
    };
  }, [playShown, playThreadChannel, playCoderProject, playChannels]);
  // In Play, a turn's tool calls stay out of the chat (the working line shows them); its words stay.
  const playHidden = useMemo(
    () => (playShown ? playHiddenSteps(items) : NO_PLAY_HIDDEN),
    [playShown, items],
  );
  // In Play, a row by the same author as the row above skips the face and name (openbot's runs).
  const playRuns = useMemo(
    () => (playShown ? playRunIds(items.filter((it) => !playHidden.has(it.id))) : NO_PLAY_RUNS),
    [playShown, items, playHidden],
  );
  // A window that reopens on a channel's captain is in Play.
  const leadCwd = Boolean(
    state?.cwd && /[\\/]\.gg[\\/]play[\\/]channels[\\/][^\\/]+$/.test(state.cwd),
  );
  useEffect(() => {
    if (leadCwd) setPlayOn(true);
  }, [leadCwd]);
  const pageChannel =
    playPage?.kind === "channel"
      ? (play.state?.channels.find((c) => c.id === playPage.id) ?? null)
      : null;
  const pageReady =
    pageChannel !== null && pageChannel.folders.length > 0 && pageChannel.reading.length === 0;
  // Play's Space pane: the open channel's projects, memory and approvals, in the slot Code gives its Feature map.
  const [playPaneOpen, setPlayPaneOpen] = useState(false);
  const [playPaneWidth, setPlayPaneWidth] = useState<number | null>(null);
  const paneChannel = playThreadChannel ?? pageChannel;
  const playPaneShown = playShown && playPaneOpen && paneChannel !== null && !settingsOpen;
  if (expanded && !opening && (shell.asideOverlay || !(playShown ? playPaneShown : sideTab)))
    updatePanel({ expanded: false });
  const onExpand = shell.asideOverlay ? undefined : () => updatePanel({ expanded: !expanded });
  const closePlayPane = useCallback(() => {
    setPlayPaneOpen(false);
    requestAnimationFrame(() =>
      document.getElementById("play-projects-key")?.focus({ preventScroll: true }),
    );
  }, []);
  // A channel whose projects were read on screen gets a finished moment (the bar
  // flashes, the captain beams, a chime) before it opens; one opened ready goes straight in.
  const sawReading = useRef<string | null>(null);
  useEffect(() => {
    if (pageChannel && pageChannel.reading.length > 0) sawReading.current = pageChannel.id;
  });
  const [playCelebrating, setPlayCelebrating] = useState<string | null>(null);
  const celebrateTimer = useRef<number | null>(null);
  const enterReadyChannel = (channel: PlayChannelState): void => {
    if (celebrateTimer.current !== null) window.clearTimeout(celebrateTimer.current);
    celebrateTimer.current = null;
    setPlayCelebrating(null);
    void openPlayAt(channel.dir, channel.leadSessionPath);
  };
  useEffect(() => {
    if (!pageReady || !pageChannel) return;
    if (sawReading.current !== pageChannel.id) {
      void openPlayAt(pageChannel.dir, pageChannel.leadSessionPath);
      return;
    }
    sawReading.current = null;
    setPlayCelebrating(pageChannel.id);
    playSound("done");
    const channel = pageChannel;
    celebrateTimer.current = window.setTimeout(
      () => enterReadyChannel(channel),
      prefersReducedMotion() ? 1400 : 2600,
    );
    return () => {
      if (celebrateTimer.current !== null) window.clearTimeout(celebrateTimer.current);
      celebrateTimer.current = null;
      setPlayCelebrating(null);
    };
    // Fires once, when the last project is described; openPlayAt is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageReady, pageChannel?.id]);
  const pickPlayProjects = async (): Promise<string[]> => {
    const picked = await open({ directory: true, multiple: true, title: "Add projects" });
    return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
  };
  const addPlayProjects = async (id: string): Promise<void> => {
    for (const path of await pickPlayProjects()) await addPlayFolder(id, path);
    play.refresh();
  };
  const playPageEl =
    playPage?.kind === "none" ? (
      <div className="play-page">
        <PlayView
          error={playError}
          onRetry={openPlay}
          onNewChannel={() => setNewDialog("channel")}
        />
      </div>
    ) : pageChannel && (!pageReady || playCelebrating === pageChannel.id) ? (
      <PlayChannelEmpty
        channel={pageChannel}
        done={playCelebrating === pageChannel.id}
        onOpen={() => enterReadyChannel(pageChannel)}
        onAddProjects={() =>
          void addPlayProjects(pageChannel.id).catch((e: unknown) =>
            toast(`Couldn't add them: ${e instanceof Error ? e.message : String(e)}`, "error"),
          )
        }
      />
    ) : null;
  const sidebarFooter = useMemo(
    () =>
      appUpdate.version && (appUpdate.phase === "available" || appUpdate.phase === "installing") ? (
        <SidebarUpdate appUpdate={appUpdate} />
      ) : undefined,
    [appUpdate],
  );
  const currentRequest = useRef<string | null>(null);
  const [draftVisit, setDraftVisit] = useState<SessionVisit | null>(null);
  const { visitNextRequest, returnToDraft } = useStableProps({
    visitNextRequest: () => {
      const requests = waitingRequests(
        sidebarData.windows,
        sidebarData.background,
        play.state?.requests ?? [],
        windowLabel,
      );
      const row = nextRequest(requests, currentRequest.current);
      if (!row) return toast("All caught up");
      currentRequest.current = row.key;
      if (row.window && row.window !== windowLabel) {
        void focusWindow(row.window).catch(() => toast("That window is no longer open.", "error"));
        return;
      }
      if (row.path !== state?.sessionPath && !draftVisit && savedVisit)
        setDraftVisit(navigation.visits[navigation.cursor] ?? null);
      if (row.play) viewPlayRequest(row.play);
      else if (row.route) {
        onSidebarSession(row.route.session, row.route.project);
        if (row.route.session.here && openQuestion?.kind === "ask")
          jumpToAsk(openQuestion.prompt.id);
      }
    },
    returnToDraft:
      draftVisit && state?.sessionPath !== draftVisit.sessionPath
        ? () => {
            const route = resolveSession(draftVisit.view, draftVisit);
            if (!route) return toast("That draft is no longer available here.", "error");
            if (draftVisit.view === "play")
              void openPlayAt(
                route.project.path,
                route.session.path!,
                draftVisit.playAt ?? undefined,
                true,
              ).catch(() => toast("Couldn't return to Play.", "error"));
            else onSidebarSession(route.session, route.project);
          }
        : undefined,
  });
  useEffect(() => {
    if (draftVisit && state?.sessionPath === draftVisit.sessionPath && sessionOpen)
      setDraftVisit(null);
  }, [draftVisit, state?.sessionPath, sessionOpen]);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        !event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.key !== "U" ||
        document.querySelector('[role="dialog"]') ||
        (event.target instanceof Element &&
          event.target.closest('input, textarea, [contenteditable="true"]'))
      )
        return;
      event.preventDefault();
      visitNextRequest();
    };
    window.addEventListener("keydown", jump);
    return () => window.removeEventListener("keydown", jump);
  }, [visitNextRequest]);
  const sidebarHeader = useMemo(
    () =>
      returnToDraft && (
        <button type="button" className="side-row" onClick={returnToDraft}>
          Return to draft
        </button>
      ),
    [returnToDraft],
  );
  const playSide = (
    <PlaySidebar
      state={play.state}
      header={sidebarHeader}
      footer={sidebarFooter}
      current={
        playPage?.kind === "channel"
          ? { kind: "channel", id: playPage.id }
          : playPlaceOf(playThread)
      }
      onChannel={openPlayChannel}
      onCoder={openPlayCoder}
      onUpdateChannel={async (id, input) => {
        await updatePlayChannel(id, input);
        play.refresh();
      }}
      onOpenProjects={(channel) => {
        openPlayChannel(channel);
        setPlayPaneOpen(true);
      }}
      onRemoveChannel={async (id) => {
        const here =
          (playThread !== null && playThread.channel.id === id) ||
          (playPage?.kind === "channel" && playPage.id === id);
        await removePlayChannel(id);
        setNavigation((h) => forgetVisits(h, (v) => v.playAt?.channelId === id));
        // openPlay would stay put: this render's thread is still the removed channel's.
        if (here) landInPlay();
        else play.refresh();
      }}
      loadError={play.error}
      onRetry={play.refresh}
    />
  );
  const kenError =
    currentError?.kind === "error" &&
    (currentError.scope === "ken_error" || currentError.scope === "autopilot_error");
  const errorPicker = useStableProps<React.ComponentProps<typeof ModelSelect>>({
    models,
    currentModel: (kenError ? state?.kenModel : undefined) ?? state?.model ?? "",
    onSelect: kenError ? onSelectKenModel : onSelectModel,
    disabled: selfBusy,
    title: kenError ? "Switch Ken's model" : "Switch model",
    label:
      currentError?.kind === "error" && currentError.reason === "usage_limit"
        ? "Switch provider"
        : "Choose model",
  });
  const railProps = useStableProps<IconRailProps>({
    unread: unreadViews,
    // The mode whose list the sidebar shows stays lit, an open session's too.
    current: startingMode
      ? startingMode
      : settingsShown
        ? "settings"
        : homeKept || (homeShown && homeBrowsing)
          ? "home"
          : playOn || playOpening
            ? "play"
            : homeShown
              ? "home"
              : needsProject && entryView === "code-home"
                ? "new"
                : sidebarView,
    onHome: showHome,
    newLabel: playOn ? NEW_LABEL.play : NEW_LABEL[sidebarView],
    onNewSession: () => {
      shell.closePeek();
      if (playOn) {
        setNewDialog("channel");
        return;
      }
      // The key starts one of the mode the sidebar shows, which can differ
      // from the open session's (a chat open under Code's start page).
      const own: SidebarView | null = needsProject ? null : state?.goal ? "goal" : workspaceMode;
      if (sidebarView === "goal") setNewDialog("goal");
      else if (sidebarView === own) goNewSession();
      else if (sidebarView === "code") showCodeHome();
      else openFresh(sidebarView);
    },
    onMode: (mode) => {
      folderLookup.current++;
      shell.closePeek();
      setHomeBrowsing(false);
      if (mode === "play") {
        openPlay();
        return;
      }
      setPlayOpening(null);
      leavingPlayRef.current = playOn;
      startMode(mode);
    },
    onWhatsNew: () => {
      shell.closePeek();
      void openWhatsNewWindow("calm").catch(() => {});
    },
    onSettings: () => {
      shell.closePeek();
      if (settingsShown) closeSettings();
      else openSettings();
    },
    phoneAppNew,
    onPhoneApp: () => {
      shell.closePeek();
      markPhoneAppSeen();
      setPhoneAppNew(false);
      if (settingsShown) setSettingsVisit((n) => n + 1);
      openSettings("remote");
    },
  });
  // Cmd/Ctrl+N starts something new in the sidebar's mode, as the New row does.
  const startNew = railProps.onNewSession;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== "n") return;
      e.preventDefault();
      if (!newDialog) startNew();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newDialog, startNew]);
  const [sessionDialog, setSessionDialog] = useState<
    | {
        kind: "rename" | "delete" | "delete-goal";
        /** The session file, or the goal's id. */
        path: string;
        title: string;
        /** It's this window's own session or goal. */
        here?: boolean;
      }
    | { kind: "delete-many"; sessions: readonly DeleteTarget[] }
    | null
  >(null);
  // Leave this window with no session open, on Home or the goals list.
  const leaveToEntry = (view: "home" | "goals"): void =>
    showScreen(() => {
      setHomeBrowsing(false);
      resetForChosenProject();
      setShowPicker(false);
      setSettingsOpen(false);
      if (view === "goals") setWorkspaceMode("code");
      setEntryView(view);
      setNeedsProject(true);
    });
  // Deleting this window's own session: release its file, then go Home. The
  // empty session that takes its place stays unlisted, so nothing replaces it.
  // On screen, the window goes on to the newest other session in the same
  // project (or chat or video list), else a new one there. Under Home or a
  // picker it stays put, with no session open.
  const leaveSession = async (deleting: ReadonlySet<string>): Promise<void> => {
    if (!state?.cwd) return;
    const cwd = state.cwd;
    const view = sessionModeOf({ goal: stateGoal, play: statePlay, mode: state.mode });
    const onScreen = !needsProject && !showPicker && !settingsOpen;
    if (onScreen && (view === "code" || view === "chat" || view === "motion")) {
      const rows: ModeRow[] =
        view === "code"
          ? sidebarData.projects.flatMap((project) =>
              project.sessions.map((session) => ({ session, project })),
            )
          : modeList.rows;
      const next = nextAfterDelete(rows, cwd, deleting);
      if (next) {
        await openHere(next.session, next.project);
        return;
      }
      await selectWorkspace(workspaceMode, cwd, undefined, state.chatAgent ?? "general");
      showScreen(() => {
        setShowPicker(false);
        setSettingsOpen(false);
        resetForChosenProject();
      });
      return;
    }
    await selectWorkspace(workspaceMode, cwd, undefined, state.chatAgent ?? "general");
    // Neither the deleted session nor the blank one in its place is the mode's to go back to.
    delete lastSessions.current[view];
    leaveToEntry("home");
  };
  const leaveDeletedGoal = (): void => leaveToEntry("goals");
  // Delete closes its dialog at once: the rows leave now, the files go after.
  // A delete that fails brings its rows back, and its toast says why.
  const deleteSessions = (targets: readonly DeleteTarget[]): void => {
    const keys = targets.map((t) => sessionKey(t.path));
    // A mode's key must not reopen a deleted session: it came back blank.
    for (const [mode, last] of Object.entries(lastSessions.current))
      if (last && keys.includes(sessionKey(last.sessionPath)))
        delete lastSessions.current[mode as StartMode];
    setHiddenSessions((hidden) => markHidden(hidden, keys, false));
    void sessionDialogs()
      .then(({ trashSessions }) => trashSessions(targets, () => leaveSession(new Set(keys))))
      .then(({ deleted, failed }) => {
        setHiddenSessions((hidden) =>
          markHidden(
            markHidden(hidden, deleted.map(sessionKey), true),
            failed.map((t) => sessionKey(t.path)),
            null,
          ),
        );
        if (deleted.length === 0) return;
        setLastHome((last) =>
          last && "path" in last && deleted.some((path) => continuesSession(last.path, path))
            ? null
            : last,
        );
        setNavigation((h) =>
          forgetVisits(h, (v) => deleted.some((path) => continuesSession(v.sessionPath, path))),
        );
        for (const path of deleted) {
          transcriptCache.remember(path, []);
          places.save({ path }, null);
        }
        setView((v) => ({ ...v, parked: transcriptCache.parked() }));
        // Leaving one parked it as an unsent row; the file is gone now, so is the row.
        setParkedNew((p) => deleted.reduce(withoutParked, p));
        setHomeRefreshSignal((n) => n + 1);
      });
  };
  // The same creation dialogs work over a fresh window, a picker or a live session.
  const closeNewDialog = (): void => setNewDialog(null);
  const newDialogEl =
    newDialog === "goal" ? (
      <Suspense fallback={null}>
        <GoalSetup
          onClose={closeNewDialog}
          onChosen={() =>
            showScreen(() => {
              closeNewDialog();
              setHomeRefreshSignal((n) => n + 1);
              setWorkspaceMode("code");
              setSettingsOpen(false);
              setShowPicker(false);
              setPickerFor(null);
              resetForChosenProject();
              setLoadingView("goal");
            })
          }
        />
      </Suspense>
    ) : newDialog === "channel" ? (
      <PlayChannelNew
        onPickProjects={pickPlayProjects}
        onCancel={closeNewDialog}
        onCreated={(channel, skipped) => {
          closeNewDialog();
          if (skipped.length > 0) toast(`Couldn't add ${skipped.join("; ")}`, "error");
          play.refresh();
          rememberPlayChannel(channel.id);
          showPlayPage({ kind: "channel", id: channel.id });
        }}
      />
    ) : newDialog === "project" ? (
      <NewProjectModal
        onClose={closeNewDialog}
        onCreated={(cwd) => {
          closeNewDialog();
          setHomeRefreshSignal((n) => n + 1);
          newSessionIn(cwd);
        }}
      />
    ) : null;
  const dialogContent =
    sessionDialog === null ? null : sessionDialog.kind === "delete-many" ? (
      <DeleteSessionsModal
        sessions={sessionDialog.sessions}
        onClose={() => setSessionDialog(null)}
        onConfirm={deleteSessions}
      />
    ) : sessionDialog.kind === "delete-goal" ? (
      <DeleteGoalModal
        id={sessionDialog.path}
        name={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onDone={() => {
          setNavigation((h) => forgetVisits(h, (v) => v.goalId === sessionDialog.path));
          if (sessionDialog.here) leaveDeletedGoal();
          setHomeRefreshSignal((n) => n + 1);
        }}
      />
    ) : sessionDialog.kind === "rename" ? (
      <RenameSessionModal
        path={sessionDialog.path}
        title={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onDone={(title) => {
          const path = sessionKey(sessionDialog.path);
          forgetPreview(sessionDialog.path);
          setState((s) =>
            s?.sessionPath && sessionKey(s.sessionPath) === path
              ? { ...s, sessionTitle: title, sessionLabel: title }
              : s,
          );
          setHomeRefreshSignal((n) => n + 1);
        }}
      />
    ) : (
      <DeleteSessionModal
        title={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onConfirm={() =>
          deleteSessions([
            {
              path: sessionDialog.path,
              title: sessionDialog.title,
              here: sessionDialog.here === true,
              blocked: null,
            },
          ])
        }
      />
    );
  const sessionDialogEl = dialogContent && <Suspense fallback={null}>{dialogContent}</Suspense>;
  // Home's sidebar: each mode's latest work, to continue from one place.
  const homeChannels = play.state?.channels;
  const captainHere = playShown && playThread?.kind === "channel" ? playThread.channel.id : null;
  const homeChannelHere = playOn && playPage ? (pageChannel?.id ?? null) : captainHere;
  const homeItems = useMemo(
    () =>
      homeList
        ? homeWork(
            hideSessions(
              withPendingOpen(
                sideQuery.trim() ? sidebarData.projects : sidebarData.homeProjects,
                pendingOpen,
              ),
              hiddenSessions,
            ),
            hideRows(withPendingOpenRows(modeList.homeRows, pendingOpen), hiddenSessions),
            homeChannels ?? [],
            sidebarData.windows.filter((w) => w.label !== windowLabel),
          )
        : undefined,
    [
      homeList,
      sidebarData.homeProjects,
      sidebarData.projects,
      modeList.homeRows,
      pendingOpen,
      hiddenSessions,
      homeChannels,
      sidebarData.windows,
      sideQuery,
    ],
  );
  const homeSide = useMemo(
    () => homeItems && homeGroups(homeItems, sideQuery, Date.now(), homeChannelHere),
    [homeItems, sideQuery, homeChannelHere],
  );
  const enteringHome =
    restoreChecked &&
    !homeBrowsing &&
    !playOpening &&
    (startingMode === "home" || (!startingMode && homeShown && !settingsShown));
  const target = useMemo(() => {
    if (!homeItems || !enteringHome || sideQuery.trim()) return undefined;
    return homeTarget(homeItems, homeOrder, lastHome, (last) => {
      if (!sidebarData.homeProjects.some((p) => p.path === last.cwd && p.more)) return null;
      const row = resolveSession("code", last);
      if (!row?.session.path || marks.archived.has(sessionKey(row.session.path))) return null;
      return row;
    });
  }, [
    enteringHome,
    homeItems,
    sideQuery,
    homeOrder,
    lastHome,
    sidebarData.homeProjects,
    resolveSession,
    marks.archived,
  ]);
  const sidebarProps = useStableProps<SessionSidebarProps>({
    view: sidebarView,
    modeList: sideModeList,
    projects: sideProjects,
    loading: sidebarData.loading,
    onSession: (session, project) => {
      if (homeList && routeSessionClick(session, windowLabel).kind !== "focus") {
        setHomeBrowsing(true);
        setLastHome(homeSelection({ session, project }));
      }
      onSidebarSession(session, project);
    },
    home: homeSide,
    onChannel: (channel) => {
      if (homeList) {
        setHomeBrowsing(true);
        setLastHome({ channel: channel.id });
      }
      if (captainHere === channel.id && channel.folders.length && !channel.reading.length) {
        rememberPlayChannel(channel.id);
        showScreen(() => {
          setPlayPage(null);
          setShowPicker(false);
        });
      } else {
        if (homeShown) setPlayOpening("other");
        openPlayChannel(channel);
      }
    },
    onSessionIntent: (session, project, trigger) => {
      const intent = ++warmIntent.current;
      const path = session.path;
      if (trigger === "leave" || !path || session.here || session.windowLabel || session.goal)
        return;
      if (session.source !== undefined && session.source !== "ggcoder") return;
      const working = isWorking(session.status);
      if (!working && transcriptCache.has(path, session.activeMs)) return;
      const cancelled = () => intent !== warmIntent.current;
      const warm = async () => {
        if (cancelled()) return;
        const preview = await prefetchPreview(path, project.path, working);
        if (!preview || cancelled()) return;
        warmMarkdown(
          preview.history
            .slice(-TAIL_FIRST_ROWS * 2)
            .filter((h) => h.role === "assistant" && h.text)
            .map((h) => h.text),
          cancelled,
        );
      };
      // Don't read every session the pointer crosses. Focus and clicks never wait.
      if (trigger === "hover") window.setTimeout(warm, 45);
      else void warm();
    },
    onProject: (project) => {
      shell.closePeek();
      newSessionIn(project.path);
    },
    onAllSessions: (project) => {
      shell.closePeek();
      startMode("code", project.path);
    },
    onAddProject: () => {
      shell.closePeek();
      openProjectFolder();
    },
    onNewProject: () => {
      shell.closePeek();
      if (draftReady()) setNewDialog("project");
    },
    onSessionNewWindow: (session, project) => {
      void openSessionWindow({
        mode: session.mode === "chat" ? "chat" : session.mode === "motion" ? "motion" : "code",
        chatAgent: session.chatAgent,
        cwd: project.path,
        sessionPath: session.path,
      }).catch((e: unknown) =>
        toast(`Couldn't open a new window: ${e instanceof Error ? e.message : String(e)}`, "error"),
      );
    },
    onRenameSession: (session) => {
      if (session.path)
        setSessionDialog({ kind: "rename", path: session.path, title: session.title });
    },
    onCloseParked: (session) => {
      setParkedNew((p) => p.filter((s) => s.sessionPath !== session.path));
    },
    onDeleteSession: (session) => {
      const here = session.here;
      if (session.goal)
        setSessionDialog({ kind: "delete-goal", path: session.key, title: session.title, here });
      else if (session.path)
        setSessionDialog({ kind: "delete", path: session.path, title: session.title, here });
    },
    onDeleteSessions: (sessions) => {
      const targets = sessions.flatMap((s): DeleteTarget[] =>
        s.path && !s.goal
          ? [{ path: s.path, title: s.title, here: s.here, blocked: deleteBlocked(s) }]
          : [],
      );
      if (targets.length > 0) setSessionDialog({ kind: "delete-many", sessions: targets });
    },
    onRevealProject: (project) => void openProjectPath(project.path),
    onHideProject: (project) => {
      void setProjectHidden(project.path, true)
        .then(() => {
          setProjectPinned(project.path, false);
          sidebarData.reload();
          toast(
            `Removed ${project.name} from the list. Its files are untouched; use Open existing to bring it back.`,
          );
        })
        .catch((e: unknown) =>
          toast(
            `Couldn't hide ${project.name}: ${e instanceof Error ? e.message : String(e)}`,
            "error",
          ),
        );
    },
    query: sideQuery,
    onQuery: setSideQuery,
    // Usage is a ring in the rail; the foot only shows an update that's out.
    header: sidebarHeader,
    footer: sidebarFooter,
  });
  // Wait for the ordered groups, not whichever list answers first. A manual pick wins.
  const [homeWaitOver, setHomeWaitOver] = useState(false);
  useEffect(() => {
    if (!enteringHome || homeReady) return;
    const timer = window.setTimeout(() => setHomeWaitOver(true), BOOT_DATA_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [enteringHome, homeReady]);
  const { onSession: pickSession, onChannel: pickChannel } = sidebarProps;
  useLayoutEffect(() => {
    if (!enteringHome) return;
    if (!target) {
      if (startingMode === "home") showDashboard();
      return;
    }
    if (!homeReady && !homeWaitOver && !lastHome) return;
    if (target.mode === "play") {
      pickChannel?.(target.channel);
      return;
    }
    const { session, project } = target.row;
    // Window reports and pending highlights can both lag behind a fast switch.
    const path = state ? state.sessionPath : openingHead?.sessionPath;
    const here =
      !needsProject &&
      (session.goal
        ? !!state?.goal && state.cwd === project.path
        : !!path &&
          !!session.path &&
          sameConversation(
            { path, conversationId: (state ?? openingHead)?.conversationId },
            { path: session.path, conversationId: session.conversationId },
          ));
    pickSession({ ...session, here, windowLabel: null }, project);
  }, [
    enteringHome,
    startingMode,
    showDashboard,
    target,
    homeReady,
    homeWaitOver,
    lastHome,
    needsProject,
    state,
    openingHead,
    pickSession,
    pickChannel,
  ]);
  const startCards: HomeCard[] = !setup.checked
    ? []
    : !setup.folderSet
      ? [
          {
            id: "folder",
            icon: "folder",
            text: "Choose the folder where your projects live.",
            onPick: () => openSettings("general"),
          },
        ]
      : !setup.providerConnected
        ? [
            {
              id: "provider",
              icon: "key",
              text: "Connect an AI provider to start working.",
              onPick: () => openSettings("providers"),
            },
          ]
        : sidebarData.homeProjects
            .filter((p) => p.sessions.some((s) => s.path && (!s.source || s.source === "ggcoder")))
            .slice(0, 3)
            .map((p): HomeCard => ({
              id: p.path,
              icon: "folder",
              text: `Pick up where you left off in ${p.name}.`,
              onPick: () => resumeLatest(p),
            }));
  const sessionCards: HomeCard[] = [];
  if (workspaceMode === "code" && !goalHeader && !playShown) {
    if (setup.checked && !setup.providerConnected) {
      sessionCards.push({
        id: "provider",
        icon: "key",
        text: "Connect AI",
        onPick: () => openSettings("providers"),
      });
    }
    const failing =
      checklistLoad.kind === "ready"
        ? checklistLoad.snapshot.items.filter((i) => i.status === "needs-work")
        : [];
    const first = failing[0];
    if (first)
      sessionCards.push({
        id: "check",
        icon: "shield",
        text: `Fix the failing ${first.title} check${folderNameOf(state?.cwd)}.`,
        onPick: () =>
          fillComposer(`Fix the failing ${first.title} check${folderNameOf(state?.cwd)}.`),
      });
    const dirty = state?.gitDirtyFileCount ?? 0;
    if (dirty > 0)
      sessionCards.push({
        id: "commit",
        icon: "diff",
        text: `Review and commit the ${dirty} changed file${dirty === 1 ? "" : "s"}.`,
        onPick: reviewAndCommit,
      });
    const issues = state?.gitHubIssues ?? 0;
    if (issues > 0)
      sessionCards.push({
        id: "issues",
        icon: "issue",
        text: `Triage the ${issues} open GitHub issue${issues === 1 ? "" : "s"} by size.`,
        onPick: () => fillComposer(`Triage the ${issues} open GitHub issues by size.`),
      });
  }

  // Motion's starting points: each fills the start of a request to finish.
  if (workspaceMode === "motion")
    for (const starter of MOTION_STARTERS)
      sessionCards.push({
        id: starter.label,
        icon: "play",
        text: starter.label,
        title: starter.hint,
        onPick: () => fillComposer(starter.prompt),
      });

  const destinations = useMemo(() => {
    const resolve = (visit: SessionVisit) => resolveSession(visit.view, visit);
    return {
      back: adjacentVisit(navigation, -1, resolve),
      forward: adjacentVisit(navigation, 1, resolve),
    };
  }, [navigation, resolveSession]);
  const destination = (step: -1 | 1, target: typeof destinations.back) => {
    if (!target) return undefined;
    const open = (history: typeof navigation, next: typeof destinations.back): void => {
      if (!next || requestedVisit.current) return;
      const {
        visit,
        route: { session, project },
      } = next;
      requestedVisit.current = visit;
      shell.closePeek();
      setHomeBrowsing(false);
      leavingPlayRef.current = playOn && visit.view !== "play";
      const opened =
        visit.view === "play"
          ? openPlayAt(project.path, session.path!, visit.playAt ?? undefined, true)
          : openAndHighlight(session, project);
      void opened.catch((error: unknown) => {
        if (requestedVisit.current !== visit) return;
        requestedVisit.current = undefined;
        if (isSupersededSelection(error)) return;
        leavingPlayRef.current = false;
        if ((error instanceof Error ? error.message : String(error)) === "Session not found") {
          const missing = (v: SessionVisit) =>
            v === visit || continuesSession(v.sessionPath, session.path!);
          setNavigation((h) => forgetVisits(h, missing));
          const remaining = forgetVisits(history, missing);
          open(
            remaining,
            adjacentVisit(remaining, step, (v) => resolveSession(v.view, v)),
          );
          return;
        }
        toast(
          `Couldn't open that session: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        );
      });
    };
    return () => open(navigation, target);
  };
  const navigationKeys = useStableProps({
    back: destination(-1, destinations.back),
    forward: destination(1, destinations.forward),
  });
  const shellView = (
    view: {
      className?: string;
      title: React.ReactNode;
      trail?: React.ReactNode;
      controlsPending?: boolean;
      mainLabel: string;
      bareHead?: boolean;
      overlayHead?: boolean;
      headSlot?: boolean;
      side?: React.ReactNode;
      list?: React.ReactNode;
      aside?: React.ReactNode;
      openTabs?: React.ReactNode;
      asideExpanded?: boolean;
      asideOpen?: boolean;
      asideOverlay?: boolean;
      asideWidth?: number | null;
      onAsideWidth?: (width: number) => void;
    },
    children: React.ReactNode,
  ): React.ReactElement => (
    <AppShell
      layout={view.side ? shell.widthLayout : shell.layout}
      panelSession={view.aside === undefined ? null : panelSession}
      onToggleSidebar={shell.toggleSidebar}
      navigation={navigationKeys}
      onClosePeek={shell.closePeek}
      onAsideOverlay={shell.setAsideOverlay}
      rail={railProps}
      sidebar={sidebarProps}
      {...view}
    >
      {children}
    </AppShell>
  );

  const home =
    target || (homeBrowsing && (pendingOpen || playOpening)) ? (
      <TranscriptSkeleton />
    ) : (
      <StudioHome
        appUpdate={appUpdate}
        setup={setup}
        onProviders={() => openSettings("providers")}
        onFolder={() => openSettings("general")}
        onOpen={openProjectFolder}
        onCreate={() => setNewDialog("project")}
      />
    );
  const homeHead = { title: null, mainLabel: "GG Home", overlayHead: true };
  const settingsHead = {
    title: null,
    mainLabel: "Settings",
    side: settingsSide,
    overlayHead: true,
  };
  const goalHome = (
    <HomeView heading="New goal" greeting="goal">
      <p>Give your team a goal. GG Goals breaks it into tasks and coordinates the work.</p>
      <Pill primary onClick={startNew}>
        <Icon name="plus" size={18} />
        New goal
      </Pill>
    </HomeView>
  );
  const codeHead = { title: <span>New session</span>, mainLabel: "New session", overlayHead: true };
  const codeHome = (
    <HomeView heading="New session" greeting="code">
      <button type="button" className="start-deck" onClick={openProjectFolder}>
        <Icon name="folder" size={20} />
        <span className="ph">Open a project to start a session</span>
      </button>
      <HomeSuggestions cards={startCards} />
    </HomeView>
  );

  // Show explicit recovery feedback while Rust resolves this window's durable
  // target. This branch used to paint only the dark background, which looked
  // indistinguishable from a dead/black webview during a slow recovery.
  if (needsProject && !restoreChecked) {
    return (
      <div className="app app-restoring" style={glowStyle}>
        <div className="app-restoring-status" role="status" aria-live="polite">
          <span className="app-restoring-dot" aria-hidden="true" />
          Restoring workspace…
        </div>
      </div>
    );
  }

  if (needsProject) {
    return (
      <>
        <div className={`app${windowFocused ? " window-focused" : ""}`} style={glowStyle}>
          {shellView(
            entryView === "play"
              ? {
                  className: "play",
                  title: <PlayTabTitle thread={null} />,
                  mainLabel: "Play",
                  overlayHead: true,
                  list: showPlayList ? playSide : undefined,
                }
              : entryView === "home"
                ? homeHead
                : entryView === "code-home"
                  ? codeHead
                  : entryView === "settings"
                    ? settingsHead
                    : {
                        title: null,
                        mainLabel: entryView === "goals" ? "Goals" : "Choose a session",
                        overlayHead: true,
                        headSlot: true,
                      },
            entryView === "play" ? (
              (playPageEl ?? <PlayView error={playError} onRetry={openPlay} />)
            ) : entryView === "home" ? (
              home
            ) : entryView === "code-home" ? (
              codeHome
            ) : entryView === "settings" ? (
              <SettingsScreen
                key={settingsVisit}
                initialTab={settingsTab}
                updates={appUpdate}
                navSlot={shell.widthLayout === "open" ? settingsNavSlot : null}
                onClose={closeSettings}
              />
            ) : entryView === "goals" ? (
              goalHome
            ) : (
              pickerProject && (
                <ProjectPicker
                  key={`${pickerProject}:${pickerNonce}`}
                  projectPath={pickerProject}
                  onChosen={(_, path) => onProjectChosen(path)}
                />
              )
            ),
          )}
          {sessionDialogEl}
          {newDialogEl}
          <Toaster />
        </div>
      </>
    );
  }

  const pool = {
    active: view.active,
    parked: view.parked,
    attach: attachTranscript,
    onScroll: onTranscriptScroll,
    onWheel: onTranscriptWheel,
  };
  // Keep the same keyed pool across screens, with no attached scroller or active row effects.
  const parkedTranscript = (settingsOpen || showPicker) && (
    <div key="thread" hidden>
      <ModelNamesContext.Provider value={models}>
        <TranscriptPool key="rows" {...pool} suspended>
          {null}
        </TranscriptPool>
      </ModelNamesContext.Provider>
    </div>
  );

  // Picker reopened over an already-open workspace. Back from the picker returns
  // to the home screen; choosing a session resets and re-hydrates this window.
  // Settings opened over a live workspace: closing it goes back to the session.
  if (settingsOpen) {
    return (
      <>
        <div className={`app${windowFocused ? " window-focused" : ""}`} style={glowStyle}>
          {shellView(
            settingsHead,
            <>
              <SettingsScreen
                key={settingsVisit}
                initialTab={settingsTab}
                updates={appUpdate}
                navSlot={shell.widthLayout === "open" ? settingsNavSlot : null}
                onClose={closeSettings}
              />
              {parkedTranscript}
            </>,
          )}
          {sessionDialogEl}
          {newDialogEl}
          <Toaster />
        </div>
      </>
    );
  }

  // The project list or Goals start page over an already-open workspace (Back,
  // or a rail mode). Choosing a session or creating a goal resets and
  // re-hydrates this window; closing it goes back to the session.
  if (showPicker) {
    // Chat and Motion open fresh instead of listing, so only these two show here.
    const picking: "code" | "goal" = pickerFor === "goal" ? "goal" : "code";
    // The open session keeps its mode until another is actually chosen here.
    const pickerProps = {
      onChosen: (_cwd: string, path?: string) =>
        showScreen(() => {
          setWorkspaceMode("code");
          setShowPicker(false);
          setPickerFor(null);
          resetForChosenProject(path);
        }),
    };
    return (
      <>
        <div className={`app${windowFocused ? " window-focused" : ""}`} style={glowStyle}>
          {shellView(
            homeShown
              ? homeHead
              : picking === "code" && !pickerProject
                ? codeHead
                : {
                    title: null,
                    mainLabel: picking === "goal" ? "Goals" : "Choose a session",
                    overlayHead: true,
                    headSlot: true,
                  },
            <>
              {homeShown ? (
                home
              ) : picking === "goal" ? (
                goalHome
              ) : pickerProject ? (
                <ProjectPicker
                  key={`${pickerProject}:${pickerNonce}`}
                  projectPath={pickerProject}
                  {...pickerProps}
                />
              ) : (
                codeHome
              )}
              {parkedTranscript}
            </>,
          )}
          {sessionDialogEl}
          {newDialogEl}
          {/* Tray Settings can toast a save failure over the picker. */}
          <Toaster />
        </div>
      </>
    );
  }

  // The title row: this window's status glyph, the session, and where it lives.
  // While a switch lands, the clicked session's folder: the row never empties.
  // Paint with the sidebar highlight, before the preview or the session state arrives.
  const selected = pendingOpen?.session;
  const sandPath = selected?.path ?? (state ? openSessionPath : openingHead?.sessionPath);
  const sandIdentity =
    (selected ?? state ?? openingHead)?.conversationId || (sandPath && sessionKey(sandPath));
  const sessionStart =
    !(playShown && playPageEl) &&
    items.length === 0 &&
    connectError === null &&
    ((hydrated && status === "ready") || openingEmpty) &&
    !shownRunning &&
    !sending &&
    !kenWorking;
  const kenOnly = !running && !sending && kenWorking;
  const workingLine: WorkingLineProps = openingLine ?? {
    who: kenOnly ? "ken" : "gg",
    startedAt: kenOnly ? kenRunStartTs : (barActivity.startedAt ?? runStartedAt),
    state: workingState,
    sending: running ? barActivity.startedAt === null : sending,
    activity: reportMode === "code" && !playSkin ? barActivity.label : undefined,
    updates: barActivity.updates,
    plan:
      workspaceMode === "code" && planTotal > 0
        ? { done: Math.min(planDone.size, planTotal), total: planTotal, steps: planSteps }
        : null,
  };
  const headStatus =
    !state && !hydrated
      ? (openingHead?.workingStatus ?? (openingLine ? "run" : "idle"))
      : selfStatus;
  const headCwd = state ? state.cwd : openingHead?.cwd;
  const headChatAgent = state ? state.chatAgent : openingHead?.chatAgent;
  const headProject = gitState?.ggWorktreeOf ?? headCwd;
  const folderName = headProject?.split(/[\\/]/).filter(Boolean).pop() ?? null;
  const titleSub =
    workspaceMode === "chat"
      ? headChatAgent === "therapist"
        ? "Therapist"
        : headChatAgent === "research"
          ? "Research"
          : "General"
      : workspaceMode === "motion"
        ? "Motion"
        : goalHeader
          ? "Goal"
          : folderName;
  const workspaceTitle = (
    <>
      {/* Idle says nothing worth a mark; working, needs you, failed and done do. */}
      {headStatus !== "idle" && <StatusGlyph status={headStatus} label />}
      {/* Where it lives first, then the session. */}
      {titleSub &&
        (workspaceMode === "code" && !goalHeader && headCwd && headProject ? (
          <button
            type="button"
            className="sub head-link"
            title={
              formatWorkspaceTitle(
                headProject,
                gitState?.gitBranch,
                workspaceProductName(workspaceMode, false),
                gitState?.gitDirtyFileCount ?? 0,
                gitState?.gitHubIssues ?? null,
                gitState?.gitHubPRs ?? null,
                state?.additionalRoots ?? [],
              ) + (gitState?.ggWorktreeOf ? `\nWorktree: ${headCwd}` : "")
            }
            aria-label={`${titleSub}. Open the ${gitState?.ggWorktreeOf ? "worktree" : "folder"}`}
            onClick={() => void openProjectPath(headCwd)}
          >
            <DotCritter critter={dotLookFor(headProject)} size={16} seed={headProject} fill />
            <span className="head-folder">
              {titleSub}
              {gitState?.ggWorktreeOf && " (Worktree)"}
            </span>
            <Icon name="chevr" size={11} />
          </button>
        ) : (
          <span className="sub trunc">{titleSub}</span>
        ))}
      <span className="trunc">{sessionTitle}</span>
    </>
  );

  const sideShown = previewShown || mapShown || gitShown;
  const shipSlot = <div className="ship-slot" ref={holdShip} />;
  const showShip = !playShown && (gitTabReady || awaitingGit);
  // Keep one key and one status subscription as the action changes hands.
  const shipProps: Omit<React.ComponentProps<typeof ShipButton>, "onOpen" | "open" | "wide"> = {
    running: running || sending,
    refreshKey: `${gitState?.gitBranch ?? ""}|${gitState?.gitDirtyFileCount ?? 0}`,
    project: headCwd ?? null,
    changeCount: gitState?.gitDirtyFileCount,
    live: state !== null,
    onShipped: (result) => {
      const { message, url } = shippedToast(result, state?.gitHubRepoUrl ?? null);
      toast(
        message,
        "success",
        undefined,
        url ? { label: "Open", onClick: () => void openUrl(url) } : undefined,
      );
    },
    onReviewAndCommit: reviewAndCommit,
    onAskAgent: askAgentFromGit,
  };
  const mapSnapshot = featureMap.snapshot;
  const openTabs =
    previewTools || gitTabReady ? (
      <CodePanelTabs
        key={`${headProject}:${panelSession}`}
        selected={asideTab === "git" ? gitSection : asideTab}
        live={previewTools ? previewState : undefined}
        mapCount={mapSnapshot?.state === "ready" ? needsALook(mapSnapshot.features) : null}
        gitCount={gitState?.gitDirtyFileCount ?? null}
        pullCount={gitState?.gitHubPRs}
        issueCount={gitState?.gitHubIssues}
        showGit={gitTabReady}
        github={Boolean(gitState?.gitHubRepoUrl)}
        expanded={expanded}
        onExpand={onExpand}
        onSelect={selectView}
        onClose={closeSidePanel}
      />
    ) : undefined;
  const closeDeckThen =
    (run: () => void): (() => void) =>
    () => {
      setDeckPanel(null);
      run();
    };

  return (
    <>
      <div
        className={`app${isFileDragOver ? " app-file-dragover" : ""}${windowFocused ? " window-focused" : ""}`}
        data-glow={glowState}
        style={glowStyle}
        onDragEnter={handleWindowDragEnter}
        onDragOver={handleWindowDragOver}
        onDragLeave={handleWindowDragLeave}
        onDrop={handleWindowDrop}
      >
        {shellView(
          {
            ...(playShown
              ? {
                  className: "play",
                  list: showPlayList ? playSide : undefined,
                  title: <PlayTabTitle thread={playThread} channels={playChannels} />,
                }
              : { title: workspaceTitle }),
            // Play's title row holds one key: its channel's Space pane. While the pane shows,
            // its tabs take the key's place.
            trail: playShown ? (
              paneChannel &&
              !playPaneShown && (
                <PlayProjectsKey open={false} onToggle={() => setPlayPaneOpen(true)} />
              )
            ) : (
              <TitleBarActions
                workspaceMode={workspaceMode}
                isGoal={goalHeader}
                goalTally={goalTally}
                goalState={
                  state?.goal?.paused
                    ? "paused"
                    : running || (goalTally?.working ?? 0) > 0
                      ? "running"
                      : "stopped"
                }
                onGoalPauseChange={state?.goal?.phase === "active" ? setGoalPaused : undefined}
                running={shownRunning}
                needsGitInit={needsGitInit}
                onInitGit={() => setShowInitGit(true)}
                shipKey={showShip && !gitShown ? shipSlot : null}
                onShowPanel={
                  previewTools && !sideShown
                    ? () => selectSideTab(reopenTab ?? defaultTab)
                    : undefined
                }
              />
            ),
            mainLabel: playShown && playPage?.kind === "none" ? "Play" : sessionTitle,
            controlsPending: awaitingPreview || (!playShown && opening && openingHead !== null),
            overlayHead: true,
            ...(playShown
              ? paneChannel
                ? {
                    aside: (
                      <PlayProjectsPane
                        channel={paneChannel}
                        open={playPaneShown}
                        expanded={expanded}
                        onExpand={onExpand}
                        overlay={shell.asideOverlay}
                        onAdd={() => addPlayProjects(paneChannel.id)}
                        onRemove={async (path) => {
                          await removePlayFolder(paneChannel.id, path);
                          play.refresh();
                        }}
                        onSetAbout={async (path, text) => {
                          await setPlayProjectAbout(paneChannel.id, path, text);
                          play.refresh();
                        }}
                        onRefresh={async (path) => {
                          await refreshPlayProjectAbout(paneChannel.id, path);
                          play.refresh();
                        }}
                        onSetWatch={async (folder, watch) => {
                          await (folder === null
                            ? updatePlayChannel(paneChannel.id, { watch })
                            : setPlayProjectWatch(paneChannel.id, folder, watch));
                          play.refresh();
                        }}
                        onSetApprovals={async (allowSteps) => {
                          await updatePlayChannel(paneChannel.id, { allowSteps });
                          play.refresh();
                        }}
                        onClose={closePlayPane}
                      />
                    ),
                    asideOpen: playPaneShown,
                    asideExpanded: expanded,
                    asideOverlay: shell.asideOverlay,
                    asideWidth: playPaneWidth,
                    onAsideWidth: setPlayPaneWidth,
                  }
                : {}
              : previewTools || canGitPane
                ? {
                    aside:
                      asideTab === "git" ? (
                        <GitPane
                          shareId={replyConversation}
                          review={turnReview}
                          reviewOpen={!!pickedReview && turnReview?.runId === pickedReview}
                          onNotes={sendReviewNotes}
                          key={`git:${headProject}:${panelSession}`}
                          state={gitState}
                          pending={
                            (!gitShown && !lastTab) ||
                            opening ||
                            (!!replyConversation && replyPending)
                          }
                          running={running}
                          open={gitShown}
                          overlay={shell.asideOverlay}
                          view={gitSection}
                          returnBranch={merged?.target}
                          ship={gitShown && shipSlot}
                          onMoveToWorktree={
                            workspaceMode === "code" && !state?.goal ? moveToWorktree : undefined
                          }
                          onClose={closeSidePanel}
                        />
                      ) : asideTab === "map" ? (
                        <FeatureMapPanel
                          key={panelSession}
                          map={featureMap}
                          open={mapShown}
                          project={folderName ?? "This project"}
                          overlay={shell.asideOverlay}
                          running={running}
                          fixAll={canFeatureMap ? fixAll : null}
                          onClose={closeSidePanel}
                        />
                      ) : asideTab === "agent" ? (
                        <AgentBrowserPane key={panelSession} open={previewShown} />
                      ) : (
                        <AppPreview
                          key={panelSession}
                          preview={appPreview}
                          project={folderName ?? "This project"}
                          overlay={shell.asideOverlay}
                          onClose={closeSidePanel}
                          onPick={pickIntoComposer}
                          notes={previewNotes}
                        />
                      ),
                    openTabs,
                    asideExpanded: expanded,
                    asideOpen: sideShown,
                    asideOverlay: shell.asideOverlay,
                    // One width for every tab, so switching never moves the chat.
                    asideWidth: appPreview.width,
                    onAsideWidth: appPreview.setWidth,
                  }
                : {}),
          },
          <>
            {/* Non-scrolling frame the same size as the chat viewport. The banner
          lives HERE, not inside `.transcript` — `.transcript` scrolls, and an
          absolutely positioned child of a scrolling container is pinned to the
          top of the scrolled CONTENT, not the visible viewport, so in an
          existing session scrolled down it rendered far above what's on
          screen. Anchoring to this non-scrolling sibling keeps it pinned to
          what the user is actually looking at, at any scroll position. */}
            {playShown && playPageEl}
            <div
              key="thread"
              ref={transcriptFrameRef}
              className="transcript-frame"
              inert={awaitingPreview}
            >
              <ModelNamesContext.Provider value={models}>
                {workspaceMode === "code" && kenPowerBanner ? (
                  <KenPowerBanner mode={kenPowerBanner} onDone={() => setKenPowerBanner(null)} />
                ) : workspaceMode === "code" && tldrBanner ? (
                  <AsciiNotice
                    label={tldrBanner === "on" ? "TLDR IS ON" : "TLDR IS OFF"}
                    onDone={() => setTldrBanner(null)}
                  />
                ) : null}
                <TranscriptPool
                  key="rows"
                  {...pool}
                  suspended={playShown && !!playPageEl}
                  footer={
                    (hydrated || items.length > 0 || openingEmpty) &&
                    (playSkin && !(!running && !sending && kenWorking) ? (
                      <PlayWorkingLine
                        // Another thread never inherits this one's done beat.
                        key={openSessionPath ?? "play"}
                        active={running || sending}
                        face={playSkin.agent}
                        items={items}
                        startedAt={barActivity.startedAt ?? runStartedAt}
                        state={workingState}
                        sending={running ? barActivity.startedAt === null : sending}
                      />
                    ) : (
                      <WorkingLineSlot
                        key={openingDraft}
                        active={running || sending || kenWorking || openingLine !== null}
                        // Play's bubbles keep their time in their own foot: there the lane stays as air.
                        folded={tailHasTimeLane && !playSkin && !shownRunning && !shownKen}
                        {...workingLine}
                      />
                    ))
                  }
                >
                  {!hydrated && items.length === 0 && !openingEmpty ? (
                    <TranscriptSkeleton />
                  ) : (
                    <>
                      {items.length === 0 &&
                        (connectError !== null ? (
                          <div className="picker-empty transcript-reveal" role="alert">
                            <span>Couldn't connect to the agent.</span>
                            <span style={{ color: theme.textDim }}>{connectError}</span>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                // Restart the failed start first so the re-hydrate
                                // waits on a fresh attempt, not the recorded failure.
                                void retryWindowSession()
                                  .catch((e: unknown) =>
                                    toast(
                                      `Couldn't restart the agent: ${e instanceof Error ? e.message : String(e)}`,
                                      "error",
                                    ),
                                  )
                                  .finally(() => setHydrateNonce((n) => n + 1));
                              }}
                            >
                              Try again
                            </button>
                          </div>
                        ) : sessionStart ? (
                          <h1 className="sr-only">
                            {playShown
                              ? "Play"
                              : workspaceMode === "motion"
                                ? "New video"
                                : sessionTitle}
                          </h1>
                        ) : emptyTranscriptStatus(status) ? (
                          <div className="line transcript-reveal" style={{ color: theme.textDim }}>
                            {`\u273b ${emptyTranscriptStatus(status)}`}
                          </div>
                        ) : null)}
                      <PlaySkinContext.Provider value={playSkin}>
                        <PromptSendProvider value={sendKenRecommendedPrompt}>
                          <LiveTextContext.Provider value={liveText}>
                            <LatestToolsContext.Provider value={newestToolsId}>
                              <TranscriptRows
                                items={items}
                                partial={!hydrated || historyBefore !== undefined}
                                mountedItems={mountedItems}
                                liveFromId={liveFromId}
                                consumeEntrance={entrances.consume}
                                talkingKenId={talkingKenId}
                                finalReplyTimes={finalReplyTimes}
                                playHidden={playHidden}
                                playRuns={playRuns}
                                currentErrorId={currentErrorId}
                                errorPicker={currentErrorId === null ? undefined : errorPicker}
                                onContentGrow={maybeScrollToBottom}
                                queuedMessages={queuedMessages}
                                queueActions={queueActions}
                                shellActions={shellActions}
                                running={running || sending}
                                mergedRowId={mergedRow?.id}
                                branchActions={branchActions}
                                replyConversation={replyConversation}
                                replyPending={replyPending}
                                onAskKen={
                                  openAskItem || enhancing || enhanceAnim ? undefined : askKen
                                }
                                onTurnReview={state && !opening ? reviewTurn : undefined}
                                shipPr={shipPr}
                                requestPrChanges={requestPrChanges}
                                firstNewId={firstNewId}
                                newMarkerRef={newMarkerRef}
                              />
                            </LatestToolsContext.Provider>
                          </LiveTextContext.Provider>
                        </PromptSendProvider>
                      </PlaySkinContext.Provider>
                    </>
                  )}
                </TranscriptPool>
                {items.length >= 5 && (
                  <Suspense fallback={null}>
                    <PromptOutline
                      key={view.active}
                      items={items}
                      hidden={playHidden}
                      scroller={scrollRef}
                      compactSlot={promptSlot}
                      onJump={jumpToPrompt}
                      onEarlier={readEarlier}
                    />
                  </Suspense>
                )}

                {items.length > 0 && (
                  <Suspense fallback={null}>
                    <TranscriptJumpControls
                      away={!following}
                      hasNew={firstNewId !== null}
                      // An open question is asked in the message box, always in view.
                      askAt={null}
                      onScrollToBottom={jumpToLatest}
                      onJumpToNew={jumpToNew}
                      onJumpToAsk={jumpToAsk}
                    />
                  </Suspense>
                )}
              </ModelNamesContext.Provider>
            </div>

            {/* The dock: everything below the conversation, floating over its
          bottom edge so messages scroll on behind it through a frost (the
          title bar's, mirrored). The transcript reserves the dock's height as
          padding (--dock-h, kept current by a ResizeObserver). */}
            <SelectionActions
              key={view.active}
              rootRef={scrollRef}
              onQuote={quoteSelection}
              onAttach={attachSelection}
            />
            <div
              ref={dockRef}
              className="dock"
              data-session-start={sessionStart || undefined}
              inert={awaitingPreview}
            >
              {sessionStart && (
                <StartGreeting
                  key={view.active}
                  mode={playShown ? "play" : goalHeader ? "goal" : workspaceMode}
                />
              )}
              {sandIdentity && <DigitalSand identity={sandIdentity} />}
              {/* Sub-agents walk on top of the pinned region as critters; the lane
          opens (pushing the chat up) only while one is out. */}
              <AsciiLane groups={critterGroups} />
              <div ref={liveRegionRef} className="liveregion"></div>
              <Deck
                state={state}
                hydrated={hydrated}
                sessionStart={sessionStart}
                preview={
                  !hydrated
                    ? {
                        ...previewReadout,
                        modelName: previewName,
                        heldCaption,
                        cwd: openingHead?.cwd,
                        ...openingHead?.git,
                      }
                    : openingHead?.readout
                }
                top={
                  playShown ? (
                    <PlayRequestsTray
                      state={play.state}
                      place={
                        playThread
                          ? {
                              channelId: playThread.channel.id,
                              project: playCoderProject,
                              sessionPath:
                                playThread.kind === "coder" ? playThread.sessionPath : null,
                            }
                          : null
                      }
                      onView={viewPlayRequest}
                    />
                  ) : hydrated && merged && !mergedRow && branchActions ? (
                    <div className="merged-branch">
                      <StatusGlyph status="ok" />
                      <span className="trunc" title={state?.gitBranch ?? undefined}>
                        PR #{merged.number} merged. Still on {state?.gitBranch}.
                      </span>
                      {branchActions}
                    </div>
                  ) : null
                }
                // A Goal works in a git repo too: its branch key opens the Git tab.
                showGit={workspaceMode === "code"}
                onOpenGit={gitTabReady ? toggleGit : undefined}
                gitOpen={gitShown}
                panel={deckPanel}
                promptSlotRef={items.length >= 5 ? setPromptSlot : undefined}
                onPanelChange={setDeckPanel}
                running={shownRunning}
                context={context}
                models={models}
                modelsFailed={modelsFailed}
                onSelectModel={onSelectModel}
                sendNext={{
                  model: nextMessage?.model,
                  select: selectNextModel,
                  clear: nextMessage?.model
                    ? () => {
                        setDeckPanel(null);
                        void queueActions.update(nextMessage.id, { model: null });
                      }
                    : undefined,
                }}
                fixes={fixesBadge}
                fixesOpen={fixesOpen}
                onOpenFixes={() => setFixesOpen(true)}
                second={
                  state?.goal
                    ? {
                        name: "Critters",
                        followLabel: "GG Goals",
                        model: state.goal.critterModel ?? state.model,
                        following: !state.goal.critterModel,
                        disabled: false,
                        onSelect: onSelectCritterModel,
                      }
                    : workspaceMode === "code" && state
                      ? {
                          name: "Ken",
                          followLabel: "GG",
                          model: state.kenModel ?? state.model,
                          following: !state.kenModelOverride,
                          disabled: running || kenRunning || autopilotReviewing,
                          onSelect: onSelectKenModel,
                        }
                      : null
                }
                tasks={tasks}
                schedules={schedules}
                onStopSchedule={stopSchedule}
                tools={{
                  preview: canLivePreview
                    ? {
                        title: "Live preview",
                        meta: livePreview.status?.running ? "Running" : undefined,
                        fit: true,
                        body: (
                          <LivePreviewPanel
                            preview={livePreview}
                            stack={appPreview.stack}
                            onStartDevServer={() => {
                              const start = previewStart(appPreview.stack);
                              if (
                                submitText(
                                  start.prompt,
                                  `${start.request} and open the live preview`,
                                  {
                                    keepInput: true,
                                  },
                                )
                              )
                                setDeckPanel(null);
                            }}
                          />
                        ),
                      }
                    : undefined,
                  folders:
                    (state?.additionalRoots?.length ?? 0) > 0
                      ? {
                          title: "Added folders",
                          meta: `${state?.additionalRoots?.length ?? 0} added`,
                          fit: true,
                          body: (
                            <FoldersPanel
                              roots={state?.additionalRoots ?? []}
                              busy={removingFolder}
                              onRemove={(root) => void removeFolder(root)}
                            />
                          ),
                        }
                      : undefined,
                  notes: {
                    title: "Notes",
                    meta: "Saved on this Mac",
                    body: (
                      <NotesModal
                        value={notes}
                        onChange={handleNotesChange}
                        onClose={() => closeDeckPanel("notes")}
                      />
                    ),
                  },
                  todo:
                    workspaceMode === "code"
                      ? {
                          title: "Tasks",
                          fit: true,
                          meta: `${projectTasks.filter((t) => t.status !== "done").length} pending`,
                          body: (
                            <TasksModal
                              tasks={projectTasks}
                              running={running}
                              onRun={handleRunTask}
                              onRunAll={handleRunAllTasks}
                              onDelete={handleDeleteTask}
                              onClose={() => closeDeckPanel("todo")}
                            />
                          ),
                        }
                      : undefined,
                  checklist:
                    workspaceMode === "code" && !state?.goal
                      ? {
                          title: "Checklist",
                          meta:
                            checklistLoad.kind === "ready"
                              ? `${checklistLoad.snapshot.items.filter((i) => i.status === "passed").length} of ${checklistLoad.snapshot.items.length} passing`
                              : undefined,
                          body: (
                            <ChecklistScreen
                              load={checklistLoad}
                              running={running || checklistRunId !== null}
                              activeId={checklistRunId}
                              notice={checklistNotice}
                              onRun={handleRunChecklistItem}
                              knowledgeSwitching={knowledgeSwitching}
                              onSetKnowledgeOff={(item, off) =>
                                void handleSetKnowledgeOff(item, off)
                              }
                              onRetry={() => {
                                setChecklistLoad({ kind: "loading" });
                                void refreshChecklist();
                              }}
                            />
                          ),
                        }
                      : undefined,
                  goal: state?.goal
                    ? {
                        title: "Goal settings",
                        fit: true,
                        body: (
                          <Suspense fallback={null}>
                            <GoalSettingsModal
                              context={state.goal.context ?? []}
                              instructions={state.goal.instructions ?? ""}
                              busy={running}
                              onClose={() => closeDeckPanel("goal")}
                              onSaved={(next) => {
                                setState((s) =>
                                  s?.goal ? { ...s, goal: { ...s.goal, ...next } } : s,
                                );
                                // Newly attached repos bring their own slash commands.
                                refreshCommands();
                              }}
                            />
                          </Suspense>
                        ),
                      }
                    : undefined,
                  brain:
                    workspaceMode === "chat"
                      ? {
                          title: "Brain",
                          body: (
                            <Suspense fallback={null}>
                              <MemoryModal onClose={() => closeDeckPanel("brain")} />
                            </Suspense>
                          ),
                        }
                      : undefined,
                }}
                switches={
                  workspaceMode === "code" && !goalHeader ? (
                    <DeckSwitches
                      running={running}
                      autopilot={state?.autopilot ?? false}
                      autopilotReviewing={autopilotReviewing}
                      onAutopilotChange={(next) => {
                        setState((s) => (s ? { ...s, autopilot: next } : s));
                        void setAutopilot(next);
                        setTldrBanner(null);
                        setKenPowerBanner(next ? "on" : "off");
                      }}
                      tldr={state?.tldr ?? false}
                      onTldrChange={(next) => {
                        setState((s) => (s ? { ...s, tldr: next } : s));
                        void setTldr(next);
                        setKenPowerBanner(null);
                        setTldrBanner(next ? "on" : "off");
                      }}
                      doubleCheck={doubleCheckOn}
                      onDoubleCheckChange={setDoubleCheck}
                    />
                  ) : null
                }
                menu={
                  <DeckMenu
                    workspaceMode={workspaceMode}
                    isGoal={Boolean(state?.goal)}
                    onOpenNotes={() => setDeckPanel("notes")}
                    onOpenMemories={() => setDeckPanel("brain")}
                    projectTasks={projectTasks}
                    onOpenTasks={openTasks}
                    showChecklist={showChecklist}
                    onOpenChecklist={openChecklist}
                    onOpenLivePreview={
                      canLivePreview
                        ? () => {
                            setDeckPanel("preview");
                            void livePreview.start();
                          }
                        : undefined
                    }
                    livePreviewRunning={livePreview.status?.running ?? false}
                    onOpenRadio={() => setDeckPanel("radio")}
                    onOpenGoalSettings={state?.goal ? () => setDeckPanel("goal") : undefined}
                    onAddFolder={closeDeckThen(() => void addFolder())}
                    onRemoveFolder={
                      (state?.additionalRoots?.length ?? 0) > 0
                        ? () => setDeckPanel("folders")
                        : undefined
                    }
                    canExport={items.length > 0}
                    exporting={exporting}
                    onExport={closeDeckThen(() => void exportTranscript())}
                  />
                }
                composer={
                  <Composer
                    workspaceMode={workspaceMode}
                    composerRef={composerRef}
                    isFileDragOver={isFileDragOver}
                    scheduleInvalid={scheduleInvalid}
                    scheduleDraft={scheduleDraft}
                    running={shownRunning}
                    kenRunning={shownKen}
                    autopilotReviewing={shownReview}
                    cancelling={cancelling}
                    sendDisabled={sendDisabled && doubleCheck === null}
                    input={input}
                    setInput={setInput}
                    caret={caret}
                    setCaret={setCaret}
                    fillScheduleInterval={fillScheduleInterval}
                    slashOpen={slashOpen}
                    slashMatches={slashMatches}
                    clampedSlashIndex={clampedSlashIndex}
                    pickSlashCommand={pickSlashCommand}
                    setSlashIndex={setSlashIndex}
                    slashQuery={slashQuery ?? ""}
                    mentionOpen={mentionOpen}
                    conversation={{
                      open: conversationToken !== null,
                      browse: offerConversation
                        ? () => {
                            setConversationToken(mention);
                            setMention(null);
                          }
                        : undefined,
                      close: () => setConversationToken(null),
                      select: (turn) => {
                        if (!conversationToken) return;
                        const { text, at } = withoutToken(conversationToken);
                        setInput(text);
                        setEnhancement((current) => followDraftEdit(current, input, text));
                        setConversationTurns([turn]);
                        setConversationToken(null);
                        placeCaret(at);
                      },
                      picked: conversationTurns.map(({ turn, text }) => ({
                        turn,
                        label: `Conversation: ${text.slice(0, 48)}`,
                        title: text,
                      })),
                      remove: (id) =>
                        setConversationTurns((cur) => cur.filter((turn) => turn.turn !== id)),
                    }}
                    fileMatches={fileMatches}
                    fileSearching={fileSearching}
                    clampedFileIndex={clampedFileIndex}
                    mention={mention}
                    setMention={setMention}
                    pickMentionFile={pickMentionFile}
                    setFileIndex={setFileIndex}
                    updateMention={updateMention}
                    attachments={attachments}
                    attachmentOwner={openingDraft}
                    restoringDraft={!hydrated}
                    attachmentsLoading={attachmentsLoading}
                    removeAttachment={removeAttachment}
                    addFiles={addFiles}
                    fileInputRef={fileInputRef}
                    mentionedPaths={mentionedPaths}
                    removeMentionChip={removeMentionChip}
                    skillMenu={{
                      open: skillOpen,
                      query: skillQuery ?? "",
                      matches: skillMatches,
                      activeIndex: clampedSkillIndex,
                      setActiveIndex: setSkillIndex,
                      pick: pickSkill,
                    }}
                    pickedSkills={pickedSkills}
                    removeSkillChip={removeSkillChip}
                    commandNames={menuCommandNames}
                    picked={
                      previewPick
                        ? {
                            label: pickedLabel(previewPick.element),
                            title: `${previewPick.page?.route ?? previewPick.url} · ${previewPick.element.selector}`,
                          }
                        : null
                    }
                    previewNotes={previewNotes}
                    onVisitMark={() => selectView("app")}
                    onRemovePicked={() => setPreviewPick(null)}
                    sendCount={sendCount}
                    enhanceAnim={enhanceAnim}
                    onEnhanceAnimDone={onEnhanceAnimDone}
                    enhancement={enhancement}
                    setEnhancement={setEnhancement}
                    enhancing={enhancing}
                    enhanceHintVisible={enhanceHintVisible && !shellMode}
                    shellMode={shellMode}
                    shellMenu={shellMenu}
                    runEnhance={runEnhance}
                    kenActive={kenActive}
                    kenInputParts={kenInputParts}
                    attachInput={attachInput}
                    doubleCheck={doubleCheck}
                    displayPlaceholder={
                      playShown
                        ? playChannel
                          ? `Message #${playChannel.name}`
                          : `Message ${playSkin?.agent.name ?? "Play"}`
                        : INPUT_PLACEHOLDER
                    }
                    attachable
                    lastKeystrokeAtRef={lastKeystrokeAtRef}
                    historyIndex={historyIndex}
                    setHistoryIndex={setHistoryIndex}
                    navigateHistory={navigateHistory}
                    submit={submit}
                    requestCancel={requestCancel}
                    ask={
                      openAskItem
                        ? {
                            prompt: openAskItem.prompt,
                            page: askFlow.page,
                            picks: askQuestion ? (askFlow.picks[askQuestion.id] ?? []) : [],
                            deferred: openAskItem.deferred,
                            kenLeft: openAskItem.kenLeft,
                            onPick: pickAskOption,
                            onBack: askBack,
                            onClose: closeAsk,
                          }
                        : null
                    }
                  />
                }
              />
              {sessionStart && <HomeSuggestions cards={sessionCards} composerFull={composerFull} />}
            </div>
            {fixesOpen && fixesBadge && fixAll.state && (
              <Suspense fallback={null}>
                <FixesPanel
                  state={fixAll.state}
                  onControl={fixAll.control}
                  onClose={() => setFixesOpen(false)}
                  // Not from the run's own folder: this window already shows it.
                  onOpen={
                    fixAll.state.worktree && fixAll.state.worktree !== state?.cwd
                      ? (cwd, sessionPath) =>
                          void selectProject(cwd, sessionPath ?? undefined).then(() =>
                            onProjectChosen(sessionPath ?? undefined),
                          )
                      : undefined
                  }
                />
              </Suspense>
            )}
            {/* Covers the chat panel only: the sidebar and preview stay in reach. */}
            {workspaceMode === "code" && (planReview ?? closingPlan) !== null && (
              <Suspense fallback={null}>
                <PlanReviewModal
                  key={planReviewAttempt}
                  content={planReview ?? closingPlan ?? ""}
                  // Autopilot Ken reviews submitted plans himself; the indicator tells
                  // the user, but manual Accept/Reject stays live and always wins.
                  kenReviewing={autopilotReviewing}
                  onAccept={() => decidePlan(() => void acceptPlan())}
                  onFeedback={(feedback) => decidePlan(() => sendPlanFeedback(feedback))}
                  onReject={() => decidePlan(rejectPlan)}
                  onDone={() => setClosingPlan(null)}
                />
              </Suspense>
            )}
          </>,
        )}

        {showShip &&
          createPortal(
            <ShipButton
              {...shipProps}
              pending={awaitingGit}
              onOpen={gitShown ? undefined : () => selectView("changes")}
            />,
            shipHost,
          )}

        {workspaceMode === "code" && showInitGit && (
          <Suspense fallback={null}>
            <InitGitModal
              defaultName={defaultRepoName}
              onClose={() => setShowInitGit(false)}
              onInitialize={(prompt) => {
                setShowInitGit(false);
                submitText(prompt, "Initializing Git\u2026");
              }}
            />
          </Suspense>
        )}

        {/* Always mounted: an MCP server can ask for input at any moment, in any
          workspace mode, and its tool call stays blocked until we answer. */}
        <McpElicitModal />

        {/* Settings reached from the menu-bar tray. Rendered in every view branch
          (Home, picker, workspace) because the tray targets a WINDOW and can't
          know which of the three it is showing. */}
        {sessionDialogEl}
        {newDialogEl}

        {/* Workspace toasts (saved transcript, Remote on/off) need their
          own host: the one in the Home/Settings branch isn't mounted here. */}
        <Toaster />
      </div>
    </>
  );
}

export default App;
