import { stoppedText, type StopSource } from "./run-stopped";
import { PixelIcon } from "./PixelIcon";
import {
  Suspense,
  cloneElement,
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
import { createChatLayoutMotion } from "./chat-layout-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { theme } from "./theme";
import { activeChatErrorId, readChatError } from "./chat-error";
import { showScreen } from "./view-transition";
import {
  waitForReady,
  retryWindowSession,
  getState,
  kickoffGoal,
  pauseGoal,
  resumeGoal,
  setCritterModel,
  sendPrompt,
  sendKenPrompt,
  setAutopilot,
  cancel,
  newSession,
  selectProject,
  listModels,
  switchModel,
  isSwitchModelError,
  switchKenModel,
  listCommands,
  addWorkspaceFolder,
  removeWorkspaceFolder,
  cancelQueued,
  type AttachmentChip,
  type PromptMeta,
  type QueuedMessage,
  listHistory,
  listShellSuggestions,
  type ShellSuggestion,
  listTasks,
  type ChecklistEntry,
  runTask,
  runAllTasks,
  deleteTask,
  newWindow,
  focusWindowByOffset,
  arrangeAllWindows,
  restoreTarget,
  acceptPlan as acceptPlanIPC,
  subscribe,
  windowLabel,
  setWindowTitle,
  workspaceProductName,
  type AgentState,
  type HistoryEntry,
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
} from "./agent";
import { changesReply, latestPrCards, prCardAnswers, prCardItem, shipReply } from "./pr-card";
import { refreshShipStatus, ShipButton, shippedToast } from "./GitShipModal";
import {
  answerAskItem,
  askItemFor,
  dropSupersededAsks,
  parseOpenAskPrompts,
  withOpenAsks,
} from "./ask-user";
import { glowPlacement, glowStateFor, glowVars } from "./window-glow";
import { ActivityBar } from "./ActivityBar";
import { autosizeComposer } from "./composer-autosize";
import { createEntranceLifetime, dissolveInVisible, revealWhenSettled } from "./transcript-motion";
import { TranscriptJumpControls } from "./TranscriptJumpControls";
import { createLiveTextStore, LiveTextContext } from "./live-text";
import { KenActivityBar } from "./KenActivityBar";
import { useTaskActivity } from "./useTaskActivity";
import { useKenMentor } from "./useKenMentor";
import { useAutopilot } from "./useAutopilot";
import { parseQueued, useAgentEvents } from "./useAgentEvents";
import { collectFloorAgents, type CritterGroup } from "./floor-agents";
import { AsciiLane } from "./AsciiLane";
import {
  COORDINATOR_KEY,
  EMPTY_TALLY,
  coordinatorAtWork,
  floorPhase,
  tallyGoal,
  type GoalTally,
} from "./goal-progress";
import { ModelSelect, loadModelsInto } from "./ModelSelect";
import {
  describeSchedule,
  isScheduleDraft,
  parseScheduleCommand,
  withInterval,
} from "./scheduleCommand";
import { useSchedules } from "./useSchedules";
import { appendReferencedFiles, parseReferencedFiles } from "./ReferencedFiles";
import { TasksModal } from "./TasksModal";
import { ChecklistScreen } from "./ChecklistScreen";
import { parseProjectHealth } from "./project-health";
import { NotesModal } from "./NotesModal";
import { FoldersPanel } from "./FoldersPanel";
import { LivePreviewPanel } from "./LivePreviewPanel";
import { livePreviewAvailable } from "./livePreviewAvailable";
import { previewStart } from "./preview-start";
import { useLivePreview } from "./useLivePreview";
import { MemoryModal } from "./MemoryModal";
import { GoalSettingsModal } from "./GoalSettingsModal";
import { isHiddenScroller } from "./transcript-pin";
import { emptyTranscriptStatus } from "./transcript-status";
import { MOTION_STARTERS } from "./motion-starters";
import { ConfirmModal } from "./ConfirmModal";
import { InitGitModal } from "./InitGitModal";
import type { PlanDecision } from "./PlanDecisionNotice";
import { AsciiNotice, KenPowerBanner } from "./KenPowerBanner";
import { PlanReviewModal } from "./PlanReviewModal";
import { McpElicitModal } from "./McpElicitModal";
import { ProjectPicker } from "./ProjectPicker";
import { type DraftEnhancement, followDraftEdit, rebaseSegments } from "./PromptEnhancement";
import { chatWorkspacePath, motionWorkspacePath } from "./motion-workspace";
// The New goal page loads on demand: it is only needed once someone opens Goals.
const GoalSetup = lazy(() =>
  import("./GoalSetup").then((module) => ({ default: module.GoalSetup })),
);
import { CHAT_PHRASES, MOTION_PHRASES } from "./AsciiHero";
import { HomeView, type HomeCard } from "./HomeView";
import { HomeLead } from "./HomeLead";
import { paradeOf } from "./CritterParade";
import { planOutcomes } from "./plan-outcome";
import { projectCritter } from "./critter-silhouette";
import { SettingsModal } from "./SettingsModal";
import { railStart, type EntryView } from "./app-entry-view";
import { useShell } from "./useShell";
import { AppShell } from "./AppShell";
import { NEW_LABEL, type IconRailProps, type StartMode } from "./IconRail";
import type { SessionSidebarProps } from "./SessionSidebar";
import { StatusGlyph } from "./StatusGlyph";
import {
  pendingOpenLanded,
  useModeList,
  useSidebarProjects,
  withParkedNew,
  withoutParked,
  withPendingOpen,
  type ParkedSession,
  withPendingOpenRows,
  type PendingOpen,
  type SidebarProject,
  type SidebarSession,
  type SidebarView,
} from "./useWindowSessions";
import { routeSessionClick, sessionView, sidebarViewFor } from "./sidebar-routing";
import { useSetupReady } from "./useSetupReady";
import { TAIL_FIRST_ROWS, useTailFirst } from "./useTailFirst";

/** How long a clicked row stays marked opening after its session opened, at most. */
const PENDING_OPEN_GRACE_MS = 3000;
/** How long after a session opens the dock's growth is followed, not glided (past revealWhenSettled's cap). */
const DOCK_OPEN_SETTLE_MS = 800;
// Longest a switch keeps showing the previous session's deck while the next loads.
const DECK_FREEZE_MAX_MS = 1000;
/** How long after a session starts opening each frame re-checks the chat sits at the bottom. */
const OPEN_PIN_MS = 1200;
import { useSubscriptionUsage } from "./TitleUsageMeter";
import { prefetchPreview, readyPreview } from "./session-preview";
import { useStableProps } from "./stable-props";
import { fullResetLabel } from "./usage-display";
import { showsQueuedBubble, submitDisposition } from "./submit-disposition";
import { Toaster } from "./Toaster";
import { ScorecardPanel } from "./Scorecard";
import { useWindowFocused } from "./useWindowFocused";
import { formatWorkspaceTitle } from "./workspace-title";
import { IMPLEMENT_PLAN_PROMPT, chatTitle, firstPromptTitle, firstUserPrompt } from "./chat-title";
import { useProgress } from "./useProgress";
import { useTrophies } from "./useTrophies";
import { TrophyUnlock } from "./TrophyUnlock";
import { SettingsScreen, type SettingsTabId } from "./SettingsScreen";
import { PromptSendProvider, warmMarkdown } from "./Markdown";
import { TranscriptSkeleton } from "./Skeleton";
import { DeleteGoalModal, DeleteSessionModal, RenameSessionModal } from "./SessionDialogs";
import { recoverPromptLabel } from "./prompt-labels";
import { playSound } from "./sounds";
import { countPlanSteps } from "./plan-steps";
import { toast } from "./toast";
import { takeNewBlockedSkillMessages } from "./blocked-skills";
import { collapseSecurityRows, takeNewSecurityNotices } from "./security-notices";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentBytes,
  attachmentChips,
  toWire,
  type PendingAttachment,
} from "./attachments";
import { TranscriptRow } from "./TranscriptRow";
import { useFinalReplies, useTimeMarkers } from "./TimeMarker";
import { nextId, lastIssuedId, type Item, type LiveToolEntry } from "./transcript-item";
import { createTranscriptCache } from "./transcript-cache";
import { useTranscriptScroll } from "./useTranscriptScroll";
import { useTrayIntents } from "./useTrayIntents";
import { useAttachments } from "./useAttachments";
import { useDragOverlay, useWindowFileDrop } from "./useFileDrop";
import {
  DeckMenu,
  LiveKey,
  MapKey,
  TitleBarActions,
  type LiveKeyState,
} from "./WorkspaceHeaderActions";
import { FeatureMapPanel } from "./FeatureMapPanel";
import { useFeatureMap } from "./useFeatureMap";
import { FixesPanel } from "./FixesPanel";
import { fixAllBadge } from "./fix-all";
import { useFixAll } from "./useFixAll";
import { AppPreview, type PickedOnPage } from "./AppPreview";
import { useAppPreview } from "./useAppPreview";
import { devUrlFor, pickedLabel } from "./preview-pages";
import { sessionKey, setProjectPinned, useSessionMarks } from "./session-marks";
import { useUnreadViews } from "./session-unread";
import { draftKey, useSessionDrafts } from "./session-drafts";
import { useSessionAttachments } from "./session-attachments";
import { dockGlides, nextDockHeight } from "./dock-height";
import { captureAnchor, restoreAnchor } from "./scroll-anchor";
import { Deck, type DeckPanelId, type DeckProps } from "./Deck";
import { ProjectHealthPanel } from "./ProjectHealthBadge";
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
import { markAppReady } from "./boot";
import "./App.css";
import { queueIdsForBubbles } from "./queued-bubble";
import "./Deck.css";
import { NewProjectModal } from "./NewProjectModal";
import "./Trophies.css";
import "./Studio.css";

const DEFAULT_INPUT_PLACEHOLDER = "Type a message, / commands, @ files, @Ken for help";
const INPUT_PLACEHOLDERS = [
  DEFAULT_INPUT_PLACEHOLDER,
  "Need a second opinion? Ask @Ken",
  "Start with ! to run a command, like !git status",
  "Stuck on what to do next? Ask @Ken",
  DEFAULT_INPUT_PLACEHOLDER,
  "Run tests yourself with !pnpm test, then ask GG to fix them",
  "Want a second set of eyes? Ask @Ken",
  "Unsure how to proceed? Ask @Ken",
  "!ls runs in this project. GG sees the output next message",
  "Need a quick review? Ask @Ken",
] as const;
const RUNNING_INPUT_PLACEHOLDERS = [
  "Agent is working. Add a follow-up if you want",
  "Got another thought? Queue it here",
  "Run a command while you wait, like !git diff",
  "Agent is on it. You can stack the next note",
  "Thinking ahead? Drop the next instruction",
  "Keep going. Your next message will queue up",
  "Check something yourself with !, it won't interrupt GG",
] as const;
const INPUT_PLACEHOLDER_INTERVAL_MS = 12_000;
const PLACEHOLDER_SHUFFLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const PLACEHOLDER_SHUFFLE_FRAMES = 18;
const PLACEHOLDER_SHUFFLE_FRAME_MS = 24;

// Info row shown when a video attachment is sent to a model without native
// video analysis. Shared by the live send path and history restore so the
// resumed transcript matches the live one exactly.
const VIDEO_CAPABILITY_WARNING =
  "This model can't watch video directly. The agent can still extract frames or audio with ffmpeg if needed — switch to a video-capable model (Kimi, MiniMax, MiMo) for native video analysis.";

function shufflePlaceholderFrame(target: string, frame: number): string {
  const revealCount = Math.ceil((target.length * frame) / PLACEHOLDER_SHUFFLE_FRAMES);
  return Array.from(target, (char, index) => {
    if (index < revealCount || /\s|[.,?/@!]/.test(char)) return char;
    const pick = Math.floor(Math.random() * PLACEHOLDER_SHUFFLE_CHARS.length);
    return PLACEHOLDER_SHUFFLE_CHARS[pick];
  }).join("");
}

// `/schedule` lives in the webview, not the sidecar's command registry: it
// registers a recurring timer instead of prompting the agent. Declared here so
// the palette can still discover it alongside the real slash commands.
const SCHEDULE_COMMAND: SlashCommand = {
  name: "schedule",
  aliases: ["sched"],
  description: "Run a prompt on a repeating schedule — <prompt> | 15m | [times]",
  source: "built-in",
};

export type { Item, TranscriptImage } from "./transcript-item";

/** A session's title for the sidebar and title row: its first prompt, one line. */
/** What the title row shows of a clicked session before its state loads. */
interface OpeningHead {
  cwd: string;
  sessionPath: string | null;
  title: string | null;
  chatAgent?: SidebarSession["chatAgent"];
}

/** None for a goal: its row reads "Goal" and its own name once it loads. */
function openingHeadOf(session: SidebarSession, project: SidebarProject): OpeningHead | undefined {
  if (session.goal) return undefined;
  return {
    cwd: project.path,
    sessionPath: session.path,
    title: session.title || null,
    chatAgent: session.chatAgent,
  };
}

function sessionTitleOf(prompt: string | null | undefined): string {
  const text = prompt?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return "New session";
  const chars = Array.from(text);
  return chars.length <= 60 ? text : `${chars.slice(0, 60).join("").trimEnd()}\u2026`;
}

/** " in <folder>" for a suggestion's wording, or nothing. */
function folderNameOf(cwd: string | undefined): string {
  const name = cwd?.split(/[\\/]/).filter(Boolean).pop();
  return name ? ` in ${name}` : "";
}

/** A mode's last session in a window: where its rail key goes back to. */
interface LastModeSession {
  mode: WorkspaceMode;
  cwd: string;
  sessionPath: string;
  chatAgent?: AgentState["chatAgent"];
}

/** The last few sessions this window showed, painted at once when switched back to. */
const transcriptCache = createTranscriptCache<Item>(5);

/**
 * The transcript rows for a session's saved history (the agent's /history, or a
 * preview of it read before the session opens): what reopening shows, 1:1 with live.
 */
function itemsFromHistory(
  history: readonly HistoryEntry[],
  pendingShellRuns: Parameters<typeof shellItemFromHistory>[2],
): Item[] {
  const rows = collapseSecurityRows(
    history.map((h): Item => {
      // Tool-produced images (screenshots, generate_image) — reconstructed
      // from persisted ImageContent blocks, downsampled by the sidecar.
      if (h.toolImages && h.toolImages.length > 0)
        return {
          kind: "images",
          id: nextId(),
          images: h.toolImages.map((img) => ({ src: img.src, path: img.path })),
        };
      // Sub-agent delegation group — reconstructed from persisted tool_call
      // + tool_result pairing. toolUseCount/activities aren't persisted, so
      // the resumed feed shows agent name + status only.
      if (h.subagentGroup && h.subagentGroup.length > 0)
        return {
          kind: "subagent_group",
          id: nextId(),
          agents: h.subagentGroup.map((a, i) => ({
            toolCallId: `history-${i}`,
            agentName: a.agentName,
            status: a.status,
            activities: [],
            toolUseCount: a.toolUseCount,
            tokenUsage: { input: 0, output: 0 },
          })),
        };
      if (h.hook) return { kind: "hook", id: nextId(), hook: h.hook };
      // A resumed compacted session shows the quiet compaction notice in
      // place of the raw summary body (counts aren't persisted).
      if (h.compacted)
        return {
          kind: "compaction",
          id: nextId(),
          status: "done",
          originalCount: h.compactionCounts?.originalCount,
          newCount: h.compactionCounts?.newCount,
        };
      // Persisted display-only markers: plan-mode banner, task header,
      // error rows, and the video-capability info row — all rendered
      // identically to their live counterparts.
      if (h.plan) return { kind: "plan", id: nextId(), reason: h.plan.reason };
      if (h.task) return { kind: "task", id: nextId(), title: h.task.title };
      if (h.error) {
        return {
          kind: "error",
          id: nextId(),
          ...readChatError({ ...h.error }, h.error.scope, true),
        };
      }
      if (h.security)
        return {
          kind: "security",
          id: nextId(),
          rule: h.security.rule,
          target: h.security.target,
        };
      if (h.infoKind === "video_warning")
        return { kind: "info", id: nextId(), text: VIDEO_CAPABILITY_WARNING };
      if (h.shell) return shellItemFromHistory(h.shell, nextId(), pendingShellRuns);
      if (h.checkoutNotice) return { kind: "info", id: nextId(), text: h.checkoutNotice };
      if (h.stopped) return { kind: "info", id: nextId(), text: stoppedText(h.stopped.source) };
      if (h.prCard) return prCardItem(h.prCard, nextId());
      // Ken "Send to GG Coder" prompts: restore the shimmer label, not the
      // full prompt body (matches live).
      if (h.kenSent && h.role === "user")
        return { kind: "user", id: nextId(), text: h.text, at: h.at, kenSent: true };
      // Persisted Ken (mentor) turns: his reply restores as a Ken bubble,
      // the `@Ken` question as a Ken-tinted user bubble (matches live).
      if (h.ken && h.role === "assistant") return { kind: "ken", id: nextId(), text: h.text };
      if (h.ken && h.role === "user")
        return { kind: "user", id: nextId(), text: h.text, ken: true };
      // Persisted autopilot verdict marker: render identically to the
      // live item so a resumed session never shows the raw verdict text
      // (e.g. "ALL_CLEAR") the model actually replied with.
      if (h.autopilot)
        return {
          kind: "autopilot",
          id: nextId(),
          phase: h.autopilot.phase,
          reason: h.autopilot.reason,
          body: h.autopilot.body,
          copySeed: h.autopilot.copySeed,
        };
      if (h.role !== "user") return { kind: h.role, id: nextId(), text: h.text, at: h.at };
      // App-button prompts (e.g. "Initialize Git") were shown live as a
      // friendly shimmer label, not the expanded body. The label is
      // webview-only, so recover it from the restored prompt text. Slash
      // commands are already collapsed to `/name` by the sidecar (h.command).
      const label = !h.command ? recoverPromptLabel(h.text) : null;
      // Recover @-referenced files appended to the prompt so resumed
      // sessions show the same file chips (and clean text) as when sent.
      const parsed = !h.command && label === null ? parseReferencedFiles(h.text) : null;
      return {
        kind: "user",
        id: nextId(),
        text: parsed ? parsed.text : h.text,
        ...(h.at !== undefined ? { at: h.at } : {}),
        command: h.command || label !== null,
        ...(label !== null ? { label } : {}),
        images: h.images && h.images.length > 0 ? h.images : undefined,
        ...(h.attachments && h.attachments.length > 0 ? { attachments: h.attachments } : {}),
        ...(parsed && parsed.files.length > 0 ? { files: parsed.files } : {}),
        ...(h.enhancements && h.enhancements.length > 0 ? { enhancements: h.enhancements } : {}),
        ...(h.prAnswer ? { prAnswer: h.prAnswer } : {}),
      };
    }),
  );
  // The same PR opened again in a later run keeps only its newest card.
  return latestPrCards(rows);
}

function App(): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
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
  const { kenRunning, kenTokens, kenRunStartTs, handleKenEvent } = useKenMentor({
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
  const { snapshot: progress, levelUp, levelUpNonce, levelUpOrigin } = useProgress();
  const trophies = useTrophies();
  const [, setRankCelebrateNonce] = useState<string | null>(null);
  const [xpChips, setXpChips] = useState<Array<{ id: string; label: string }>>([]);
  const lastProgressXpRef = useRef<number | null>(null);
  // "LEVEL 12" over the chat when a level is reached.
  const [levelNotice, setLevelNotice] = useState<{ key: string; label: string } | null>(null);
  const [input, setInput] = useState("");
  // An element picked in the preview panel: a chip in the composer until the next send.
  const [previewPick, setPreviewPick] = useState<PickedOnPage | null>(null);
  const [shellSuggestions, setShellSuggestions] = useState<ShellSuggestion[]>([]);
  const [shellIndex, setShellIndex] = useState(0);
  // The input the `!` picker was closed for (Esc or a pick); it reopens on edit.
  const [shellMenuDismissedFor, setShellMenuDismissedFor] = useState<string | null>(null);
  // The input the user last moved the picker's highlight for (↑/↓).
  const [shellNavigatedFor, setShellNavigatedFor] = useState<string | null>(null);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [displayPlaceholder, setDisplayPlaceholder] = useState(DEFAULT_INPUT_PLACEHOLDER);
  const displayPlaceholderRef = useRef(DEFAULT_INPUT_PLACEHOLDER);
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
  const [queuedMessages, updateQueuedMessages] = useState<QueuedMessage[]>([]);
  const [state, setState] = useState<AgentState | null>(null);
  // The clicked session's folder and title, for the title row while its state loads.
  const [openingHead, setOpeningHead] = useState<OpeningHead | null>(null);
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
  const [running, setRunning] = useState(false);
  // Last composer keystroke (0 = none since this chat opened). The first
  // keystroke after opening or a >4 min idle pause prewarms the prompt cache.
  const lastKeystrokeAtRef = useRef(0);
  // Whether a run has completed in this window. Drives the ambient glow's
  // "done" state, which PERSISTS until the next run starts — the window really
  // is finished until you ask for something else (see window-glow.ts).
  const [hasFinishedRun, setHasFinishedRun] = useState(false);
  // That run was stopped (Esc, Stop): the sidebar marks it × rather than ✓.
  const [lastRunStopped, setLastRunStopped] = useState(false);

  // Stable per window: seeded off the label, so a tiled grid never shows the
  // same glow twice, and a given window keeps its placement across reloads.
  const glowStyle = useMemo(() => glowVars(glowPlacement(windowLabel)), []);
  const glowState = glowStateFor(running, hasFinishedRun);

  // Watching the `running` flag keeps this in one place rather than threaded
  // through every path that can end a run (finish, cancel, error). No timers:
  // the state is durable, so there is nothing to retire.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running) {
      wasRunning.current = true;
      setHasFinishedRun(false);
      setLastRunStopped(false);
      return;
    }
    if (!wasRunning.current) return;
    wasRunning.current = false;
    setHasFinishedRun(true);
  }, [running]);
  const cancelling = state?.runState === "cancelling";
  const requestCancel = useCallback(
    (source: StopSource) => {
      if (cancelling) return;
      void cancel(source).catch(() => {
        // Native/sidecar transport failures may prevent the SSE cancel_failed
        // frame; restore the owned-running affordance so retry remains possible.
        setState((previous) =>
          previous ? { ...previous, running: true, runState: "running" } : previous,
        );
        setRunning(true);
        setStatus("cancellation failed; agent still running");
      });
    },
    [cancelling],
  );
  const [status, setStatus] = useState("connecting to agent\u2026");
  const [liveToolFeed, updateLiveToolFeed] = useState<LiveToolEntry[]>([]);
  const setLiveToolFeed = useCallback(
    (update: Parameters<typeof updateLiveToolFeed>[0]) => {
      if (performance.now() >= openSettleUntilRef.current) chatLayout.capture();
      updateLiveToolFeed(update);
    },
    [chatLayout],
  );
  const setQueuedMessages = useCallback(
    (update: Parameters<typeof updateQueuedMessages>[0]) => {
      if (performance.now() >= openSettleUntilRef.current) chatLayout.capture();
      updateQueuedMessages(update);
    },
    [chatLayout],
  );
  const [tokens, setTokens] = useState(0);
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
  // Approved-plan progress for the activity bar: total steps + completed set.
  const [planTotal, setPlanTotal] = useState(0);
  const [planDone, setPlanDone] = useState<Set<number>>(new Set());
  // Refs mirror the plan progress state for the memoized SSE event handler,
  // which intentionally does not re-capture React state on every render.
  const planTotalRef = useRef(0);
  const planDoneRef = useRef<Set<number>>(new Set());
  // Approval-time count kept only as a compatibility fallback for an older
  // sidecar whose session_reset has no canonical live-file total.
  const pendingPlanTotalRef = useRef<number | null>(null);
  // An Accept waiting on its session_reset, whose row then leads the fresh transcript.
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
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingStartTs, setThinkingStartTs] = useState<number | null>(null);
  const [thinkingAccumMs, setThinkingAccumMs] = useState(0);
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
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [fileMatches, setFileMatches] = useState<FileHit[]>([]);
  const [fileIndex, setFileIndex] = useState(0);
  // Files referenced via `@`, tracked as chips (NOT left in the input text).
  // Their paths are appended to the prompt on submit.
  const [mentionedPaths, setMentionedPaths] = useState<string[]>([]);
  // Footer extras mirrored from the sidecar: live background tasks and the
  // running context-window usage (input-side tokens of the latest turn).
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [contextTokens, setContextTokens] = useState(0);
  // Project task list (the agent's `tasks` tool store), shown in the deck.
  // Updated live via the `tasks_list` SSE event while a run-all sweep advances.
  const [projectTasks, setProjectTasks] = useState<ProjectTask[]>([]);
  // What has taken the message box's place in the deck, if anything.
  const [deckPanel, setDeckPanel] = useState<DeckPanelId | null>(null);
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
  // The chat never leaves the screen for the checklist any more.
  const chatView = useMemo(() => ({ visible: true }), []);
  // The window shell: which screen shows before a session is chosen, the
  // reopened picker, the workspace mode, and the sidebar (useShell.ts).
  const shell = useShell();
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
  // Each session keeps its own unsent message box text.
  useSessionDrafts(needsProject ? null : draftKey(state, windowLabel), input, setInput);
  useSessionAttachments(
    needsProject ? null : draftKey(state, windowLabel),
    attachments,
    setAttachments,
  );
  const rawProjectHealth = state?.projectHealth;
  const projectHealth = useMemo(
    () => (workspaceMode === "code" ? parseProjectHealth(rawProjectHealth) : null),
    [workspaceMode, rawProjectHealth],
  );
  // False until the boot-time workspace-restore check resolves.
  const [restoreChecked, setRestoreChecked] = useState(false);
  // Bumped on each workspace/session choice to force re-hydration.
  const [hydrateNonce, setHydrateNonce] = useState(0);
  const { activity, handleActivityEvent } = useTaskActivity(hydrateNonce);
  // New-session confirmation modal + in-flight guard.
  const [confirmNewSession, setConfirmNewSession] = useState(false);
  /** The added folder being removed right now (Remove folder panel). */
  const [removingFolder, setRemovingFolder] = useState<string | null>(null);
  const [newSessionBusy, setNewSessionBusy] = useState(false);
  const { exporting, exportTranscript } = useTranscriptExport();
  const {
    appUpdate,
    showTraySettings,
    homeRefreshSignal,
    setHomeRefreshSignal,
    closeTraySettings,
  } = useTrayIntents({
    // Called only after mount, once these (below) exist.
    onNewChat: () => openFresh("chat"),
    onNewCode: () => showCodeHome(),
  });
  // Initialize-git modal (shown via the top-right button when not yet a repo).
  const [showInitGit, setShowInitGit] = useState(false);
  // True once the initial hydrate (state + models + commands + history) has
  // settled for the current project/session. Gates the footer + chrome so they
  // reveal fully-formed in one pass instead of popping in piecemeal (cwd, git,
  // thinking, model each arriving separately would reflow the bar mid-load).
  const [hydrated, setHydrated] = useState(false);
  // While a switch loads the next session, the deck shown for the one being left
  // (see keepDeck): its rail and status line change once, when the next lands.
  const [frozenDeck, setFrozenDeck] = useState<React.ReactElement<DeckProps> | null>(null);
  const freezeSeqRef = useRef(0);
  // The session opening has no messages (its preview said so): its empty view
  // shows at once instead of a skeleton.
  const [openingEmpty, setOpeningEmpty] = useState(false);
  // The restored session's chat is on screen from its preview (the splash can lift).
  const [bootShown, setBootShown] = useState(false);
  const hydratedRef = useRef(false);
  useLayoutEffect(() => {
    hydratedRef.current = hydrated;
  }, [hydrated]);
  // This window's code session while nothing's been sent in it: its file has no
  // messages yet, so no sidebar list has it once the window leaves.
  const unsentSession: ParkedSession | null =
    hydrated &&
    !needsProject &&
    workspaceMode === "code" &&
    state &&
    !state.goal &&
    state.sessionPath &&
    items.length === 0
      ? { cwd: state.cwd, sessionPath: state.sessionPath }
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
  // NOTE: the build-session event machine's private refs (streaming bubble id,
  // rAF buffer, per-run accumulators, sub-agent / compaction group ids) now live
  // inside the useAgentEvents hook. Only the cross-cutting refs that App's render
  // + other handlers also touch (stateRef above, the plan refs + stickToBottom
  // below) stay here and are passed into the hook.

  const {
    stickToBottomRef,
    lastScrollTopRef,
    noteTranscriptViewport,
    scrollToBottom,
    maybeScrollToBottom,
    following,
    windowStart,
    visibleItems,
    firstNewId,
    windowRef,
    askPlace,
    newMarkerRef,
    onTranscriptScroll,
    onTranscriptWheel,
    jumpToLatest,
    jumpToNew,
    jumpToAsk,
  } = useTranscriptScroll({ items, scrollRef, chatLayout });
  // A long reopened conversation paints its newest rows first.
  // The newest rows fill the view once they reach a screen past its top (an unmeasured view counts as full).
  const transcriptFilled = useCallback((): boolean => {
    const el = scrollRef.current;
    return !el || el.clientHeight === 0 || el.scrollHeight >= el.clientHeight * 1.5;
  }, [scrollRef]);
  const mountedItems = useTailFirst(
    visibleItems,
    transcriptEpoch,
    maybeScrollToBottom,
    transcriptFilled,
  );
  // Each plan row's decision, so its PLAN MODE banner can turn into the outcome.
  const planOutcomeById = useMemo(() => planOutcomes(items), [items]);
  const timeMarkerById = useTimeMarkers(items);
  const finalReplyIds = useFinalReplies(items, running);
  const prAnswerById = useMemo(() => prCardAnswers(items), [items]);

  const setDragOverActive = useDragOverlay({ isFileDragOver, setIsFileDragOver });

  const insertDroppedFolderPaths = useCallback((paths: string[]): void => {
    if (paths.length === 0) return;
    const text = paths.join(" ");
    const append = (prev: string): string => {
      if (!prev.trim()) return text;
      return `${prev}${/\s$/.test(prev) ? "" : " "}${text}`;
    };
    setInput(append);
    // A live enhancement's `plain` is the current draft, so the same append
    // re-anchors its highlights; a stale one is discarded on the next edit/send.
    setEnhancement((current) =>
      current ? followDraftEdit(current, current.plain, append(current.plain)) : null,
    );
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const showXpChip = useCallback((label: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    playSound("xp");
    setXpChips((chips) => [...chips.slice(-2), { id, label }]);
    window.setTimeout(() => {
      setXpChips((chips) => chips.filter((chip) => chip.id !== id));
    }, 1700);
  }, []);

  useEffect(() => {
    if (!progress) return;
    const previous = lastProgressXpRef.current;
    lastProgressXpRef.current = progress.xp;
    if (previous == null) return;
    const gained = progress.xp - previous;
    // Chip + sound only in the window whose run earned the XP — other windows
    // still receive the frame (badge/percent update) but stay quiet.
    if (gained > 0 && progress.origin) showXpChip(`+${gained} XP`);
  }, [progress, showXpChip]);

  useEffect(() => {
    if (!levelUp || !levelUpNonce) return;
    toast(`Level ${levelUp.to}: ${levelUp.rankName}`, "success", 5200);
    // Rank-up visuals show everywhere; the sound only plays in the earning window.
    if (levelUpOrigin) playSound("levelUp");
    setRankCelebrateNonce(levelUpNonce);
    const clearRank = window.setTimeout(() => setRankCelebrateNonce(null), 2400);
    setLevelNotice({ key: levelUpNonce, label: `LEVEL ${levelUp.to}` });

    return () => {
      window.clearTimeout(clearRank);
    };
  }, [levelUp, levelUpNonce, levelUpOrigin]);

  // Re-pin to the bottom before every paint — but only while pinned. The live
  // tool panel + activity bar (.liveregion) grow/shrink below the transcript as
  // tools run and finish; since the transcript is a flexible sibling, that
  // growth steals height from it and would leave the newest content (often the
  // just-sent user prompt) scrolled under the fold. Keying this layout effect on
  // the live-region's height inputs (tool feed, run state, done status) AND
  // `items` re-pins synchronously after layout but before paint, so the prompt
  // is never hidden. useLayoutEffect runs before paint, so this pass never
  // flashes; animated chrome growth is caught by the ResizeObserver below. The
  // stick-to-bottom gate keeps it from yanking the view away while the user is
  // scrolled up reading mid-stream.
  useLayoutEffect(() => {
    maybeScrollToBottom();
  }, [items, windowStart, liveToolFeed, running, doneStatus, queuedCount, maybeScrollToBottom]);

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
  const transcriptRoRef = useRef<ResizeObserver | null>(null);
  const transcriptAnchorOffRef = useRef<(() => void) | null>(null);
  const attachTranscript = useCallback(
    (el: HTMLDivElement | null) => {
      scrollRef.current = el;
      if (el) {
        lastScrollTopRef.current = el.scrollTop;
        noteTranscriptViewport(el);
      }
      transcriptRoRef.current?.disconnect();
      transcriptRoRef.current = null;
      transcriptAnchorOffRef.current?.();
      transcriptAnchorOffRef.current = null;
      if (!el || typeof ResizeObserver === "undefined") return;
      // Where the reader is, so a resize that reflows the text keeps it there
      // (WebKit has no CSS scroll anchoring).
      let anchor = captureAnchor(el);
      const remember = (): void => {
        anchor = captureAnchor(el);
      };
      el.addEventListener("scroll", remember, { passive: true });
      const ro = new ResizeObserver(() => {
        if (!stickToBottomRef.current && restoreAnchor(el, anchor))
          lastScrollTopRef.current = el.scrollTop;
        // Record the new size here too: a resize with no scroll event would
        // otherwise make the reader's next scroll read as layout.
        noteTranscriptViewport(el);
        if (chatLayout.resized()) maybeScrollToBottom();
        remember();
      });
      ro.observe(el);
      transcriptRoRef.current = ro;
      // A row that grows after the pin (a late layout, an effect's render, an
      // image) re-pins before that frame paints, so a chat at the bottom never
      // shows a frame short of it and then slides up.
      const rows = new ResizeObserver(() => maybeScrollToBottom());
      for (const child of el.children) rows.observe(child);
      const added = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) if (node instanceof Element) rows.observe(node);
          for (const node of record.removedNodes) if (node instanceof Element) rows.unobserve(node);
        }
      });
      added.observe(el, { childList: true });
      transcriptAnchorOffRef.current = () => {
        el.removeEventListener("scroll", remember);
        rows.disconnect();
        added.disconnect();
      };
    },
    [maybeScrollToBottom, chatLayout, lastScrollTopRef, noteTranscriptViewport, stickToBottomRef],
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
          resizing: document.documentElement.hasAttribute("data-resizing"),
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
  useLayoutEffect(() => {
    restoredRowsRef.current = items.length > 0;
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
  // Restored history stays hidden while it settles, then dissolves in once; a
  // layout effect, so not even its first unsettled frame is painted.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!hydrated || !el) return;
    const fromCache = cachedViewRef.current;
    cachedViewRef.current = false;
    let cancelled = false;
    const fontsReady = document.fonts?.ready;
    void fontsReady?.then(() => {
      if (!cancelled) maybeScrollToBottom();
    });
    if (restoredRowsRef.current && !fromCache) {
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
      if (scrollRef.current && !fromCache) dissolveInVisible(scrollRef.current);
      raf2 = requestAnimationFrame(maybeScrollToBottom);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [hydrated, hydrateNonce, maybeScrollToBottom]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const windowFocused = useWindowFocused();
  const sendDisabled =
    attachmentsLoading ||
    (!input.trim() && attachments.length === 0 && mentionedPaths.length === 0);
  // While a session opens (its state cleared until it loads) the preview and
  // map keep their place: unmounting and remounting them on every switch
  // stalled the very frame the new session appeared in.
  const previewNow = livePreviewAvailable(workspaceMode, needsProject, state);
  const opening = state === null && !needsProject && workspaceMode === "code";
  const [canLivePreview, setCanLivePreview] = useState(previewNow);
  if (!opening && previewNow !== canLivePreview) setCanLivePreview(previewNow);
  const livePreview = useLivePreview(canLivePreview);
  // Cosmetic work only belongs to a focused, visible, empty code composer.
  const animatePlaceholder =
    windowFocused &&
    !needsProject &&
    !showPicker &&
    deckPanel === null &&
    workspaceMode === "code" &&
    input.length === 0;
  const inputPlaceholder = running
    ? RUNNING_INPUT_PLACEHOLDERS[placeholderIndex % RUNNING_INPUT_PLACEHOLDERS.length]
    : INPUT_PLACEHOLDERS[placeholderIndex % INPUT_PLACEHOLDERS.length];
  const setAnimatedPlaceholder = useCallback((text: string) => {
    displayPlaceholderRef.current = text;
    setDisplayPlaceholder(text);
  }, []);
  useEffect(() => {
    if (!animatePlaceholder) return;
    const id = window.setInterval(() => {
      setPlaceholderIndex((i) => i + 1);
    }, INPUT_PLACEHOLDER_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [animatePlaceholder]);
  useEffect(() => {
    if (!animatePlaceholder) {
      setAnimatedPlaceholder(inputPlaceholder);
      return;
    }
    if (displayPlaceholderRef.current === inputPlaceholder) return;

    let frame = 0;
    const id = window.setInterval(() => {
      frame += 1;
      const text =
        frame >= PLACEHOLDER_SHUFFLE_FRAMES
          ? inputPlaceholder
          : shufflePlaceholderFrame(inputPlaceholder, frame);
      setAnimatedPlaceholder(text);
      if (frame >= PLACEHOLDER_SHUFFLE_FRAMES) window.clearInterval(id);
    }, PLACEHOLDER_SHUFFLE_FRAME_MS);
    return () => window.clearInterval(id);
  }, [animatePlaceholder, inputPlaceholder, setAnimatedPlaceholder]);

  const { handleWindowDragEnter, handleWindowDragOver, handleWindowDragLeave, handleWindowDrop } =
    useWindowFileDrop({
      setDragOverActive,
      stageAttachments,
      attachmentGenerationRef,
      insertDroppedFolderPaths,
      addFiles,
    });

  // A chat is titled by its first prompt: the saved one survives compaction,
  // the transcript's covers a new chat before the next state refresh.
  const chatHeaderTitle =
    workspaceMode === "chat"
      ? chatTitle(state?.sessionTitle ?? firstUserPrompt(items) ?? openedTitle)
      : null;

  // Keep the native window title aligned with the visible title-bar context.
  useEffect(() => {
    const fallbackTitle = workspaceProductName(workspaceMode, Boolean(state?.goal));
    const title =
      chatHeaderTitle !== null && !needsProject && !showPicker
        ? `${chatHeaderTitle} · ${fallbackTitle}`
        : !needsProject && !showPicker && state?.goal
          ? `${state.goal.name} · ${fallbackTitle}`
          : !needsProject && !showPicker
            ? formatWorkspaceTitle(
                state?.cwd,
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
    needsProject,
    showPicker,
    state?.cwd,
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
  const autosizeInput = useCallback(() => {
    chatLayout.still(() =>
      autosizeComposer(inputRef.current, scrollRef.current, stickToBottomRef.current),
    );
  }, [chatLayout, stickToBottomRef]);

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
    autosizeInput();
  }, [input, enhanceAnim, autosizeInput]);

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
  // the cap, so re-wrapped lines are clipped rather than scrollable. Only width
  // is acted on; reacting to height would feed our own resize back in as a loop.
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
      inputRoRef.current?.observer.disconnect();
      inputRoRef.current?.cancel();
      inputRoRef.current = null;
      if (!el || typeof ResizeObserver === "undefined") return;
      let lastWidth = el.clientWidth;
      let frame = 0;
      const ro = new ResizeObserver(() => {
        const width = el.clientWidth;
        if (width === lastWidth) return;
        lastWidth = width;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = 0;
          autosizeInput();
        });
      });
      ro.observe(el);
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

  // Keyboard shortcuts for multi-window navigation.
  //   Cmd/Ctrl+N         → new project window
  //   Cmd/Ctrl+`          → cycle forward through windows (reading order)
  //   Cmd/Ctrl+Shift+`    → cycle backward
  //   Cmd/Ctrl+Shift+A    → auto-arrange all windows into a clean grid
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      // New window: Cmd/Ctrl + N (no Shift/Alt).
      if (e.key.toLowerCase() === "n" && !e.altKey && !e.shiftKey) {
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

  const { windowIndex, windowTotal } = useWindowOrder(inputRef);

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
    refreshShellTrust,
    revokeShellTrust,
    submitShell,
    markShellShared,
    handleShellEvent,
  } = shellRuns;
  const shellActions = useMemo(
    () => ({ confirm: shellRuns.confirm, stop: shellRuns.stop }),
    [shellRuns.confirm, shellRuns.stop],
  );
  const { handleEvent, pushItem, endStreamingText } = useAgentEvents({
    setItems,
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
    setPlanReview,
    setQueuedCount,
    setQueuedMessages,
    setAttachments: clearAttachments,
    setCommands,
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
    onRunEnd: (run) => setLastRunStopped(run.outcome === "cancelled"),
  });

  // The latest event handler, for hydrate: depending on it directly would
  // re-run hydrate (and reload the session) every time the handler changes.
  const handleEventRef = useRef(handleEvent);
  useLayoutEffect(() => {
    handleEventRef.current = handleEvent;
  }, [handleEvent]);

  // Run the connect/ready flow against the current sidecar and hydrate state,
  // models, and commands. Re-invoked after a project switch respawns the
  // sidecar (its port changes, so we re-wait for readiness).
  const hydrate = useCallback(async (): Promise<void> => {
    const generation = ++hydrateGenerationRef.current;
    readyRef.current = false;
    setHydrated(false);
    setLiveFromId(Number.POSITIVE_INFINITY);
    setStatus("connecting to agent\u2026");
    setConnectError(null);
    setModelsFailed(false);
    try {
      await waitForReady();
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
      // None of these depend on each other: fetched together, applied in one
      // render. The transcript is fetched explicitly when resuming a session —
      // the webview only sees live SSE events, so past messages aren't pushed.
      const [st, cmds, projectTasks, history] = await Promise.all([
        getState().catch(() => null),
        listCommands(),
        // Project task list for the Tasks modal + nav button.
        listTasks(),
        listHistory(),
      ]);
      if (hydrateGenerationRef.current !== generation) return;
      // Everything the session brought, applied as one transition with the
      // reveal in `finally`: one commit (rows, state and chrome together, so
      // nothing paints half-loaded), its render split across frames.
      startTransition(() => {
        if (st) {
          setState(st);
          for (const message of takeNewBlockedSkillMessages(st.blockedSkills, localStorage)) {
            toast(message, "warning", 8000);
          }
          for (const message of takeNewSecurityNotices(st.installedThreats, localStorage)) {
            toast(message, "warning", 12000);
          }
          setRunning(st.running);
          setStatus(st.runState === "cancelling" ? "cancelling..." : "ready");
          // The stream's `ready` frame usually lands before a switch clears this
          // window's view, so this answer is applied the same way: run progress,
          // plan steps, plan review, Ken, background processes.
          if (hydrateGenerationRef.current === generation) {
            handleEventRef.current({ type: "ready", data: { ...st, fromState: true } });
          }
        } else {
          setConnectError("Couldn't read this session from the agent.");
        }
        if (cmds.length > 0) setCommands(cmds);
        setProjectTasks(projectTasks);
        const pendingShellRuns = Array.isArray(st?.pendingShellRuns) ? st.pendingShellRuns : [];
        void refreshShellTrust();
        if (history.length > 0) {
          // A freshly hydrated session lands at the bottom (newest message).
          stickToBottomRef.current = true;
          // Seed ↑/↓ recall from the resumed prompts (chronological), so history
          // works after reopening a session — not just within the live one. App-
          // button prompts (shimmer labels) weren't typed by the user, so skip
          // them; everything else the user actually entered is included.
          promptHistoryRef.current = history
            .filter((h) => h.role === "user" && !(!h.command && recoverPromptLabel(h.text)))
            .map((h) => {
              const parsed = !h.command ? parseReferencedFiles(h.text) : null;
              return (parsed ? parsed.text : h.text).trim();
            })
            .filter((t, i, a) => t.length > 0 && a[i - 1] !== t);
          // Already on screen from its preview, unchanged: keep those rows, so
          // nothing redraws (or moves) as the session finishes opening.
          const shown = shownHistoryRef.current;
          shownHistoryRef.current = null;
          const unchanged =
            shown !== null &&
            pendingShellRuns.length === 0 &&
            JSON.stringify(shown) === JSON.stringify(history);
          if (!unchanged) {
            // A reloaded transcript gives every worker a new row key; the goal
            // header's tally starts again from it (see tallySource).
            setTranscriptEpoch((epoch) => epoch + 1);
            setItems(itemsFromHistory(history, pendingShellRuns));
          }
        } else if (cachedViewRef.current) {
          setItems([]);
        }
        // History keeps a question's tool call but not its card: put back the
        // ones the agent is still waiting on.
        const openAsks = parseOpenAskPrompts(st?.openAskPrompts);
        if (openAsks.length > 0 && hydrateGenerationRef.current === generation) {
          setItems((prev) => withOpenAsks(prev, openAsks, (ask) => askItemFor(ask, nextId())));
        }
        // Messages still queued for the agent aren't in history yet: show them
        // as queued bubbles again, as they were before the window switched away.
        const queue = parseQueued(st?.queued);
        if (queue && queue.messages.length > 0 && hydrateGenerationRef.current === generation) {
          setItems((prev) => [
            ...prev,
            ...queue.messages.map((m): Item => ({
              kind: "user",
              id: nextId(),
              text: m.text,
              command: false,
              queued: true,
            })),
          ]);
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
      if (hydrateGenerationRef.current === generation)
        startTransition(() => {
          setLiveFromId(lastIssuedId() + 1);
          setOpeningEmpty(false);
          setHydrated(true);
          setFrozenDeck(null);
        });
    }
  }, [stickToBottomRef, refreshShellTrust, setItems]);

  // A switch underway (its id): the view already shows the session being
  // opened, so the old session's last events are not this view's.
  const switchingRef = useRef<number | null>(null);
  const switchSeqRef = useRef(0);
  // The preview history on screen while its session opens, to compare with what loads.
  const shownHistoryRef = useRef<readonly HistoryEntry[] | null>(null);
  useEffect(() => {
    const unsub = subscribe((event) => {
      if (switchingRef.current === null) handleEvent(event);
    });
    return () => unsub();
  }, [handleEvent]);

  // Re-read the slash commands: each workspace root brings its own
  // `.gg/commands` (a goal's attached repos, `/add-dir`). An answer from a
  // superseded hydrate (project switch) is dropped.
  const refreshCommands = useCallback((): void => {
    const generation = hydrateGenerationRef.current;
    void listCommands().then((cmds) => {
      if (hydrateGenerationRef.current === generation && cmds.length > 0) setCommands(cmds);
    });
  }, []);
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
    void restoreTarget()
      .then((target) => {
        if (target) {
          setWorkspaceMode(target.mode);
          // No crossfade on boot: there's no previous screen to fade from.
          resetForChosenProject();
          // Its chat shows as soon as the daemon can read it, before the
          // window's own session has started.
          const restored = target.sessionPath;
          if (restored)
            void prefetchPreview(restored, target.cwd, false).then((history) => {
              if (!history || history.length === 0 || hydratedRef.current) return;
              cachedViewRef.current = true;
              shownHistoryRef.current = history;
              setTranscriptEpoch((epoch) => epoch + 1);
              setItems((prev) => (prev.length === 0 ? itemsFromHistory(history, []) : prev));
              setBootShown(true);
            });
        }
      })
      .finally(() => setRestoreChecked(true));
    // Mount-only: the native target remains stable for this window's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Only the main window auto-connects to its default project. Secondary
    // (project-*) windows show the picker first and connect on selection.
    // hydrateNonce forces a re-run when re-selecting a session in an already-
    // connected window (needsProject stays false there).
    if (!needsProject) void hydrate();
  }, [needsProject, hydrate, hydrateNonce]);

  // The launch splash lifts once the first real page is showing: Home, or the
  // restored session (or its connect error) once hydrated.
  useEffect(() => {
    if (restoreChecked && (needsProject || hydrated || bootShown)) markAppReady();
  }, [restoreChecked, needsProject, hydrated, bootShown]);

  // Open Tasks in the deck, refreshing the list from the sidecar first so it
  // reflects any tasks the agent just added.
  const openTasks = useCallback(() => {
    setDeckPanel("todo");
    void listTasks().then(setProjectTasks);
  }, []);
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

  const handleDeleteTask = useCallback((id: string) => {
    void deleteTask(id).then(setProjectTasks);
  }, []);

  const { notes, handleNotesChange } = useProjectNotes(state?.cwd);

  // Pin Ken to a model (or null → clear the pin, follow GG Coder). The
  // sidecar's ken_model_change broadcast updates state; the .then is just a
  // faster local echo of the same payload.
  function onSelectKenModel(modelId: string | null): void {
    if (state && modelId !== null && state.kenModelOverride && modelId === state.kenModel) return;
    if (state && modelId === null && !state.kenModelOverride) return;
    void switchKenModel(modelId).then((res) => {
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
    void setCritterModel(modelId)
      .then((res) => {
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
    void switchModel(modelId, options).then((res) => {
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

  // Context-window usage percentage for the footer meter. 0 (hidden) until we
  // have both a window size and a real token reading from a completed turn.
  const contextPct =
    state?.contextWindow && contextTokens > 0
      ? Math.min(100, Math.round((contextTokens / state.contextWindow) * 100))
      : 0;

  // Workflow commands matching the current `/prefix` (only while the input is a
  // single `/token` with no space yet). Empty when not in slash mode.
  const slashQuery =
    input.startsWith("/") && !input.includes(" ") ? input.slice(1).toLowerCase() : null;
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
  const slashMatches =
    slashQuery !== null
      ? menuCommands.filter(
          (c) =>
            c.name.toLowerCase().startsWith(slashQuery) ||
            c.aliases.some((a) => a.toLowerCase().startsWith(slashQuery)),
        )
      : [];
  const slashOpen = slashMatches.length > 0;
  // Clamp so a shrinking match list never points past the end.
  const clampedSlashIndex = slashMatches.length > 0 ? slashIndex % slashMatches.length : 0;

  // `@Ken` is the mentor-agent address, not a file mention. When the input leads
  // with it (case-insensitive, word-boundary so `@kennedy.ts` still picks files),
  // Ken is "active": the file picker is suppressed and the input is tinted in
  // Ken's color with a shimmering marker, so it's obvious the message goes to Ken.
  const kenActive = workspaceMode === "code" && /^@ken\b/i.test(input.trimStart());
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
  const mentionOpen = mention !== null && fileMatches.length > 0 && !kenActive && !shellMode;
  const clampedFileIndex = fileMatches.length > 0 ? fileIndex % fileMatches.length : 0;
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

  // Top-right commit affordance. `/commit` is built in (it runs the project's
  // checks, reviews, commits and pushes), so every project gets it; the
  // `/setup-commit` fallback only covers an older sidecar that lacks it.
  const hasCommit = commands.some((c) => c.name === "commit");
  const hasSetupCommit = commands.some((c) => c.name === "setup-commit");
  const commitCommand = hasCommit ? "commit" : hasSetupCommit ? "setup-commit" : null;
  // Until the project is a git repo, setting up commits is pointless — offer
  // "Initialize Git" first (modal collects visibility + repo name, then drives
  // the agent). isGitRepo can be undefined on older sidecars / before hydrate;
  // only treat an explicit `false` as "not a repo".
  const needsGitInit = state?.isGitRepo === false;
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

  function pickSlashCommand(cmd: SlashCommand): void {
    // Fill the input with the command; the user can add args or press Enter.
    const next = `/${cmd.name} `;
    setInput(next);
    setSlashIndex(0);
    // Keep the caret state in sync with the filled text, so an argument hint
    // (e.g. `/schedule`) highlights the right slot instead of a stale offset.
    setCaret(next.length);
    requestAnimationFrame(() => inputRef.current?.focus());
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

  // Detect an active `@`-mention token at the caret: a `@` that starts at a word
  // boundary with no whitespace between it and the caret. Returns the query text
  // after `@` and the `@`'s index, or null when not in a mention.
  function detectMention(text: string, caret: number): { query: string; start: number } | null {
    const before = text.slice(0, caret);
    const at = before.lastIndexOf("@");
    if (at < 0) return null;
    // Must start at the line start or after whitespace.
    const prev = at > 0 ? before[at - 1] : " ";
    if (prev !== undefined && !/\s/.test(prev)) return null;
    const query = before.slice(at + 1);
    // A space ends the token — no mention once the path is followed by a space.
    if (/\s/.test(query)) return null;
    return { query, start: at };
  }

  // Sync the mention picker to the current input + caret on every change.
  function updateMention(text: string, caret: number): void {
    setMention(detectMention(text, caret));
  }

  // Debounced file search whenever the active mention query changes. Skipped when
  // `@Ken` is active so typing `@ken` never spawns a file lookup or picker.
  useEffect(() => {
    if (mention === null || kenActive) {
      setFileMatches([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void searchFiles(mention.query).then((files) => {
        if (!cancelled) {
          setFileMatches(files);
          setFileIndex(0);
        }
      });
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [mention, kenActive]);

  // Pick a file: drop the typed `@query` from the input, add the file as a chip
  // (deduped), and restore the caret where the token was. The path lives in chip
  // state, never in the textarea text.
  function pickMentionFile(file: FileHit): void {
    if (mention === null) return;
    const el = inputRef.current;
    const caret = el?.selectionStart ?? input.length;
    const head = input.slice(0, mention.start);
    const tail = input.slice(caret);
    const next = head + tail;
    setInput(next);
    setEnhancement((current) => followDraftEdit(current, input, next));
    setMentionedPaths((prev) => (prev.includes(file.path) ? prev : [...prev, file.path]));
    setMention(null);
    setFileMatches([]);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(head.length, head.length);
    });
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
  function submitText(
    text: string,
    label?: string,
    opts?: {
      keepInput?: boolean;
      scheduled?: boolean;
      prAnswer?: PrAnswer;
      onError?: (error: unknown) => void;
    },
  ): boolean {
    const trimmed = text.trim();
    // Mid-run this QUEUES as steering, exactly like a typed message (see
    // submit()): the sidecar injects it into the running loop. Dropping it
    // instead would be silent — the folder picker especially, which gives no
    // hint that the directory you just chose went nowhere.
    const disposition = submitDisposition(trimmed, readyRef.current, running);
    if (disposition === "ignore") return false;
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
    pushItem({
      kind: "user",
      id: nextId(),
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
    if (opts?.onError) void sent.catch(opts.onError);
    else void sent;
    return true;
  }

  // Scheduled prompts fire from a ticker that is set up once, so it can't close
  // over this render's `submitText`. The ref keeps the ticker pointed at the
  // current one without re-creating the interval on every render.
  const submitTextRef = useRef(submitText);
  submitTextRef.current = submitText;

  // Return to chat without consuming the draft. Agent setup runs the existing
  // /init workflow; audits require a recorded result, never an inferred pass.
  function handleRunChecklistItem(item: ChecklistEntry): void {
    const setup = item.id === "agent-setup";
    const prompt = setup ? "/init" : item.runPrompt;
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
        message: setup
          ? "Couldn't start /init. Try again."
          : "Couldn't start this check. Try again.",
      });
    };
    if (
      submitText(prompt, setup ? "/init" : `Checking ${item.title}`, {
        keepInput: true,
        onError: failed,
      })
    ) {
      setShowChecklist(false);
    } else {
      failed();
    }
  }

  // Project Health → agent. The prompt (from the sidecar) has the agent check
  // the findings and ask with ask_user before fixing anything. Like a checklist
  // run it leaves the composer draft alone and returns to the chat.
  function reviewProjectHealth(prompt: string, label: string): boolean {
    if (!submitText(prompt, label, { keepInput: true })) return false;
    setDeckPanel(null);
    return true;
  }

  // The ship key's "Ask GG to fix": a failed or blocked commit/push goes to
  // the agent the same way, leaving the draft alone.
  function askAgentFromGit(prompt: string, label: string): boolean {
    if (!submitText(prompt, label, { keepInput: true })) return false;
    setDeckPanel(null);
    return true;
  }

  // A question whose answer the user chose to TYPE rather than click. The next
  // composer submit belongs to it, not to a new prompt.
  const typingAskRef = useRef<{ itemId: number; promptId: string; questionId: string } | null>(
    null,
  );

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
    typingAskRef.current = null;
  }, [setItems]);

  // Which sidecar queue entry each queued bubble is, so the bubble can cancel it.
  const queuedBubbleIds = useMemo(
    () => queueIdsForBubbles(items, queuedMessages),
    [items, queuedMessages],
  );
  // Stable, so passing it doesn't defeat the transcript rows' memo. Queue events
  // own the outcome: a confirmed cancel removes the bubble (useAgentEvents).
  const cancelQueuedMessage = useCallback((id: string) => void cancelQueued(id), []);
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
    [pushItem, endStreamingText, dismissOpenAsks, stickToBottomRef, setItems],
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

  // "Something else" on a question: send the user to the composer they already
  // type in (seeded, when they got here by typing a character) instead of a
  // second input inside the transcript.
  const typeAskInstead = useCallback(
    (itemId: number, promptId: string, questionId: string, seed?: string) => {
      typingAskRef.current = { itemId, promptId, questionId };
      if (seed) setInput((current) => current + seed);
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [],
  );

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
      items.some((item) => item.kind === "ask" && !item.sent && !item.cancelled && !item.deferred),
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
  const goalWorkers = useMemo(
    () => (activeGoalId ? collectFloorAgents(critterGroups) : []),
    [activeGoalId, critterGroups],
  );
  // The header's counts: workers working now, tasks done and failed so far
  // (see goal-progress). Counting starts afresh for each goal.
  // Restarted when the transcript is reloaded (after a daemon restart, say):
  // the tally counts each worker's change by row key, and reloaded rows get
  // new keys (live bug: "6 done, 6 failed" for a goal that ran 3 workers).
  const tallySource = `${activeGoalId ?? ""}:${transcriptEpoch}`;
  const tallyInput = useMemo(
    () => [
      ...goalWorkers.map((worker) => ({
        key: worker.key,
        phase: floorPhase(worker.status),
      })),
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
    setTallyState((prev) => {
      const base = prev.source === tallySource ? prev.tally : EMPTY_TALLY;
      const tally = tallyGoal(base, tallyInput);
      return prev.source === tallySource && tally === prev.tally
        ? prev
        : { source: tallySource, tally };
    });
  }, [tallySource, tallyInput]);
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
    // A switch keeps the left session's deck up, so the key stays put with it.
    hydrated: hydrated || frozenDeck !== null,
    slashOpen,
    mentionOpen,
    scheduleDraft,
  });

  // A send that never reached the agent must not look delivered: drop its
  // bubble, say what happened, and hand the draft back. Anything the user has
  // typed or staged since is never overwritten.
  function restoreFailedSend(
    failed: {
      bubbleId: number;
      draft: string;
      attachments: PendingAttachment[];
      mentionedPaths: string[];
      scope: "error" | "ken_error";
    },
    error: unknown,
  ): void {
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
    setInput((cur) => (cur === "" ? failed.draft : cur));
    if (failed.attachments.length > 0)
      setAttachments((cur) => (cur.length === 0 ? failed.attachments : cur));
    if (failed.mentionedPaths.length > 0)
      setMentionedPaths((cur) => (cur.length === 0 ? failed.mentionedPaths : cur));
  }

  // Submit the current input together with any staged attachments. Images are
  // echoed inline in the user's bubble; all media is sent to the agent.
  function submit(): void {
    if (attachmentReadsRef.current > 0) {
      toast("Attachments are still loading. Please wait.");
      return;
    }
    const trimmed = input.trim();
    // "Type instead" on an open question band parks the answer here: the agent's
    // tool call is blocked on it, so this text is the ANSWER, not a new prompt.
    // Queueing it as steering would leave the tool call hanging until it times
    // out, and the model would never see what the user typed. Only composer
    // sends the user typed count — a command or scheduled prompt firing through
    // submitText() must not consume the answer.
    const typed = typingAskRef.current;
    if (typed && trimmed) {
      chatLayout.capture();
      typingAskRef.current = null;
      setInput("");
      setSlashIndex(0);
      answerAsk(typed.itemId, typed.promptId, { [typed.questionId]: trimmed });
      return;
    }
    if (!readyRef.current) return;
    if (!trimmed && attachments.length === 0 && mentionedPaths.length === 0) return;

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
        draft: input,
        attachments: [],
        mentionedPaths,
        scope: "ken_error" as const,
      };
      pushItem({ kind: "user", id: kenBubbleId, text: trimmed, ken: true });
      setInput("");
      setSlashIndex(0);
      setMention(null);
      setMentionedPaths([]);
      setEnhancement(null);
      void sendKenPrompt(question).catch((e: unknown) => restoreFailedSend(kenFailed, e));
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
    // A picked element rides as meta: the agent gets its context, the bubble a chip.
    const pick = previewPick;
    const pickMeta: PromptMeta | undefined = pick
      ? {
          livePreview: {
            url: devUrlFor(pick.url, appPreview.status?.target),
            element: pick.element,
            inApp: true,
          },
        }
      : undefined;
    const withPick = (chips: AttachmentChip[] | undefined): AttachmentChip[] | undefined =>
      pick ? [...(chips ?? []), { kind: "file", name: pickedLabel(pick.element) }] : chips;
    // Referenced files are appended to the prompt as a small block so the agent
    // knows which paths to read; they aren't shown in the user's bubble text.
    const prompt =
      mentionedPaths.length > 0 ? appendReferencedFiles(trimmed, mentionedPaths) : trimmed;
    const bubbleId = nextId();
    const failed = {
      bubbleId,
      draft: input,
      attachments,
      mentionedPaths,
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
    pendingPrAnswerRef.current = null;
    const prAnswer =
      armed && items.some((it) => it.kind === "pr_card" && it.pr.url === armed.url)
        ? armed
        : undefined;
    const meta: PromptMeta | undefined =
      sentEnhancements || pickMeta || prAnswer
        ? {
            ...(sentEnhancements ? { enhancements: sentEnhancements } : {}),
            ...pickMeta,
            ...(prAnswer ? { prAnswer } : {}),
          }
        : undefined;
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
        text: trimmed,
        at: Date.now(),
        command: isWorkflowCommand(trimmed),
        images: queuedImgs.length > 0 ? queuedImgs : undefined,
        attachments: withPick(attachmentChips(attachments)),
        files: mentionedPaths.length > 0 ? mentionedPaths : undefined,
        enhancements: sentEnhancements,
        queued: showsQueuedBubble("queue", supersedesQuestion) ? true : undefined,
        ...(prAnswer ? { prAnswer } : {}),
      });
      setInput("");
      clearAttachments();
      setPreviewPick(null);
      setSlashIndex(0);
      setMention(null);
      setMentionedPaths([]);
      setEnhancement(null);
      void sendPrompt(prompt, queuedWire, meta).catch((e: unknown) => restoreFailedSend(failed, e));
      return;
    }
    const wire = attachments.map(toWire);
    const imgPreviews = attachments.flatMap((a) => (a.previewUrl ? [a.previewUrl] : []));
    pushItem({
      kind: "user",
      id: bubbleId,
      text: trimmed,
      at: Date.now(),
      command: isWorkflowCommand(trimmed),
      images: imgPreviews.length > 0 ? imgPreviews : undefined,
      attachments: withPick(attachmentChips(attachments)),
      files: mentionedPaths.length > 0 ? mentionedPaths : undefined,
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
    // Capture the approved plan's step count BEFORE the IPC — accepting starts a
    // fresh session on the sidecar, whose session_reset broadcast nulls
    // planReview (and clears the transcript + counters) here.
    const reviewed = planReview;
    const epoch = switchEpochRef.current;
    const nextPlanTotal = reviewed ? countPlanSteps(reviewed) : 0;
    // Stash a fallback for older sidecars. The current sidecar puts its canonical
    // live-file count directly on session_reset, which wins over this snapshot.
    pendingPlanTotalRef.current = nextPlanTotal;
    pendingPlanDecisionRef.current = "accepted";
    // Accept the plan, then "implement it now", in ONE call pinned to this
    // session: the sidecar wipes the planning conversation into a FRESH session
    // (so the build doesn't carry all the plan-mode research), bakes the
    // approved plan into its system prompt, and the build starts. A separate
    // prompt after the await reached whichever conversation was open by then.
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
      setConfirmNewSession(false);
    } catch {
      // Surface nothing extra — agent.ts logged it; keep the modal open.
    } finally {
      setNewSessionBusy(false);
    }
  }

  // Re-point this window at a freshly chosen project: clear the old transcript
  // and force a re-hydrate against the new sidecar. Bumping the nonce re-runs
  // the hydrate effect even when needsProject is already false (switching
  // sessions from the reopened picker), which flipping the boolean alone won't.
  function onProjectChosen(): void {
    // Picker → workspace switches like every other screen change (showScreen).
    showScreen(resetForChosenProject);
  }
  // The Git panel's branch picker put this window's branch in its own
  // worktree (other windows share this folder): re-open there, same conversation.
  async function moveToWorktree(cwd: string, sessionPath: string | null): Promise<void> {
    await selectProject(cwd, sessionPath ?? undefined);
    setDeckPanel(null);
    onProjectChosen();
  }
  /** `nextSessionPath`: the session opening, painted at once if this window showed it lately. */
  function resetForChosenProject(
    nextSessionPath?: string,
    /** `preview`: the transcript to show at once; `deferLoad`: the caller loads it once the switch lands; `head`: the title row meanwhile. */
    opts: { preview?: readonly Item[]; deferLoad?: boolean; head?: OpeningHead } = {},
  ): void {
    // A load still under way belongs to the session being left: drop its answer.
    hydrateGenerationRef.current++;
    setOpeningHead(opts.head ?? null);
    // Keep the loaded deck on screen until the next session lands, instead of an
    // empty rail (model "…", no branch, no context key) refilling a moment later.
    // A slow load lets go after a second rather than show the old session for long.
    const freeze = ++freezeSeqRef.current;
    setFrozenDeck(hydrated ? lastDeck : null);
    window.setTimeout(() => {
      if (freezeSeqRef.current === freeze) setFrozenDeck(null);
    }, DECK_FREEZE_MAX_MS);
    const left = unsentSession;
    if (left && left.sessionPath !== nextSessionPath)
      setParkedNew((p) => (p.some((s) => s.sessionPath === left.sessionPath) ? p : [...p, left]));
    if (hydrated && state?.sessionPath && items.length > 0)
      transcriptCache.remember(state.sessionPath, items);
    const cached =
      opts.preview ?? (nextSessionPath ? transcriptCache.recall(nextSessionPath) : undefined);
    cachedViewRef.current = cached !== undefined;
    shownHistoryRef.current = null;
    openSettleUntilRef.current = Infinity;
    setOpeningEmpty(false);
    // Rows shown before the session loads are history, not news: none rise in,
    // and a long one mounts its newest rows first.
    setLiveFromId(Number.POSITIVE_INFINITY);
    if (cached && cached.length > 0) setTranscriptEpoch((epoch) => epoch + 1);
    checklistFetchRef.current++;
    checklistRunRef.current = null;
    setShowChecklist(false);
    setChecklistRunId(null);
    setChecklistNotice(null);
    setChecklistLoad({ kind: "loading" });
    stickToBottomRef.current = true;
    setItems(cached ? [...cached] : []);
    // A new project has no previous layout to carry into a transaction.
    updateLiveToolFeed([]);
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
    wasRunning.current = false;
    setHasFinishedRun(false);
    setLastRunStopped(false);
    setPlanReview(null);
    setClosingPlan(null);
    pendingPlanDecisionRef.current = null;
    switchEpochRef.current++;
    planTotalRef.current = 0;
    planDoneRef.current = new Set();
    setPlanTotal(0);
    setPlanDone(new Set());
    attachmentGenerationRef.current++;
    attachmentReadsRef.current = 0;
    setAttachmentsLoading(false);
    setAttachments([]);
    setQueuedCount(0);
    updateQueuedMessages([]);
    setHydrated(false);
    setNeedsProject(false);
    if (!opts.deferLoad) setHydrateNonce((n) => n + 1);
  }

  // ── The Studio shell: sidebar, rail, and this window's live status ──
  const setup = useSetupReady(homeRefreshSignal);
  const [sideQuery, setSideQuery] = useState("");
  const sidebarData = useSidebarProjects(homeRefreshSignal, sideQuery);
  // Settings and a picker can open over a live workspace and close back to it.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerFor, setPickerFor] = useState<StartMode | null>(null);
  const [pickerProject, setPickerProject] = useState<string | null>(null);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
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
      ? pickerFor
      : null;
  const sidebarView = sidebarViewFor({
    picked: pickedMode,
    needsProject,
    loaded: state !== null,
    loadingView,
    goal: Boolean(state?.goal),
    mode: workspaceMode === "chat" || workspaceMode === "motion" ? workspaceMode : "code",
  });
  const modeList = useModeList(sidebarView, sidebarData.windows, homeRefreshSignal);
  // A sidebar session clicked open here and still loading.
  const [pendingOpen, setPendingOpen] = useState<PendingOpen | null>(null);
  // Settings puts its pages' list in the window's left column, in place of
  // the rail and the sessions.
  const [settingsNavSlot, setSettingsNavSlot] = useState<HTMLDivElement | null>(null);
  const settingsSide = <div className="settings-side" ref={setSettingsNavSlot} />;
  const usage = useSubscriptionUsage(state?.provider ?? "");
  const selfBusy = running || kenRunning || autopilotReviewing;
  // A question blocks the run on the user, so it's "ask" even mid-run; autopilot
  // reviewing between rounds is still working, so its window doesn't read done.
  const selfStatus: SessionStatus =
    openQuestion || (!running && planReview !== null)
      ? "ask"
      : selfBusy
        ? "run"
        : currentErrorId !== null
          ? "bad"
          : hasFinishedRun
            ? lastRunStopped
              ? "stop"
              : "ok"
            : "idle";
  const firstPrompt = firstPromptTitle(items);
  const sessionTitle = state?.goal
    ? state.goal.name
    : workspaceMode === "chat"
      ? (chatHeaderTitle ?? "New chat")
      : // The conversation's own first prompt wins: the saved title can lag a
        // new session.
        sessionTitleOf(firstPrompt ?? state?.sessionTitle ?? openedTitle);
  // The sidebar gets the whole title and truncates it to the row itself: the
  // header's short forms (a chat's 10 characters) cut it off well before the
  // row's end.
  const reportTitle = state?.goal
    ? state.goal.name
    : (workspaceMode === "chat"
        ? (state?.sessionTitle ?? firstUserPrompt(items))
        : (firstPrompt ?? state?.sessionTitle)
      )
        ?.replace(/\s+/g, " ")
        .trim() || sessionTitle;
  const reportMode: WindowSessionMode = state?.goal ? "goal" : workspaceMode;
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
      status: sessionOpen ? selfStatus : "idle",
      unverified: sessionOpen && selfStatus === "ok" && activity.phase === "unverified",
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
    activity.phase,
    hydrateNonce,
    transcriptEpoch,
  ]);
  // Each mode's last session in this window, so its rail key goes back to it.
  const lastSessions = useRef<Partial<Record<StartMode, LastModeSession>>>({});
  const stateGoal = Boolean(state?.goal);
  useEffect(() => {
    if (!sessionOpen || !state?.cwd) return;
    // The sidecar's own snapshot, so a half-applied switch never files a session under the wrong mode.
    const view: StartMode = stateGoal ? "goal" : state.mode;
    if (state.sessionPath)
      lastSessions.current[view] = {
        mode: state.mode,
        cwd: state.cwd,
        sessionPath: state.sessionPath,
        chatAgent: state.chatAgent,
      };
    // A fresh, empty one: going back means a fresh one again.
    else delete lastSessions.current[view];
  }, [sessionOpen, stateGoal, state?.cwd, state?.mode, state?.sessionPath, state?.chatAgent]);

  const settingsShown = needsProject ? entryView === "settings" : settingsOpen;

  // The window's own preview panel: changes go through this session, there's no chat of its own.
  const startDevServer = useCallback((stack: PreviewStack | null) => {
    const start = previewStart(stack);
    submitTextRef.current(start.prompt, start.request, { keepInput: true });
  }, []);
  const appPreview = useAppPreview({
    enabled: canLivePreview,
    cwd: state?.cwd ?? null,
    running,
    session: needsProject ? null : draftKey(state, windowLabel),
    onStartDevServer: startDevServer,
  });
  // The Feature map shares the preview's slot: one panel at a time. Its actions run in this session.
  const canFeatureMap = canLivePreview;
  const sendFromMap = useCallback(
    (prompt: string, label: string) => submitTextRef.current(prompt, label, { keepInput: true }),
    [],
  );
  const featureMap = useFeatureMap({
    enabled: canFeatureMap,
    cwd: state?.cwd ?? null,
    running,
    onSend: sendFromMap,
  });
  // Fix all lives beside the session, so its badge outlasts the fresh session each step starts.
  const fixAll = useFixAll({ enabled: canFeatureMap, cwd: state?.cwd ?? null });
  const [fixesOpen, setFixesOpen] = useState(false);
  const fixesBadge = canFeatureMap ? fixAllBadge(fixAll.state) : null;
  const previewShown = canLivePreview && appPreview.open && !settingsOpen && !showPicker;
  const mapShown =
    canFeatureMap && featureMap.open && !previewShown && !settingsOpen && !showPicker;
  const { setAsideOpen } = shell;
  useEffect(() => setAsideOpen(previewShown || mapShown), [previewShown, mapShown, setAsideOpen]);
  // The aside keeps the last panel it showed, so a closing map doesn't turn into the preview mid-slide.
  const [lastAside, setLastAside] = useState<"map" | "preview">("preview");
  const shownAside = mapShown ? "map" : previewShown ? "preview" : null;
  if (shownAside && shownAside !== lastAside) setLastAside(shownAside);
  const asideIsMap = (shownAside ?? lastAside) === "map";
  const liveKeyState: LiveKeyState =
    appPreview.phase === "starting"
      ? "starting"
      : appPreview.phase === "stopped"
        ? "stopped"
        : appPreview.status?.running
          ? "live"
          : appPreview.phase === "none"
            ? "none"
            : "off";
  const {
    setOpen: setPreviewOpen,
    hide: hidePreview,
    toggle: togglePreviewOpen,
    open: previewOpen,
  } = appPreview;
  const { setOpen: setMapOpen } = featureMap;
  const togglePreview = useCallback(() => {
    if (!previewOpen) setMapOpen(false);
    togglePreviewOpen();
  }, [previewOpen, setMapOpen, togglePreviewOpen]);
  const openMap = useCallback(() => {
    setPreviewOpen(false);
    setMapOpen(true);
  }, [setPreviewOpen, setMapOpen]);
  const closeMap = useCallback(() => {
    setMapOpen(false);
    requestAnimationFrame(() => document.getElementById("map-key")?.focus({ preventScroll: true }));
  }, [setMapOpen]);
  // The title row's slot for the preview's page tools (TitleBarActions).
  const [previewToolsHost, setPreviewToolsHost] = useState<HTMLElement | null>(null);
  const closePreview = useCallback(() => {
    setPreviewOpen(false);
    // The key moves from the panel's head back to the title row as it closes.
    requestAnimationFrame(() =>
      document.getElementById("live-key")?.focus({ preventScroll: true }),
    );
  }, [setPreviewOpen]);
  // A picked element lands in the composer as a chip (the latest pick replaces it).
  const pickIntoComposer = useCallback(
    (picked: PickedOnPage) => {
      setPreviewPick(picked);
      // Over the chat, the panel steps back so the message box shows.
      if (shell.asideOverlay) hidePreview();
      requestAnimationFrame(() => focusComposer());
    },
    [shell.asideOverlay, hidePreview, focusComposer],
  );
  // The page Settings opened over, so leaving it goes back there.
  const settingsReturnView = useRef<EntryView>("home");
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
  // A fresh chat or video in the mode's own folder, as New session does for a project.
  const openFresh = (mode: "chat" | "motion"): void => {
    // A window the tray just built hasn't checked setup yet; the folder check
    // below still catches a missing workspace folder.
    if (setup.checked && !gateSetup()) return;
    const agent = mode === "chat" ? (state?.chatAgent ?? "general") : "general";
    void getSettings()
      .then((settings) => {
        const root = settings?.projectsRoot.trim() ?? "";
        if (!root) throw new Error("set a workspace folder in Settings first");
        const cwd = mode === "motion" ? motionWorkspacePath(root) : chatWorkspacePath(root);
        return selectWorkspace(mode, cwd, undefined, agent);
      })
      .then(() =>
        showScreen(() => {
          setWorkspaceMode(mode);
          setShowPicker(false);
          setPickerFor(null);
          setSettingsOpen(false);
          resetForChosenProject();
        }),
      )
      .catch((e: unknown) => {
        if (isSupersededSelection(e)) return;
        toast(
          `Couldn't start a new ${mode === "motion" ? "video" : "chat"}: ${e instanceof Error ? e.message : String(e)}`,
          "error",
        );
      });
  };
  const startMode = (mode: StartMode, project: string | null = null): void => {
    // A project's own list (sidebar "All sessions") always opens it.
    if (project === null) {
      const ownMode: StartMode = state?.goal ? "goal" : workspaceMode;
      const start = railStart(mode, { ownMode, needsProject });
      const startAsUsual = (): void => {
        if (start === "fresh") {
          if (mode === "chat" || mode === "motion") openFresh(mode);
        } else if (start === "goal-setup") openGoalSetup();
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
  // The mode's last session in this window, reopened as a sidebar click would.
  // False when there's none to go back to (or another window has it now).
  const reopenLast = (mode: StartMode, fallback: () => void): boolean => {
    const last = lastSessions.current[mode];
    if (!last) return false;
    const key = sessionKey(last.sessionPath);
    const elsewhere = sidebarData.windows.some(
      (w) => w.label !== windowLabel && w.sessionPath && sessionKey(w.sessionPath) === key,
    );
    if (elsewhere) return false;
    // Its row as the sidebar has it: a session still working in the background
    // must open as working (its row stays "Working", its chat comes fresh).
    const listed = [
      ...sidebarData.projects.flatMap((p) => p.sessions),
      ...modeList.rows.map((r) => r.session),
    ].find((s) => s.path !== null && sessionKey(s.path) === key);
    const session: SidebarSession = {
      key: listed?.key ?? last.sessionPath,
      title: listed?.title ?? "",
      path: last.sessionPath,
      status: listed?.status ?? "ok",
      windowLabel: null,
      here: false,
      mode: last.mode,
      when: "",
      chatAgent: last.chatAgent,
      ...(mode === "goal" ? { goal: true } : {}),
    };
    const project: SidebarProject = { name: "", path: last.cwd, sessions: [session], busy: false };
    // Marked opening like a sidebar click: its row stays as it is (lit, and
    // "Working" if it works) until the window reports it.
    const pending: PendingOpen = { session, projectPath: last.cwd };
    const settle = (): void => setPendingOpen((p) => (p === pending ? null : p));
    setPendingOpen(pending);
    void openHere(session, project)
      .then(
        () => window.setTimeout(settle, PENDING_OPEN_GRACE_MS),
        (e: unknown) => {
          settle();
          throw e;
        },
      )
      .catch((e: unknown) => {
        if (isSupersededSelection(e)) return;
        // Gone since (deleted or moved): forget it and start as usual.
        if (lastSessions.current[mode] === last) delete lastSessions.current[mode];
        fallback();
      });
    return true;
  };
  // Code's start page (hero, recent projects, Open a project), with the
  // projects in the sidebar; over an open chat or goal it's an overlay.
  const showCodeHome = (): void =>
    showScreen(() => {
      setSettingsOpen(false);
      setPickerProject(null);
      if (needsProject) {
        setWorkspaceMode("code");
        setEntryView("home");
      } else {
        setPickerFor("code");
        setShowPicker(true);
      }
    });
  // The New goal page, over an open session or in a fresh window.
  const openGoalSetup = (): void => {
    if (!gateSetup()) return;
    showScreen(() => {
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
      showScreen(() => setEntryView("home"));
      return;
    }
    showScreen(() => {
      setShowPicker(false);
      setSettingsOpen(false);
    });
    if (selfBusy && state?.cwd) {
      // A fresh session in the same folder; the running one keeps going in
      // the background (switching detaches it), so nothing waits on it.
      const cwd = state.cwd;
      void selectWorkspace(workspaceMode, cwd, undefined, state.chatAgent ?? "general")
        .then(onProjectChosen)
        .catch((e: unknown) => {
          if (isSupersededSelection(e)) return;
          toast(
            `Couldn't start a new session: ${e instanceof Error ? e.message : String(e)}`,
            "error",
          );
        });
      return;
    }
    if (items.length > 0) void startNewSession();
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
      const working = session.status === "run" || session.status === "ask";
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
   * then loads as usual. False when it can't (not on a session view, a goal,
   * an imported transcript): the caller opens it the usual way.
   */
  const openAtOnce = async (session: SidebarSession, project: SidebarProject): Promise<boolean> => {
    const sessionPath = session.path;
    if (
      needsProject ||
      !sessionPath ||
      session.goal ||
      (session.source !== undefined && session.source !== "ggcoder")
    )
      return false;
    const mode: WorkspaceMode =
      session.mode === "chat" ? "chat" : session.mode === "motion" ? "motion" : "code";
    const working = session.status === "run" || session.status === "ask";
    const id = ++switchSeqRef.current;
    switchingRef.current = id;
    const load = (): void => {
      if (switchingRef.current !== id) return;
      switchingRef.current = null;
      setHydrateNonce((n) => n + 1);
    };
    // The session starts opening now; the view switches once the clicked row
    // has painted its highlight, so the click answers in the very next frame.
    const selecting = selectWorkspace(
      mode,
      project.path,
      sessionPath,
      session.chatAgent ?? "general",
    );
    selecting.catch(() => {});
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (switchingRef.current === id) {
      // A working session has moved on since this window showed it: only a fresh preview will do.
      const ahead = readyPreview(sessionPath, working);
      const shown = ahead
        ? itemsFromHistory(ahead, [])
        : working
          ? undefined
          : transcriptCache.recall(sessionPath);
      showScreen(() => {
        setWorkspaceMode(mode);
        setShowPicker(false);
        setSettingsOpen(false);
        resetForChosenProject(sessionPath, {
          preview: shown ?? [],
          deferLoad: true,
          head: openingHeadOf(session, project),
        });
        if (ahead) shownHistoryRef.current = ahead;
        if (ahead?.length === 0) setOpeningEmpty(true);
        if (!shown) cachedViewRef.current = false;
        setLoadingView(sessionView(session));
      });
      if (!shown) {
        void prefetchPreview(sessionPath, project.path, working).then((history) => {
          if (!history || switchingRef.current !== id) return;
          if (history.length === 0) {
            setOpeningEmpty(true);
            return;
          }
          cachedViewRef.current = true;
          shownHistoryRef.current = history;
          setTranscriptEpoch((epoch) => epoch + 1);
          setItems((prev) => (prev.length === 0 ? itemsFromHistory(history, []) : prev));
        });
      }
    }
    try {
      await selecting;
    } catch (e) {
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
    if (!gateSetup()) return;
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
          resetForChosenProject();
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
    if (!gateSetup()) return;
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
  // sidebar click would (its own window if it's open in one); none yet, a fresh one.
  const resumeLatest = (project: SidebarProject): void => {
    void listSessionPage(project.path, { limit: 1 })
      .then(({ sessions: [latest] }) => {
        if (!latest) {
          newSessionIn(project.path);
          return;
        }
        const listed = project.sessions.find((s) => s.path === latest.path);
        onSidebarSession(
          listed ?? {
            key: latest.path,
            title: latest.preview,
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
      // The row lights up now, not when the agent has the session ready.
      const pending: PendingOpen = { session, projectPath: project.path };
      const settle = (): void => setPendingOpen((p) => (p === pending ? null : p));
      setPendingOpen(pending);
      void openHere(session, project).then(
        // The window's own report normally takes over first (see below); a
        // session that reopened under another file never matches it.
        () => window.setTimeout(settle, PENDING_OPEN_GRACE_MS),
        (e: unknown) => {
          settle();
          fail("open that session")(e);
        },
      );
    }
  };
  useEffect(() => {
    if (pendingOpen && pendingOpenLanded(sidebarData.projects, modeList.rows, pendingOpen))
      setPendingOpen(null);
  }, [pendingOpen, sidebarData.projects, modeList.rows]);
  const marks = useSessionMarks();
  const sideProjects = useMemo(
    () => withPendingOpen(withParkedNew(sidebarData.projects, parkedNew, marks), pendingOpen),
    [sidebarData.projects, parkedNew, pendingOpen, marks],
  );
  const sideModeList = useMemo(
    () => ({ ...modeList, rows: withPendingOpenRows(modeList.rows, pendingOpen) }),
    [modeList, pendingOpen],
  );
  const railUsageWindow = usage.snapshot?.windows[0];
  const unreadViews = useUnreadViews();
  const railUsageLabel = railUsageWindow ? `${railUsageWindow.label} usage` : null;
  const railUsagePercent = railUsageWindow?.usedPercent ?? 0;
  const railUsageTitle =
    usage.snapshot && railUsageWindow
      ? `${railUsageWindow.label} usage · ${Math.round(railUsageWindow.usedPercent)}% used\n${usage.snapshot.displayName} · ${fullResetLabel(railUsageWindow.resetsAt, usage.now)}${usage.snapshot.stale ? " · last known" : ""}`
      : null;
  const railUsage = useMemo(
    () =>
      railUsageLabel && railUsageTitle
        ? { label: railUsageLabel, percent: railUsagePercent, title: railUsageTitle }
        : null,
    [railUsageLabel, railUsagePercent, railUsageTitle],
  );
  const railProps = useStableProps<IconRailProps>({
    unread: unreadViews,
    usage: railUsage,
    current: needsProject && entryView === "home" ? "new" : settingsShown ? "settings" : pickedMode,
    newLabel: NEW_LABEL[sidebarView],
    onNewSession: () => {
      shell.closePeek();
      // The key starts one of the mode the sidebar shows, which can differ
      // from the open session's (a chat open under Code's start page).
      const own: SidebarView | null = needsProject ? null : state?.goal ? "goal" : workspaceMode;
      if (sidebarView === "goal") openGoalSetup();
      else if (sidebarView === own) goNewSession();
      else if (sidebarView === "code") showCodeHome();
      else openFresh(sidebarView);
    },
    onMode: (mode) => {
      shell.closePeek();
      startMode(mode);
    },
    onSettings: () => {
      shell.closePeek();
      if (settingsShown) closeSettings();
      else openSettings();
    },
  });
  const [sessionDialog, setSessionDialog] = useState<{
    kind: "rename" | "delete" | "delete-goal";
    /** The session file, or the goal's id. */
    path: string;
    title: string;
    /** It's this window's own session or goal. */
    here?: boolean;
  } | null>(null);
  // Leave this window with no session open, on Home or the goals list.
  const leaveToEntry = (view: "home" | "goals"): void =>
    showScreen(() => {
      resetForChosenProject();
      setShowPicker(false);
      setSettingsOpen(false);
      if (view === "goals") setWorkspaceMode("code");
      setEntryView(view);
      setNeedsProject(true);
    });
  // Deleting this window's own session: release its file, then go Home. The
  // empty session that takes its place stays unlisted, so nothing replaces it.
  const leaveSession = async (): Promise<void> => {
    if (!state?.cwd) return;
    await selectWorkspace(workspaceMode, state.cwd, undefined, state.chatAgent ?? "general");
    leaveToEntry("home");
  };
  const leaveDeletedGoal = (): void => leaveToEntry("goals");
  const newProjectEl = newProjectOpen && (
    <NewProjectModal
      onClose={() => setNewProjectOpen(false)}
      onCreated={(cwd) => {
        setNewProjectOpen(false);
        setHomeRefreshSignal((n) => n + 1);
        newSessionIn(cwd);
      }}
    />
  );
  const sessionDialogEl =
    sessionDialog === null ? null : sessionDialog.kind === "delete-goal" ? (
      <DeleteGoalModal
        id={sessionDialog.path}
        name={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onDone={() => {
          if (sessionDialog.here) leaveDeletedGoal();
          setHomeRefreshSignal((n) => n + 1);
        }}
      />
    ) : sessionDialog.kind === "rename" ? (
      <RenameSessionModal
        path={sessionDialog.path}
        title={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onDone={() => setHomeRefreshSignal((n) => n + 1)}
      />
    ) : (
      <DeleteSessionModal
        path={sessionDialog.path}
        title={sessionDialog.title}
        onClose={() => setSessionDialog(null)}
        onDone={() => {
          // Leaving it parked it as an unsent row; the file is gone now, so is the row.
          setParkedNew((p) => withoutParked(p, sessionDialog.path));
          setHomeRefreshSignal((n) => n + 1);
        }}
        beforeDelete={sessionDialog.here ? leaveSession : undefined}
      />
    );
  const sidebarFooter = useMemo(
    () =>
      appUpdate.version && (appUpdate.phase === "available" || appUpdate.phase === "installing") ? (
        <SidebarUpdate appUpdate={appUpdate} />
      ) : undefined,
    [appUpdate],
  );
  const sidebarProps = useStableProps<SessionSidebarProps>({
    view: sidebarView,
    modeList: sideModeList,
    projects: sideProjects,
    loading: sidebarData.loading,
    onSession: onSidebarSession,
    onSessionIntent: (session, project) => {
      if (!session.path || session.here || session.windowLabel || session.goal) return;
      if (session.source !== undefined && session.source !== "ggcoder") return;
      void prefetchPreview(
        session.path,
        project.path,
        session.status === "run" || session.status === "ask",
      ).then((history) => {
        // Its newest replies' markdown rendered between frames now, so the
        // click that likely follows reuses it instead of stalling on it.
        if (history)
          warmMarkdown(
            history
              .slice(-TAIL_FIRST_ROWS * 2)
              .filter((h) => h.role === "assistant" && h.text)
              .map((h) => h.text),
          );
      });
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
      if (gateSetup()) setNewProjectOpen(true);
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
    footer: sidebarFooter,
  });
  // Home: the parade is the projects' own critters; suggestions come from
  // what the app already knows, and are hidden when there's nothing to say.
  const homeWalkers = paradeOf(
    sidebarData.projects.length > 0
      ? sidebarData.projects.slice(0, 4).map((p) => projectCritter(p.path))
      : ["fox", "owl", "crab", "bunny"],
  );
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
        : sidebarData.projects.slice(0, 3).map((p): HomeCard => ({
            id: p.path,
            icon: "folder",
            text: `Pick up where you left off in ${p.name}.`,
            onPick: () => resumeLatest(p),
          }));
  const sessionCards: HomeCard[] = [];
  if (workspaceMode === "code" && !state?.goal) {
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
        onPick: () =>
          commitCommand
            ? void submitText(
                `/${commitCommand}`,
                hasCommit ? "Committing\u2026" : "Setting up commits\u2026",
              )
            : fillComposer(`Review and commit the ${dirty} changed files.`),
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

  // The deck of the last render that showed a loaded session (resetForChosenProject freezes it).
  let lastDeck: React.ReactElement<DeckProps> | null = null;
  // A switch underway: the rail and status line of the session being left stay
  // (inert) until the next one loads; the message box is always the live one.
  const keepDeck = (deck: React.ReactElement<DeckProps>): React.ReactElement<DeckProps> => {
    if (hydrated) lastDeck = deck;
    return !hydrated && frozenDeck && !connectError
      ? cloneElement(frozenDeck, {
          composer: deck.props.composer,
          panel: deck.props.panel,
          frozen: true,
        })
      : deck;
  };

  const shellView = (
    view: {
      title: React.ReactNode;
      trail?: React.ReactNode;
      mainLabel: string;
      bareHead?: boolean;
      overlayHead?: boolean;
      headSlot?: boolean;
      side?: React.ReactNode;
      aside?: React.ReactNode;
      asideOpen?: boolean;
      asideOverlay?: boolean;
      asideWidth?: number | null;
      onAsideWidth?: (width: number) => void;
    },
    children: React.ReactNode,
  ): React.ReactElement => (
    <AppShell
      layout={view.side ? shell.widthLayout : shell.layout}
      onToggleSidebar={shell.toggleSidebar}
      onClosePeek={shell.closePeek}
      rail={railProps}
      sidebar={sidebarProps}
      {...view}
    >
      {children}
    </AppShell>
  );

  // A fresh window's Home, and Code's start page over an open chat or goal.
  const codeHome = (
    <HomeView walkers={homeWalkers} cards={startCards} lead={<HomeLead appUpdate={appUpdate} />}>
      <button type="button" className="start-deck" onClick={openProjectFolder}>
        <span className="ph">Open a project to start a session</span>
        <span className="send" aria-hidden="true">
          <PixelIcon name="send" />
        </span>
      </button>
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
            entryView === "home"
              ? { title: <span>New session</span>, mainLabel: "New session" }
              : entryView === "settings"
                ? { title: null, mainLabel: "Settings", bareHead: true, side: settingsSide }
                : {
                    title: null,
                    mainLabel: entryView === "goals" ? "New goal" : "Choose a session",
                    overlayHead: true,
                    headSlot: true,
                  },
            entryView === "home" ? (
              codeHome
            ) : entryView === "settings" ? (
              <SettingsScreen
                initialTab={settingsTab}
                navSlot={shell.widthLayout === "open" ? settingsNavSlot : null}
                onClose={closeSettings}
              />
            ) : entryView === "goals" ? (
              <Suspense fallback={null}>
                <GoalSetup
                  onChosen={() => {
                    // The sidebar's goal list reloads to show the new goal.
                    setHomeRefreshSignal((n) => n + 1);
                    onProjectChosen();
                  }}
                />
              </Suspense>
            ) : (
              pickerProject && (
                <ProjectPicker
                  key={`${pickerProject}:${pickerNonce}`}
                  projectPath={pickerProject}
                  onChosen={onProjectChosen}
                />
              )
            ),
          )}
          {showTraySettings && <SettingsModal onClose={closeTraySettings} />}
          {sessionDialogEl}
          {newProjectEl}
          <Toaster />
        </div>
      </>
    );
  }

  // Picker reopened over an already-open workspace. Back from the picker returns
  // to the home screen; choosing a session resets and re-hydrates this window.
  // Settings opened over a live workspace: closing it goes back to the session.
  if (settingsOpen) {
    return (
      <>
        <div className={`app${windowFocused ? " window-focused" : ""}`} style={glowStyle}>
          {shellView(
            { title: null, mainLabel: "Settings", bareHead: true, side: settingsSide },
            <SettingsScreen
              initialTab={settingsTab}
              navSlot={shell.widthLayout === "open" ? settingsNavSlot : null}
              onClose={closeSettings}
            />,
          )}
          {showTraySettings && <SettingsModal onClose={closeTraySettings} />}
          {sessionDialogEl}
          {newProjectEl}
          <Toaster />
        </div>
      </>
    );
  }

  // The project list or New goal page over an already-open workspace (Back,
  // or a rail mode). Choosing a session or creating a goal resets and
  // re-hydrates this window; closing it goes back to the session.
  if (showPicker) {
    // Chat and Motion open fresh instead of listing, so only these two show here.
    const picking: "code" | "goal" = pickerFor === "goal" ? "goal" : "code";
    // The open session keeps its mode until another is actually chosen here.
    const pickerProps = {
      onChosen: () =>
        showScreen(() => {
          setWorkspaceMode("code");
          setShowPicker(false);
          setPickerFor(null);
          resetForChosenProject();
        }),
    };
    return (
      <>
        <div className={`app${windowFocused ? " window-focused" : ""}`} style={glowStyle}>
          {shellView(
            picking === "code" && !pickerProject
              ? { title: <span>New session</span>, mainLabel: "New session" }
              : {
                  title: null,
                  mainLabel: picking === "goal" ? "New goal" : "Choose a session",
                  overlayHead: true,
                  headSlot: true,
                },
            picking === "goal" ? (
              <Suspense fallback={null}>
                <GoalSetup
                  onChosen={() => {
                    // The sidebar's goal list reloads to show the new goal.
                    setHomeRefreshSignal((n) => n + 1);
                    pickerProps.onChosen();
                  }}
                />
              </Suspense>
            ) : pickerProject ? (
              <ProjectPicker
                key={`${pickerProject}:${pickerNonce}`}
                projectPath={pickerProject}
                {...pickerProps}
              />
            ) : (
              codeHome
            ),
          )}
          {showTraySettings && <SettingsModal onClose={closeTraySettings} />}
          {sessionDialogEl}
          {newProjectEl}
          {/* Tray Settings can toast a save failure over the picker. */}
          <Toaster />
        </div>
      </>
    );
  }

  // The title row: this window's status glyph, the session, and where it lives.
  // While a switch lands, the clicked session's folder: the row never empties.
  const headCwd = state ? state.cwd : openingHead?.cwd;
  const headChatAgent = state ? state.chatAgent : openingHead?.chatAgent;
  const folderName = headCwd?.split(/[\\/]/).filter(Boolean).pop() ?? null;
  const titleSub =
    workspaceMode === "chat"
      ? headChatAgent === "therapist"
        ? "Therapist"
        : headChatAgent === "research"
          ? "Research"
          : "General"
      : workspaceMode === "motion"
        ? "Motion"
        : state?.goal
          ? "Goal"
          : folderName;
  const workspaceTitle = (
    <>
      {/* Idle says nothing worth a mark; working, needs you, failed and done do. */}
      {selfStatus !== "idle" && <StatusGlyph status={selfStatus} label />}
      {/* Where it lives first, then the session. */}
      {titleSub &&
        (workspaceMode === "code" && !state?.goal && headCwd ? (
          <button
            type="button"
            className="sub trunc head-link"
            title={formatWorkspaceTitle(
              headCwd,
              state?.gitBranch,
              workspaceProductName(workspaceMode, false),
              state?.gitDirtyFileCount ?? 0,
              state?.gitHubIssues ?? null,
              state?.gitHubPRs ?? null,
              state?.additionalRoots ?? [],
            )}
            aria-label={`${titleSub}. Open the folder`}
            onClick={() => void openProjectPath(headCwd)}
          >
            {titleSub}
          </button>
        ) : (
          <span className="sub trunc">{titleSub}</span>
        ))}
      <span className="trunc">{sessionTitle}</span>
    </>
  );

  // Only code windows show the back key: chats, videos and goals are listed in the sidebar.
  const backLabel = "Back to this project's sessions";
  const goBack = (): void => {
    const back = (): void => {
      // This project's sessions, by name: a picker opened without one is the
      // project list.
      setPickerProject(state?.worktreeOf ?? state?.cwd ?? null);
      setShowPicker(true);
    };
    showScreen(back);
  };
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
            title: workspaceTitle,
            trail: (
              <TitleBarActions
                workspaceMode={workspaceMode}
                isGoal={Boolean(state?.goal)}
                goalTally={goalTally}
                goalState={
                  state?.goal?.paused
                    ? "paused"
                    : running || (goalTally?.working ?? 0) > 0
                      ? "running"
                      : "stopped"
                }
                onGoalPauseChange={state?.goal?.phase === "active" ? setGoalPaused : undefined}
                xpChips={xpChips}
                running={running}
                needsGitInit={needsGitInit}
                onInitGit={() => setShowInitGit(true)}
                shipKey={
                  <ShipButton
                    running={running}
                    refreshKey={`${state?.gitBranch ?? ""}|${state?.gitDirtyFileCount ?? 0}`}
                    project={headCwd ?? null}
                    live={state !== null}
                    onShipped={(result) => {
                      const { message, url } = shippedToast(result, state?.gitHubRepoUrl ?? null);
                      toast(
                        message,
                        "success",
                        undefined,
                        url ? { label: "Open", onClick: () => void openUrl(url) } : undefined,
                      );
                    }}
                    onReview={
                      hasCommit ? () => askAgentFromGit("/commit", "Committing\u2026") : undefined
                    }
                    onAskAgent={askAgentFromGit}
                    onShowChanges={() => setDeckPanel("git")}
                  />
                }
                mapKey={
                  canFeatureMap
                    ? { open: mapShown, onToggle: mapShown ? closeMap : openMap, inPanel: mapShown }
                    : undefined
                }
                liveKey={
                  canLivePreview
                    ? {
                        state: liveKeyState,
                        open: appPreview.open,
                        onToggle: togglePreview,
                        onToolsHost: setPreviewToolsHost,
                        inPanel: previewShown,
                      }
                    : undefined
                }
              />
            ),
            mainLabel: sessionTitle,
            overlayHead: true,
            ...(canLivePreview
              ? {
                  aside: asideIsMap ? (
                    <FeatureMapPanel
                      map={featureMap}
                      open={mapShown}
                      project={folderName ?? "This project"}
                      overlay={shell.asideOverlay}
                      toolsHost={shell.layout === "open" ? null : previewToolsHost}
                      mapKey={mapShown ? <MapKey open onToggle={closeMap} /> : null}
                      running={running}
                      fixAll={canFeatureMap ? fixAll : null}
                      onClose={closeMap}
                    />
                  ) : (
                    <AppPreview
                      preview={appPreview}
                      project={folderName ?? "This project"}
                      overlay={shell.asideOverlay}
                      toolsHost={shell.layout === "open" ? null : previewToolsHost}
                      liveKey={
                        previewShown ? (
                          <LiveKey state={liveKeyState} open onToggle={closePreview} />
                        ) : null
                      }
                      onClose={closePreview}
                      onPick={pickIntoComposer}
                    />
                  ),
                  asideOpen: previewShown || mapShown,
                  asideOverlay: shell.asideOverlay,
                  asideWidth: asideIsMap ? featureMap.width : appPreview.width,
                  onAsideWidth: asideIsMap ? featureMap.setWidth : appPreview.setWidth,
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
            <div ref={transcriptFrameRef} className="transcript-frame">
              {workspaceMode === "code" && kenPowerBanner ? (
                <KenPowerBanner mode={kenPowerBanner} onDone={() => setKenPowerBanner(null)} />
              ) : (
                levelNotice && (
                  <AsciiNotice
                    key={levelNotice.key}
                    label={levelNotice.label}
                    onDone={() => setLevelNotice(null)}
                  />
                )
              )}
              <div
                className="transcript"
                ref={attachTranscript}
                onScroll={onTranscriptScroll}
                onWheel={onTranscriptWheel}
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
                      ) : status === "ready" || openingEmpty ? (
                        <HomeView
                          walkers={homeWalkers}
                          cards={sessionCards}
                          {...(workspaceMode === "chat"
                            ? { phrases: CHAT_PHRASES, heading: "What's on your mind" }
                            : workspaceMode === "motion"
                              ? { phrases: MOTION_PHRASES, heading: "Let's make a video" }
                              : {})}
                        />
                      ) : emptyTranscriptStatus(status) ? (
                        <div className="line transcript-reveal" style={{ color: theme.textDim }}>
                          {`\u273b ${emptyTranscriptStatus(status)}`}
                        </div>
                      ) : null)}
                    <PromptSendProvider value={sendKenRecommendedPrompt}>
                      <LiveTextContext.Provider value={liveText}>
                        {mountedItems.flatMap((it) => {
                          const row = (
                            <TranscriptRow
                              key={it.id}
                              item={it}
                              view={chatView}
                              animateIn={it.id >= liveFromId}
                              consumeEntrance={entrances.consume}
                              kenTalking={it.id === talkingKenId}
                              planOutcome={
                                it.kind === "plan" ? planOutcomeById.get(it.id) : undefined
                              }
                              timeMarkerLong={timeMarkerById.get(it.id)?.long}
                              timeMarkerShort={timeMarkerById.get(it.id)?.short}
                              replyTime={finalReplyIds.has(it.id)}
                              errorActive={it.id === currentErrorId}
                              errorModelPicker={
                                it.kind === "error" && it.id === currentErrorId ? (
                                  <ModelSelect
                                    models={models}
                                    currentModel={
                                      it.scope === "ken_error" || it.scope === "autopilot_error"
                                        ? (state?.kenModel ?? state?.model ?? "")
                                        : (state?.model ?? "")
                                    }
                                    onSelect={
                                      it.scope === "ken_error" || it.scope === "autopilot_error"
                                        ? onSelectKenModel
                                        : onSelectModel
                                    }
                                    disabled={running || kenRunning || autopilotReviewing}
                                    title={
                                      it.scope === "ken_error" || it.scope === "autopilot_error"
                                        ? "Switch Ken's model"
                                        : "Switch model"
                                    }
                                    label={
                                      it.reason === "usage_limit"
                                        ? "Switch provider"
                                        : "Choose model"
                                    }
                                  />
                                ) : undefined
                              }
                              onContentGrow={maybeScrollToBottom}
                              queueId={queuedBubbleIds.get(it.id)}
                              onCancelQueued={cancelQueuedMessage}
                              onAskAnswer={answerAsk}
                              onAskType={typeAskInstead}
                              shellActions={shellActions}
                              {...(it.kind === "pr_card"
                                ? {
                                    prAnswer: prAnswerById.get(it.id),
                                    running,
                                    onPrShip: shipPr,
                                    onPrRequestChanges: requestPrChanges,
                                  }
                                : {})}
                            />
                          );
                          // Zero-height landing spot for "You have new chats". A flat
                          // keyed list, so rows never remount when it comes and goes.
                          return it.id === firstNewId
                            ? [
                                <div
                                  key="new-marker"
                                  ref={newMarkerRef}
                                  className="transcript-new-marker"
                                  aria-hidden="true"
                                />,
                                row,
                              ]
                            : [row];
                        })}
                      </LiveTextContext.Provider>
                    </PromptSendProvider>
                  </>
                )}
              </div>
              {items.length > 0 && (
                <TranscriptJumpControls
                  away={!following}
                  hasNew={firstNewId !== null}
                  askAt={askPlace === "above" || askPlace === "below" ? askPlace : null}
                  onScrollToBottom={jumpToLatest}
                  onJumpToNew={jumpToNew}
                  onJumpToAsk={jumpToAsk}
                />
              )}
            </div>

            {/* The dock: everything below the conversation, floating over its
          bottom edge so messages scroll on behind it through a frost (the
          title bar's, mirrored). The transcript reserves the dock's height as
          padding (--dock-h, kept current by a ResizeObserver). */}
            <div ref={dockRef} className="dock">
              {/* Sub-agents walk on top of the pinned region as critters; the lane
          opens (pushing the chat up) only while one is out. */}
              <AsciiLane groups={critterGroups} />
              <div ref={liveRegionRef} className="liveregion"></div>

              {keepDeck(
                <Deck
                  state={state}
                  hydrated={hydrated}
                  // A Goal works in a git repo too: its branch key opens the Git panel.
                  showGit={workspaceMode === "code"}
                  onMoveToWorktree={
                    workspaceMode === "code" && !state?.goal ? moveToWorktree : undefined
                  }
                  panel={deckPanel}
                  onPanelChange={setDeckPanel}
                  running={running}
                  contextPct={contextPct}
                  models={models}
                  modelsFailed={modelsFailed}
                  onSelectModel={onSelectModel}
                  onAttach={() => fileInputRef.current?.click()}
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
                  projectHealth={projectHealth}
                  onReviewHealth={reviewProjectHealth}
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
                                onRetry={() => {
                                  setChecklistLoad({ kind: "loading" });
                                  void refreshChecklist();
                                }}
                              />
                            ),
                          }
                        : undefined,
                    // Goal windows show the attached project's score too (Usage →
                    // Project Health), so the breakdown must open there as well.
                    health:
                      workspaceMode === "code"
                        ? {
                            title: "Project Health",
                            body: (
                              <ProjectHealthPanel
                                health={projectHealth}
                                onReview={reviewProjectHealth}
                                onDone={() => closeDeckPanel("health")}
                              />
                            ),
                          }
                        : undefined,
                    goal: state?.goal
                      ? {
                          title: "Goal settings",
                          body: (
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
                          ),
                        }
                      : undefined,
                    scorecard: progress
                      ? { title: "Scorecard", body: <ScorecardPanel snapshot={progress} /> }
                      : undefined,
                    brain:
                      workspaceMode === "chat"
                        ? {
                            title: "Brain",
                            body: <MemoryModal onClose={() => closeDeckPanel("brain")} />,
                          }
                        : undefined,
                  }}
                  progress={progress}
                  trophies={trophies.snapshot}
                  usageExtras={
                    windowTotal > 1 &&
                    windowIndex !== null && (
                      <span
                        className="deck-pm"
                        title={`Window ${windowIndex} of ${windowTotal}\n⌘\` to cycle`}
                        data-tip="split"
                      >
                        Window {windowIndex} of {windowTotal}
                      </span>
                    )
                  }
                  menu={
                    <DeckMenu
                      workspaceMode={workspaceMode}
                      isGoal={Boolean(state?.goal)}
                      running={running}
                      autopilot={state?.autopilot ?? false}
                      autopilotReviewing={autopilotReviewing}
                      onAutopilotChange={(next) => {
                        setState((s) => (s ? { ...s, autopilot: next } : s));
                        void setAutopilot(next);
                        setKenPowerBanner(next ? "on" : "off");
                      }}
                      onNewSession={closeDeckThen(() => setConfirmNewSession(true))}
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
                      onOpenFeatureMap={canFeatureMap ? closeDeckThen(openMap) : undefined}
                      hasHealth={projectHealth !== null}
                      onOpenHealth={() => setDeckPanel("health")}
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
                      onBack={closeDeckThen(goBack)}
                      backLabel={backLabel}
                    />
                  }
                  status={
                    /* The deck's status line is whoever is working: a manual @Ken
                 reply shows Ken's bar there in place of GG's (an automatic
                 review stays in GG's task row). */
                    workspaceMode === "code" && kenRunning && !running && !autopilotReviewing ? (
                      <KenActivityBar runStartTs={kenRunStartTs} tokens={kenTokens} />
                    ) : (
                      <ActivityBar
                        // Mounted afresh once the session has loaded, with its
                        // real progress already in hand.
                        key={hydrated ? "session" : "opening"}
                        opening={!hydrated}
                        running={running}
                        runStartedAt={runStartedAt}
                        activity={barActivity}
                        cancelling={cancelling}
                        tokens={tokens}
                        doneStatus={doneStatus}
                        isThinking={isThinking}
                        thinkingStartTs={thinkingStartTs}
                        thinkingAccumMs={thinkingAccumMs}
                        planTotal={workspaceMode !== "code" ? 0 : planTotal}
                        planDone={workspaceMode !== "code" ? 0 : Math.min(planDone.size, planTotal)}
                        fixes={fixesBadge}
                        fixesOpen={fixesOpen}
                        onOpenFixes={() => setFixesOpen(true)}
                      />
                    )
                  }
                  composer={
                    <Composer
                      workspaceMode={workspaceMode}
                      composerRef={composerRef}
                      isFileDragOver={isFileDragOver}
                      scheduleInvalid={scheduleInvalid}
                      scheduleDraft={scheduleDraft}
                      running={running}
                      kenRunning={kenRunning}
                      autopilotReviewing={autopilotReviewing}
                      cancelling={cancelling}
                      sendDisabled={sendDisabled}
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
                      mentionOpen={mentionOpen}
                      fileMatches={fileMatches}
                      clampedFileIndex={clampedFileIndex}
                      mention={mention}
                      setMention={setMention}
                      pickMentionFile={pickMentionFile}
                      setFileIndex={setFileIndex}
                      updateMention={updateMention}
                      attachments={attachments}
                      attachmentsLoading={attachmentsLoading}
                      removeAttachment={removeAttachment}
                      addFiles={addFiles}
                      fileInputRef={fileInputRef}
                      mentionedPaths={mentionedPaths}
                      removeMentionChip={removeMentionChip}
                      picked={
                        previewPick
                          ? {
                              label: pickedLabel(previewPick.element),
                              title: `${previewPick.page?.route ?? previewPick.url} · ${previewPick.element.selector}`,
                            }
                          : null
                      }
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
                      displayPlaceholder={displayPlaceholder}
                      lastKeystrokeAtRef={lastKeystrokeAtRef}
                      historyIndex={historyIndex}
                      setHistoryIndex={setHistoryIndex}
                      navigateHistory={navigateHistory}
                      submit={submit}
                      requestCancel={requestCancel}
                    />
                  }
                />,
              )}
            </div>
            {fixesOpen && fixesBadge && fixAll.state && (
              <FixesPanel
                state={fixAll.state}
                onControl={fixAll.control}
                onClose={() => setFixesOpen(false)}
                // Not from the run's own folder: this window already shows it.
                onOpen={
                  fixAll.state.worktree && fixAll.state.worktree !== state?.cwd
                    ? (cwd, sessionPath) => void moveToWorktree(cwd, sessionPath)
                    : undefined
                }
              />
            )}
            {/* Covers the chat panel only: the sidebar and preview stay in reach. */}
            {workspaceMode === "code" && (planReview ?? closingPlan) !== null && (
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
            )}
          </>,
        )}

        {workspaceMode === "code" && showInitGit && (
          <InitGitModal
            defaultName={defaultRepoName}
            onClose={() => setShowInitGit(false)}
            onInitialize={(prompt) => {
              setShowInitGit(false);
              submitText(prompt, "Initializing Git\u2026");
            }}
          />
        )}

        {confirmNewSession && (
          <ConfirmModal
            title={workspaceMode === "chat" ? "Start a new chat?" : "Start a new session?"}
            // Nothing is cleared: `newSession()` writes a NEW session file and
            // leaves the old one on disk, still listed and re-openable. Saying
            // "will be cleared" made a safe action read as destructive.
            message="Start fresh? This conversation stays saved."
            confirmLabel={workspaceMode === "chat" ? "New chat" : "New session"}
            busy={newSessionBusy}
            onConfirm={() => void startNewSession()}
            onClose={() => setConfirmNewSession(false)}
          />
        )}

        {/* Always mounted: an MCP server can ask for input at any moment, in any
          workspace mode, and its tool call stays blocked until we answer. */}
        <McpElicitModal />

        {/* Settings reached from the menu-bar tray. Rendered in every view branch
          (Home, picker, workspace) because the tray targets a WINDOW and can't
          know which of the three it is showing. */}
        {showTraySettings && <SettingsModal onClose={closeTraySettings} />}
        {sessionDialogEl}
        {newProjectEl}

        {/* Workspace toasts (saved transcript, Remote on/off, rank-up) need their
          own host: the one in the Home/Settings branch isn't mounted here. */}
        <Toaster />

        {/* One trophy at a time, in the order earned; it files itself into the
          deck's trophies key, so it only plays where the deck is. */}
        {trophies.queue[0] && (
          <TrophyUnlock
            key={trophies.queue[0].id}
            trophy={trophies.queue[0]}
            snapshot={trophies.snapshot}
            onOpenTrophies={() => setDeckPanel("trophies")}
            onDone={trophies.shift}
          />
        )}
      </div>
    </>
  );
}

export default App;
