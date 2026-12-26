import { queueIdsForBubbles } from "./queued-bubble";
import { proofFromDetails, upsertProof, videosFromDetails } from "./proof-items";
import { stoppedText } from "./run-stopped";
import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { isHookKind, type HookKind } from "./HookNotice";
import { continueSession } from "./session-continuations";
import {
  getState,
  isCacheWarningEvent,
  isSessionContinuation,
  listModels,
  type SidecarEvent,
  type SubAgentStatePayload,
  type AgentState,
  type BackgroundTask,
  type ModelOption,
  type AttachmentChip,
  type ProjectTask,
  type QueuedMessage,
  type PrCardData,
  type PlayBubble,
  type PlayState,
} from "./agent";
import { prCardItem, withPrCards } from "./pr-card";
import { cacheWarningText } from "./cache-warning";
import {
  askItemFor,
  closeAsks,
  closeAsksNotIn,
  completeAskFromSidecar,
  isAskUserPrompt,
  markAskDeferred,
  markAskLeftByKen,
  parseOpenAskPrompts,
  withOpenAsks,
} from "./ask-user";
import { formatElapsed, formatTokenCount } from "./activity-format";
import { parseRunProgress } from "./task-activity";
import { filledReply } from "./live-text";
import type { LiveToolEntry, ToolRow } from "./transcript-item";
import { inToolBlock } from "./tool-summary";
import { addModelSwitch } from "./model-switch";

/** Pure: an approved plan's progress, from a `plan_progress` event or a state frame. */
export function parsePlanProgress(value: unknown): {
  total: number;
  completed: Set<number>;
  /** Step titles in order; may be shorter than `total` (an older sidecar sends none). */
  steps: string[];
} {
  const d = (value ?? {}) as { total?: unknown; completed?: unknown; steps?: unknown };
  const total =
    typeof d.total === "number" && Number.isFinite(d.total) ? Math.max(0, Math.floor(d.total)) : 0;
  const completed = new Set(
    Array.isArray(d.completed)
      ? d.completed.filter(
          (step): step is number =>
            typeof step === "number" && Number.isInteger(step) && step >= 1 && step <= total,
        )
      : [],
  );
  const steps = Array.isArray(d.steps)
    ? d.steps.slice(0, total).map((step) => (typeof step === "string" ? step : ""))
    : [];
  return { total, completed, steps };
}

/** Pure: the message queue from a state frame; null when the sidecar didn't send one. */
export function parseQueued(value: unknown): { count: number; messages: QueuedMessage[] } | null {
  if (!value || typeof value !== "object") return null;
  const d = value as { count?: unknown; messages?: unknown };
  const messages = Array.isArray(d.messages)
    ? d.messages.filter(
        (m): m is QueuedMessage =>
          !!m &&
          typeof (m as QueuedMessage).id === "string" &&
          typeof (m as QueuedMessage).text === "string",
      )
    : [];
  const count = typeof d.count === "number" && Number.isFinite(d.count) ? d.count : messages.length;
  return { count, messages };
}

/** Recent tool calls kept for the live views (the floating current-tool line
 *  and a goal's tally of GG Goals' own hands-on work). */
const LIVE_TOOL_PANEL_ROWS = 3;
import { type SubAgentLine } from "./SubAgentFeed";
import { playSound } from "./sounds";
import { takeNewSecurityNotices, withSecurityRow } from "./security-notices";
import { toast } from "./toast";
import { findCompletedSteps, countPlanSteps, stepsDoneThrough } from "./plan-steps";
import type { PendingAttachment } from "./attachments";
import type { Item } from "./App";
import { readChatError } from "./chat-error";
import type { LiveTextStore } from "./live-text";
import type { PlanDecision } from "./PlanDecisionNotice";
import { lastIssuedId } from "./transcript-item";

/**
 * Build-session SSE event handling + assistant-streaming helpers, extracted from
 * App.tsx (mirrors `useKenMentor`). This owns the event machine's PRIVATE refs
 * (the streaming bubble id, rAF buffer, per-run accumulators, sub-agent/compaction
 * group ids) and the streaming helpers, and exposes `handleEvent` for the SSE
 * subscription plus the two helpers App still calls directly (`pushItem`,
 * `endStreamingText`).
 *
 * The build session's React state is genuinely shared with App's render and its
 * other handlers (hydrate, submit, onProjectChosen, plan accept), so rather than
 * relocating all of it, App keeps owning that state and passes the setters +
 * cross-cutting refs in via `deps` (the same pattern `useKenMentor` uses for
 * `setItems`/`nextId`). The handler logic is byte-for-byte the original — only
 * the previously in-scope identifiers now arrive through `deps`.
 */

/** Tool detail image preview (screenshot / read), mirrors the sidecar shape. */
export interface ImagePreview {
  base64: string;
  mediaType: string;
  path?: string;
}

/** Hooks that fire in place of a final answer, so their draft must be held. */
export type PreFinalHookKind = Extract<HookKind, "ideal" | "verification">;

/** A tool's output kept on its chat row; the row shows less (see ToolActivity). */
const TOOL_RESULT_CAP = 64_000;

/**
 * Pure: a started tool call joins the chat's open tool block, the last row of
 * a run still going, or starts a new block after text or any other row.
 */
export function withToolStart(prev: Item[], row: ToolRow, id: number): Item[] {
  const last = prev[prev.length - 1];
  if (last?.kind === "tools" && last.endedAt === undefined) {
    if (last.tools.some((t) => t.toolCallId === row.toolCallId)) return prev;
    return [...prev.slice(0, -1), { ...last, tools: [...last.tools, row] }];
  }
  return [...prev, { kind: "tools", id, tools: [row], startedAt: row.at }];
}

/** Pure: a finished tool call fills in its row, wherever its block is. */
export function withToolEnd(
  prev: Item[],
  toolCallId: string,
  isError: boolean,
  result: string | undefined,
): Item[] {
  for (let i = prev.length - 1; i >= 0; i--) {
    const it = prev[i];
    if (it.kind !== "tools") continue;
    const index = it.tools.findIndex((t) => t.toolCallId === toolCallId);
    if (index === -1) continue;
    const tools = [...it.tools];
    tools[index] = {
      ...tools[index],
      status: "done",
      isError,
      ...(result !== undefined ? { result: result.slice(0, TOOL_RESULT_CAP) } : {}),
    };
    const next = [...prev];
    next[i] = { ...it, tools };
    return next;
  }
  return prev;
}

/**
 * Pure: close a run's tool blocks. Rows still running are done (the run is
 * over), and the run's last block carries the turn's time for its header.
 */
export function withToolsClosed(
  prev: Item[],
  fromItemId: number,
  endedAt: number,
  turnMs: number,
): Item[] {
  let lastIndex = -1;
  for (let i = prev.length - 1; i >= 0; i--) {
    const it = prev[i];
    if (it.kind === "tools" && it.id > fromItemId) {
      lastIndex = i;
      break;
    }
  }
  if (lastIndex === -1) return prev;
  return prev.map((it, i) => {
    if (it.kind !== "tools" || it.id <= fromItemId || it.endedAt !== undefined) return it;
    return {
      ...it,
      endedAt,
      ...(i === lastIndex ? { turnMs } : {}),
      tools: it.tools.map((t) => (t.status === "running" ? { ...t, status: "done" as const } : t)),
    };
  });
}

/** How one run ended, for whoever keeps score across runs (the goal finish card). */
export interface RunEnd {
  readonly startedAt: number;
  readonly endedAt: number;
  /** The newest transcript item id when the run began: later items are its. */
  readonly fromItemId: number;
  /** Model turns the run took. */
  readonly turns: number;
  readonly outputTokens: number;
  readonly outcome: "done" | "unverified" | "failed" | "cancelled";
}

/**
 * App-owned state + cross-cutting refs the build-event handler closes over.
 * App keeps owning these (its render and other handlers also use them); the hook
 * just receives them. Setters are the React dispatchers; refs are the live
 * mirrors the memoized handler reads without re-subscribing.
 */
export interface AgentEventsDeps {
  setItems: Dispatch<SetStateAction<Item[]>>;
  nextId: () => number;
  /** Ken (mentor) event delegate — consulted first; ken events early-return. */
  handleKenEvent: (e: SidecarEvent) => boolean;
  /** Autopilot event delegate — consulted first; autopilot events early-return. */
  handleAutopilotEvent: (e: SidecarEvent) => boolean;
  /** The user's own `!` commands: consulted first; their events early-return. */
  handleShellEvent?: (e: SidecarEvent) => boolean;
  /** Whole-task status sees events before delegates consume their frames. */
  handleActivityEvent?: (e: SidecarEvent) => void;

  setState: Dispatch<SetStateAction<AgentState | null>>;
  setTasks: Dispatch<SetStateAction<BackgroundTask[]>>;
  setProjectTasks: Dispatch<SetStateAction<ProjectTask[]>>;
  setStatus: Dispatch<SetStateAction<string>>;
  setRunning: Dispatch<SetStateAction<boolean>>;
  setLiveToolFeed: Dispatch<SetStateAction<LiveToolEntry[]>>;
  setTokens: Dispatch<SetStateAction<number>>;
  setContextTokens: Dispatch<SetStateAction<number>>;
  setDoneStatus: Dispatch<SetStateAction<string | null>>;
  setIsThinking: Dispatch<SetStateAction<boolean>>;
  setThinkingStartTs: Dispatch<SetStateAction<number | null>>;
  setThinkingAccumMs: Dispatch<SetStateAction<number>>;
  setPlanTotal: Dispatch<SetStateAction<number>>;
  setPlanSteps: Dispatch<SetStateAction<string[]>>;
  setPlanDone: Dispatch<SetStateAction<Set<number>>>;
  setPlanReview: Dispatch<SetStateAction<string | null>>;
  setQueuedCount: Dispatch<SetStateAction<number>>;
  /** Pending queued messages (id + text) for the cancel affordance. */
  setQueuedMessages: Dispatch<SetStateAction<QueuedMessage[]>>;
  setAttachments: Dispatch<SetStateAction<PendingAttachment[]>>;
  refreshCommandList: () => void;
  setModels: Dispatch<SetStateAction<ModelOption[]>>;

  stateRef: MutableRefObject<AgentState | null>;
  planDoneRef: MutableRefObject<Set<number>>;
  planTotalRef: MutableRefObject<number>;
  planReviewPathRef: MutableRefObject<string | null>;
  pendingPlanTotalRef: MutableRefObject<number | null>;
  /** A plan decision waiting for the build checkpoint. */
  pendingPlanDecisionRef: MutableRefObject<PlanDecision | null>;
  stickToBottomRef: MutableRefObject<boolean>;
  /** Where the streaming reply's text grows until it ends (live-text.ts). */
  liveText: LiveTextStore;
  /** A (re)connect found this goal cut off mid-work or mid-question. */
  onGoalNeedsResume?: () => void;
  /** A run ended (any outcome). */
  onRunEnd?: (run: RunEnd) => void;
  /** Play's team or requests changed (app-wide `play_state`). */
  onPlayState?: (state: PlayState) => void;
}

export interface AgentEvents {
  /** Handle one SSE frame (ken events delegate out, everything else handled here). */
  handleEvent: (e: SidecarEvent) => void;
  /** Append a finished transcript item (used by App's submit/etc. too). */
  pushItem: (item: Item) => void;
  /** Flush buffered assistant text + end the streaming section (used by App too). */
  endStreamingText: () => void;
  /** The window left this session: its compaction isn't the next one's. */
  forgetCompaction: () => void;
}

export function useAgentEvents(deps: AgentEventsDeps): AgentEvents {
  const {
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
    setPlanSteps,
    setPlanDone,
    setPlanReview,
    setQueuedCount,
    setQueuedMessages,
    setAttachments,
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
    onGoalNeedsResume,
    onRunEnd,
    onPlayState,
  } = deps;

  // ── Event-machine private refs (used nowhere outside this hook) ──
  const streamingIdRef = useRef<number | null>(null);
  // A model turn ended: its text is complete, so the next turn's text gets its
  // own bubble instead of running on ("…skills.**Next reply**") in one run.
  const turnEndedRef = useRef(false);
  const pendingChunksRef = useRef<string>("");
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Transcript id of the active sub-agent group for this run (null until the
  // first subagent spawns). The per-agent map keeps late async lifecycle events
  // attached to their original transcript group after a newer run starts.
  // Queued-message texts the sidecar has actually acknowledged, with the highest
  // pending count seen for each. A bubble is marked queued optimistically before
  // that ack arrives, and clearing the flag is one-way, so this gates the clear
  // to messages we know really entered the queue.
  const ackedQueueTextsRef = useRef<Map<string, number>>(new Map());
  const queueSnapshotRef = useRef<QueuedMessage[]>([]);
  const subagentGroupIdRef = useRef<number | null>(null);
  const subagentGroupByAgentRef = useRef<Map<string, number>>(new Map());
  // subagent_state snapshots arrive per tool/turn event PER AGENT — with
  // several parallel agents that's a steady burst of full-transcript setItems,
  // which saturates the main thread and makes scrolling janky mid-run. Buffer
  // the latest snapshot per agent and flush them together on a short timer:
  // one batched render per window no matter how many agents are talking. Keep
  // every distinct activity seen inside the window so coalescing never hides a
  // quick tool transition.
  const pendingSubagentRef = useRef<
    Map<string, { snapshot: SubAgentStatePayload; activities: string[] }>
  >(new Map());
  const subagentFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Transcript id of the in-flight compaction notice, so compaction_end can
  // flip the same row from shimmer → summary instead of pushing a new line.
  const compactionIdRef = useRef<number | null>(null);
  // The stream said this session's latest compaction ended, so an older state read can't reopen it.
  const compactionEndedRef = useRef(false);
  const forgetCompaction = useCallback(() => {
    compactionIdRef.current = null;
    compactionEndedRef.current = false;
  }, []);
  const runStartRef = useRef<number>(0);
  // Whether a run is open, and whether it hit an error frame. A run that
  // errored ends with the error sound instead of the done sound; an error
  // outside any run (no run_end will follow) sounds as it lands.
  const runOpenRef = useRef(false);
  const runErroredRef = useRef(false);

  const tokensRef = useRef<number>(0);
  const turnsRef = useRef<number>(0);
  const runFromItemRef = useRef<number>(0);
  // Accumulated assistant text this run, for detecting [DONE:n] plan-step
  // markers that may split across deltas.
  const assistantTextRef = useRef<string>("");
  // Thinking spans: start timestamp of the active span (or null), plus the sum
  // of completed spans this run. Refs are the source of truth; state mirrors
  // them for render. Finalizing a span happens outside setState updaters.
  const thinkingStartRef = useRef<number | null>(null);
  const thinkingAccumRef = useRef<number>(0);
  // Submitted plan content retained until approval. Current sidecars provide the
  // canonical live-file count on session_reset; this content supplies the fallback
  // count when connected to an older sidecar.
  const planReviewContentRef = useRef<string | null>(null);
  // Which pre-final hooks are armed: a stop right now would inject one of them,
  // so the text the model is streaming is a candidate final answer that hook
  // will replace. Hold it in `heldTextRef` instead of painting it — the sidecar
  // tells us this BEFORE the first token, so the user never reads a draft that
  // then vanishes. Released (rendered) the moment the turn proves it was not a
  // draft: tool calls, a mid-loop hook, or the run ending with no injection.
  //
  // A Set, not a bool: the sidecar arms ideal review and the verification gate
  // independently and emits each edge only once, so a shared flag would let one
  // hook's disarm release a draft the other is still holding — with no re-arm
  // ever coming, the draft paints and is then deleted.
  const armedHooksRef = useRef<Set<PreFinalHookKind>>(new Set());
  const heldTextRef = useRef<string>("");

  // Streaming deltas arrive faster than React can usefully render each one.
  // We buffer chunks in a ref and flush every 100ms — imperceptible for prose
  // but roughly halves streaming render CPU vs per-frame flushing, since the
  // Markdown re-render dominates and CPU scales with flush count.
  // First token still paints immediately.
  const STREAM_FLUSH_MS = 100;

  /** Queued→sent morph duration. Must match `.user-msg.promoted` in App.css. */
  const PROMOTE_MS = 300;
  // Flushed chunks go to the live-text store, which re-renders only the
  // streaming row; `items` gets the final text once, in endStreamingText.
  const flushChunks = useCallback(() => {
    flushTimerRef.current = null;
    const chunk = pendingChunksRef.current;
    if (!chunk) return;
    pendingChunksRef.current = "";
    const current = streamingIdRef.current;
    if (current === null) return; // streaming ended while waiting
    liveText.append(current, chunk);
  }, [liveText]);

  const appendAssistant = useCallback(
    (text: string) => {
      // Armed: this text is a review draft until proven otherwise. Accumulate it
      // off-screen; releaseHeldText paints it if the turn turns out to be real.
      if (armedHooksRef.current.size > 0) {
        heldTextRef.current += text;
        return;
      }
      const current = streamingIdRef.current;
      if (current === null) {
        // First token of a new assistant turn: create immediately (no delay
        // on first paint — the user should see the bubble appear right away).
        const id = nextId();
        streamingIdRef.current = id;
        liveText.begin(id, text);
        setItems((prev) => [...prev, { kind: "assistant", id, text, at: Date.now() }]);
      } else {
        // Subsequent tokens: buffer and flush on the 100ms timer
        pendingChunksRef.current += text;
        if (flushTimerRef.current === null) {
          flushTimerRef.current = setTimeout(flushChunks, STREAM_FLUSH_MS);
        }
      }
    },
    [flushChunks, liveText, nextId, setItems],
  );

  // Where the current reply stands: `replyEndRef` in the sidecar's count
  // (each chunk's `offset` + length), `replyLenRef` in this window's text. They
  // part when the window missed text: it joined mid-reply (a ```html block
  // showed without its opening fence, as raw tags), or its stream dropped.
  const replyEndRef = useRef(0);
  const replyLenRef = useRef(0);
  // The draft held under arming, and the bubble it was released into, if any.
  const heldSegRef = useRef<{ releasedTo: number | null; dropped: boolean } | null>(null);

  // Put back the text this window missed, from the sidecar's copy of the reply.
  const fillReplyGap = useCallback(
    (
      target: { id: number } | { held: { releasedTo: number | null; dropped: boolean } },
      appAt: number,
      offset: number,
      chunk: string,
    ) => {
      void getState().then(
        (st) => {
          const sofar = typeof st.streamingReply === "string" ? st.streamingReply : "";
          const fill = (text: string): string | null =>
            filledReply(text, appAt, sofar, offset, chunk);
          let id: number | null;
          if ("held" in target) {
            if (target.held.dropped) return;
            id = target.held.releasedTo;
            if (id === null) {
              const next = fill(heldTextRef.current);
              if (next === null) return;
              heldTextRef.current = next;
              replyLenRef.current += offset - appAt;
              return;
            }
          } else id = target.id;
          const bubble = id;
          // Buffered chunks belong after the gap: land them before rewriting.
          if (streamingIdRef.current === bubble) flushChunks();
          let filled = false;
          const live = liveText.update(bubble, (text) => {
            const next = fill(text);
            filled = next !== null;
            return next ?? text;
          });
          if (!live) {
            setItems((prev) =>
              prev.map((it) =>
                it.kind === "assistant" && it.id === bubble
                  ? { ...it, text: fill(it.text) ?? it.text }
                  : it,
              ),
            );
          } else if (filled && streamingIdRef.current === bubble) {
            replyLenRef.current += offset - appAt;
          }
        },
        () => undefined,
      );
    },
    [flushChunks, liveText, setItems],
  );

  // Paint text held under arming. Called the moment the turn proves it was not
  // a review draft — a tool call, a server tool, a non-ideal hook, or the run
  // ending without the review firing. It lands as one complete bubble rather
  // than a stream, which is the whole cost of never showing a draft.
  const releaseHeldText = useCallback(() => {
    const held = heldTextRef.current;
    heldTextRef.current = "";
    const seg = heldSegRef.current;
    heldSegRef.current = null;
    if (!held) return;
    const id = nextId();
    if (seg) seg.releasedTo = id;
    streamingIdRef.current = id;
    liveText.begin(id, held);
    setItems((prev) => [...prev, { kind: "assistant", id, text: held, at: Date.now() }]);
  }, [liveText, nextId, setItems]);

  // Flush any pending buffered text and end the current streaming section.
  // Called whenever streaming transitions to tool calls, a new prompt, etc.
  // Without this, the last few buffered tokens (waiting for the timer) would be lost.
  // The streamed text lives in the live-text store until here: write it into
  // `items` once, then release the store entry.
  const endStreamingText = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const chunk = pendingChunksRef.current;
    pendingChunksRef.current = "";
    const current = streamingIdRef.current;
    streamingIdRef.current = null;
    if (current === null) return;
    const live = liveText.get(current);
    if (live !== undefined) {
      const final = live + chunk;
      setItems((prev) =>
        prev.map((it) =>
          it.kind === "assistant" && it.id === current ? { ...it, text: final } : it,
        ),
      );
    }
    liveText.release(current);
  }, [liveText, setItems]);

  // Ideal review is a pre-final hook: the no-tool response immediately before
  // it is an internal draft, not a transcript answer. Normally the draft was
  // held (never painted) because `hook_armed` arrived first; this drops the
  // visible bubble in the cases arming cannot cover — an older sidecar that
  // never sends `hook_armed`, or a gate that only crossed on the draft's own
  // turn — so the user still ends up with hook → reviewed final response.
  const discardStreamingDraft = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pendingChunksRef.current = "";
    heldTextRef.current = "";
    if (heldSegRef.current) heldSegRef.current.dropped = true;
    heldSegRef.current = null;
    const current = streamingIdRef.current;
    streamingIdRef.current = null;
    if (current !== null) {
      setItems((prev) =>
        prev.filter((item) => !(item.kind === "assistant" && item.id === current)),
      );
      liveText.release(current);
    }
  }, [liveText, setItems]);

  const pushItem = useCallback(
    (item: Item, opts?: { skipIfSameAsLast?: boolean }) => {
      setItems((prev) => {
        if (opts?.skipIfSameAsLast) {
          const last = prev[prev.length - 1];
          if (last && last.kind === item.kind && last.kind === "hook" && item.kind === "hook") {
            if (last.hook === item.hook && last.verificationReason === item.verificationReason)
              return prev;
          }
        }
        if (item.kind === "security") return withSecurityRow(prev, item);
        return [...prev, item];
      });
    },
    [setItems],
  );

  // End the queued→sent morph: drop `promoted` once its animation has played, so
  // the flag never outlives the motion. Leaving it set would replay the collapse
  // on old bubbles whenever the transcript remounts (a picker/home view taking
  // over the window and coming back).
  //
  // One shared timer, restarted whenever another message is promoted. That can
  // clear an earlier bubble's flag late, which is harmless: its animation has
  // already finished and settled on exactly the resting style (the pill keeps
  // its collapsed state via `forwards`), so removing the class changes nothing
  // on screen.
  const promoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePromotionEnd = useCallback(() => {
    if (promoteTimerRef.current !== null) clearTimeout(promoteTimerRef.current);
    promoteTimerRef.current = setTimeout(() => {
      promoteTimerRef.current = null;
      setItems((prev) =>
        prev.some((it) => it.kind === "user" && it.promoted)
          ? prev.map((it) => (it.kind === "user" && it.promoted ? { ...it, promoted: false } : it))
          : prev,
      );
    }, PROMOTE_MS);
  }, [setItems]);

  useEffect(() => {
    return () => {
      if (promoteTimerRef.current !== null) clearTimeout(promoteTimerRef.current);
    };
  }, []);

  // Apply one sub-agent snapshot to its transcript group (creating the group
  // on first sight). Called from the buffered flush below — multiple snapshots
  // flushed in the same tick batch into a single React render.
  const applySubagentSnapshot = useCallback(
    (snapshot: SubAgentStatePayload, bufferedActivities: readonly string[]): void => {
      const status: SubAgentLine["status"] =
        snapshot.state === "starting"
          ? "starting"
          : snapshot.state === "running"
            ? "running"
            : snapshot.state === "completed"
              ? "idle"
              : snapshot.state === "interrupted"
                ? "interrupted"
                : snapshot.state === "closed" && !snapshot.error
                  ? "done"
                  : "error";
      const appendActivities = (existing: readonly string[]): string[] => {
        const next = [...existing];
        for (const activity of bufferedActivities) {
          if (activity !== next[next.length - 1]) next.push(activity);
        }
        return next.slice(-12);
      };
      const updateAgent = (agent: SubAgentLine): SubAgentLine => ({
        ...agent,
        status,
        toolUseCount: snapshot.tool_use_count,
        tokenUsage: snapshot.token_usage,
        durationMs: snapshot.elapsed_ms,
        activities: appendActivities(agent.activities),
      });
      const mappedGroupId = subagentGroupByAgentRef.current.get(snapshot.agent_id);
      const activeGroupId = subagentGroupIdRef.current;
      const shouldCreateGroup = mappedGroupId === undefined && activeGroupId === null;
      const groupId = mappedGroupId ?? activeGroupId ?? nextId();
      if (mappedGroupId === undefined) {
        subagentGroupByAgentRef.current.set(snapshot.agent_id, groupId);
        if (shouldCreateGroup) subagentGroupIdRef.current = groupId;
      }
      if (shouldCreateGroup) {
        pushItem({
          kind: "subagent_group",
          id: groupId,
          agents: [
            {
              toolCallId: snapshot.agent_id,
              agentName: snapshot.task_name,
              status,
              async: true,
              activities: appendActivities([]),
              toolUseCount: snapshot.tool_use_count,
              tokenUsage: snapshot.token_usage,
              durationMs: snapshot.elapsed_ms,
            },
          ],
        });
      } else {
        setItems((previous) =>
          previous.map((item) => {
            if (item.kind !== "subagent_group" || item.id !== groupId) return item;
            const found = item.agents.some((agent) => agent.toolCallId === snapshot.agent_id);
            return {
              ...item,
              agents: found
                ? item.agents.map((agent) =>
                    agent.toolCallId === snapshot.agent_id ? updateAgent(agent) : agent,
                  )
                : [
                    ...item.agents,
                    {
                      toolCallId: snapshot.agent_id,
                      agentName: snapshot.task_name,
                      status,
                      async: true,
                      activities: appendActivities([]),
                      toolUseCount: snapshot.tool_use_count,
                      tokenUsage: snapshot.token_usage,
                      durationMs: snapshot.elapsed_ms,
                    },
                  ],
            };
          }),
        );
      }
    },
    [nextId, pushItem, setItems],
  );

  const SUBAGENT_FLUSH_MS = 150;
  // Drain the buffered snapshots synchronously (cancelling any pending timer).
  // Run boundaries call this so final statuses land before run_end's own
  // group updates, and so nothing lingers into the next run.
  const flushSubagentSnapshots = useCallback(() => {
    if (subagentFlushTimerRef.current !== null) {
      clearTimeout(subagentFlushTimerRef.current);
      subagentFlushTimerRef.current = null;
    }
    if (pendingSubagentRef.current.size === 0) return;
    const pending = [...pendingSubagentRef.current.values()];
    pendingSubagentRef.current.clear();
    for (const { snapshot, activities } of pending) {
      applySubagentSnapshot(snapshot, activities);
    }
  }, [applySubagentSnapshot]);

  // Drop buffered snapshots WITHOUT applying them (session reset wipes the
  // transcript — a late flush would recreate a stale group in the fresh one).
  const dropPendingSubagentSnapshots = useCallback(() => {
    if (subagentFlushTimerRef.current !== null) {
      clearTimeout(subagentFlushTimerRef.current);
      subagentFlushTimerRef.current = null;
    }
    pendingSubagentRef.current.clear();
  }, []);

  // No timer may outlive the hook (window close / project switch).
  useEffect(
    () => () => {
      if (subagentFlushTimerRef.current !== null) clearTimeout(subagentFlushTimerRef.current);
    },
    [],
  );

  // End the active thinking span (if any), folding its duration into the
  // accumulator. Called when text/tools begin or the run ends. Side effects on
  // refs happen here, outside any setState updater, keeping updaters pure.
  const finalizeThinking = useCallback(() => {
    const start = thinkingStartRef.current;
    if (start !== null) {
      thinkingAccumRef.current += Date.now() - start;
      thinkingStartRef.current = null;
      setThinkingAccumMs(thinkingAccumRef.current);
      setThinkingStartTs(null);
    }
    setIsThinking(false);
  }, [setThinkingAccumMs, setThinkingStartTs, setIsThinking]);

  // Open the human plan-review box from a sidecar `{ planPath, content }`
  // payload (plan_review, or ready.pendingPlan on reconnect). Anything else
  // (null/absent) leaves the box as it is.
  const openPlanReview = useCallback(
    (value: unknown) => {
      if (typeof value !== "object" || value === null) return;
      const plan = value as Record<string, unknown>;
      if (typeof plan.planPath !== "string" || typeof plan.content !== "string") return;
      planReviewPathRef.current = plan.planPath;
      planReviewContentRef.current = plan.content;
      setPlanReview(plan.content);
    },
    [planReviewPathRef, planReviewContentRef, setPlanReview],
  );

  // A session switched back to: its context, plan steps, queue and the run's
  // token total come from the sidecar (`ready`, or the state a window fetches
  // when it opens the session), not only with its next turn. `fresh`: the
  // window just cleared its view, so the run's total replaces what it showed.
  const restoreSessionProgress = useCallback(
    (d: Record<string, unknown>, fresh: boolean) => {
      if (typeof d.contextTokens === "number") setContextTokens(d.contextTokens);
      const progress = d.running === true ? parseRunProgress(d.runProgress) : null;
      if (fresh) {
        runStartRef.current = progress?.startedAt ?? 0;
        tokensRef.current = progress?.outputTokens ?? 0;
        setTokens(tokensRef.current);
      } else if (progress && progress.outputTokens > tokensRef.current) {
        tokensRef.current = progress.outputTokens;
        setTokens(progress.outputTokens);
      }
      if (d.planProgress !== undefined) {
        const { total, completed, steps } = parsePlanProgress(d.planProgress);
        setPlanSteps(steps);
        planTotalRef.current = total;
        planDoneRef.current = completed;
        setPlanTotal(total);
        setPlanDone(completed);
      }
      const queue = parseQueued(d.queued);
      if (queue) {
        setQueuedCount(queue.count);
        setQueuedMessages(queue.messages);
        queueSnapshotRef.current = queue.messages;
        // The window rebuilds these bubbles from the same list, so they
        // clear as the agent takes them, like ones sent from here.
        for (const m of queue.messages) {
          const seen = queue.messages.filter((q) => q.text === m.text).length;
          if (seen > (ackedQueueTextsRef.current.get(m.text) ?? 0))
            ackedQueueTextsRef.current.set(m.text, seen);
        }
      }
    },
    [
      setContextTokens,
      setTokens,
      setPlanTotal,
      setPlanDone,
      setPlanSteps,
      setQueuedCount,
      setQueuedMessages,
      planTotalRef,
      planDoneRef,
    ],
  );

  const handleEvent = useCallback(
    (e: SidecarEvent) => {
      handleActivityEvent?.(e);
      // Ken (mentor) events are owned by the useKenMentor hook; delegate and
      // early-return so they never touch the build-session handling below.
      if (handleKenEvent(e)) return;
      // Autopilot (auto-review) events are owned by the useAutopilot hook; same
      // early-return so they never touch the build-session handling below.
      if (handleAutopilotEvent(e)) return;
      if (handleShellEvent?.(e)) return;
      const d = e.data as Record<string, unknown>;
      switch (e.type) {
        case "ready": {
          const readyState = d as unknown as AgentState;
          setState(readyState);
          setRunning(readyState.running);
          // A reconnecting window picks the review box back up for a plan the
          // sidecar is still holding for the user.
          openPlanReview(d.pendingPlan);
          setTasks(Array.isArray(d.tasks) ? (d.tasks as BackgroundTask[]) : []);
          restoreSessionProgress(d, d.fromState === true);
          // What the window missed before it joined: a pre-final hook already
          // armed (its draft stays held, as for a window that saw it arm) and a
          // compaction already under way.
          if (readyState.running && Array.isArray(d.armedHooks)) {
            armedHooksRef.current = new Set(
              d.armedHooks.filter(
                (kind): kind is PreFinalHookKind => kind === "ideal" || kind === "verification",
              ),
            );
            if (armedHooksRef.current.size === 0) releaseHeldText();
          }
          if (
            d.compacting === true &&
            compactionIdRef.current === null &&
            !(d.fromState === true && compactionEndedRef.current)
          ) {
            const id = nextId();
            compactionIdRef.current = id;
            pushItem({ kind: "compaction", id, status: "running" });
          } else if (
            d.compacting === false &&
            d.fromState !== true &&
            compactionIdRef.current !== null
          ) {
            // It finished while the stream was down; a state read may be older than the stream.
            const id = compactionIdRef.current;
            compactionIdRef.current = null;
            setItems((prev) =>
              prev.map((it) =>
                it.kind === "compaction" && it.id === id ? { ...it, status: "done" as const } : it,
              ),
            );
          }
          setStatus(readyState.runState === "cancelling" ? "cancelling..." : "ready");
          // Close question cards this daemon can't answer (a restart killed
          // their run), so none is left as a dead button.
          if (Array.isArray(d.openAsks)) {
            const open = d.openAsks.filter((id): id is string => typeof id === "string");
            // ...and show the ones it still waits on that have no card (a
            // reload rebuilt the transcript without them).
            const openAsks = parseOpenAskPrompts(d.openAskPrompts);
            setItems((prev) => {
              const next = withOpenAsks(closeAsksNotIn(prev, open), openAsks, (ask) =>
                askItemFor(ask, nextId()),
              );
              return next.length === prev.length && next.every((it, i) => it === prev[i])
                ? prev
                : next;
            });
          }
          // A goal cut off by the restart picks itself back up (a briefing
          // asks its question again), as it does when its window opens.
          // (Opening the session resumes it itself; this is for a reconnect.)
          if (readyState.goal?.needsResume && d.fromState !== true) onGoalNeedsResume?.();
          break;
        }
        case "run_stopped":
          pushItem({ kind: "info", id: nextId(), text: stoppedText(d.source as string | null) });
          break;
        case "live_preview_prompt":
        case "phone_prompt": {
          // Sent from the live preview chat on the running web app, or from a
          // paired phone: no window sent it, so its bubble arrives here. A preview
          // message shows the typed words and the picked element, not the context
          // block the agent receives (core/live-preview.ts in ggcoder).
          const text = typeof d.text === "string" ? d.text : "";
          const element = typeof d.element === "string" && d.element ? d.element : null;
          const chips: AttachmentChip[] = element ? [{ kind: "file", name: element }] : [];
          if (Array.isArray(d.attachments))
            for (const a of d.attachments as Array<{ kind?: unknown; name?: unknown }>)
              if (typeof a?.name === "string")
                chips.push({ kind: a.kind === "video" ? "video" : "file", name: a.name });
          const images = Array.isArray(d.images)
            ? d.images.filter(
                (src): src is string => typeof src === "string" && src.startsWith("data:image/"),
              )
            : [];
          if (!text.trim() && chips.length === 0 && images.length === 0) break;
          stickToBottomRef.current = true;
          pushItem({
            kind: "user",
            id: nextId(),
            text,
            at: Date.now(),
            ...(d.queued === true && e.type === "phone_prompt" ? { queued: true } : {}),
            ...(images.length > 0 ? { images } : {}),
            ...(chips.length > 0 ? { attachments: chips } : {}),
          });
          break;
        }
        case "run_start":
          // Land any still-buffered sub-agent snapshots on their (previous
          // run's) group before the active-group pointer resets below.
          flushSubagentSnapshots();
          setRunning(true);
          setState((previous) =>
            previous ? { ...previous, running: true, runState: "running" } : previous,
          );
          endStreamingText();
          subagentGroupIdRef.current = null;
          runStartRef.current = Date.now();
          runOpenRef.current = true;
          runErroredRef.current = false;
          runFromItemRef.current = lastIssuedId();
          turnEndedRef.current = false;

          tokensRef.current = 0;
          turnsRef.current = 0;
          assistantTextRef.current = "";
          // Arming is per-run state on the sidecar; start every run streaming
          // live and let hook_armed hold text back once a gate is crossed.
          armedHooksRef.current.clear();
          heldTextRef.current = "";
          if (heldSegRef.current) heldSegRef.current.dropped = true;
          heldSegRef.current = null;
          thinkingStartRef.current = null;
          thinkingAccumRef.current = 0;
          setLiveToolFeed([]);
          setTokens(0);
          setDoneStatus(null);
          setIsThinking(false);
          setThinkingStartTs(null);
          setThinkingAccumMs(0);
          setStatus("thinking\u2026");
          break;
        case "thinking_delta": {
          if (thinkingStartRef.current === null) {
            const now = Date.now();
            thinkingStartRef.current = now;
            setThinkingStartTs(now);
            setIsThinking(true);
          }
          break;
        }
        case "text_delta": {
          finalizeThinking();
          const chunk = String(d.text ?? "");
          if (turnEndedRef.current) {
            turnEndedRef.current = false;
            endStreamingText();
          }
          const offset = typeof d.offset === "number" ? d.offset : null;
          if (streamingIdRef.current === null && heldTextRef.current === "") {
            replyEndRef.current = 0;
            replyLenRef.current = 0;
          }
          const holding = armedHooksRef.current.size > 0;
          if (holding && heldTextRef.current === "") {
            heldSegRef.current = { releasedTo: null, dropped: false };
          }
          const appAt = replyLenRef.current;
          const missed = offset !== null && chunk !== "" && offset > replyEndRef.current;
          appendAssistant(chunk);
          replyLenRef.current += chunk.length;
          if (offset !== null) replyEndRef.current = offset + chunk.length;
          if (missed) {
            const target = holding ? heldSegRef.current : null;
            const bubble = streamingIdRef.current;
            if (target) fillReplyGap({ held: target }, appAt, offset, chunk);
            else if (bubble !== null) fillReplyGap({ id: bubble }, appAt, offset, chunk);
          }
          // Track plan-step completion for the activity bar. Accumulate the
          // run's assistant text (markers can split across deltas) and union in
          // any [DONE:n] step numbers seen so far.
          assistantTextRef.current += chunk;
          // No approved plan, no step to mark: skip the marker scan, which
          // reads everything the run has written so far, once per delta.
          if (planTotalRef.current > 0) {
            const done = findCompletedSteps(assistantTextRef.current);
            if (done.length > 0) {
              const next = new Set(planDoneRef.current);
              for (const n of stepsDoneThrough(done, planTotalRef.current)) next.add(n);
              if (next.size !== planDoneRef.current.size) {
                planDoneRef.current = next;
                setPlanDone(next);
              }
            }
          }
          break;
        }
        case "server_tool_call": {
          // Native server tools (e.g. Anthropic web_search) stream text both
          // before and after them within the SAME turn. End the current
          // assistant bubble so the post-tool text starts a fresh paragraph
          // instead of gluing onto the pre-tool text ("…command.Let me pull…").
          finalizeThinking();
          releaseHeldText();
          endStreamingText();
          assistantTextRef.current = "";
          break;
        }
        case "subagent_state": {
          // Buffer the latest snapshot per agent; flushSubagentSnapshots
          // applies them together on a short timer (one batched render per
          // window instead of one full-transcript setItems per event).
          const snapshot = d as unknown as SubAgentStatePayload;
          const previous = pendingSubagentRef.current.get(snapshot.agent_id);
          const activities = previous ? [...previous.activities] : [];
          const activity = snapshot.current_activity;
          if (activity && activity !== activities[activities.length - 1]) activities.push(activity);
          pendingSubagentRef.current.set(snapshot.agent_id, { snapshot, activities });
          if (subagentFlushTimerRef.current === null) {
            subagentFlushTimerRef.current = setTimeout(flushSubagentSnapshots, SUBAGENT_FLUSH_MS);
          }
          break;
        }
        case "tool_call_start": {
          finalizeThinking();
          // Text followed by a tool call is narration, not a review draft.
          releaseHeldText();
          endStreamingText();
          const toolCallId = String(d.toolCallId ?? "");
          const name = String(d.name ?? "tool");
          const args = (d.args as Record<string, unknown>) ?? {};

          // Tools live ONLY in the pinned panel, never in the transcript. Keep a
          // bounded tail so memory stays flat across long sessions; the panel
          // itself renders just the last LIVE_TOOL_PANEL_ROWS.
          setLiveToolFeed((prev) =>
            [...prev, { toolCallId, name, args, status: "running" as const }].slice(
              -(LIVE_TOOL_PANEL_ROWS * 2),
            ),
          );
          if (inToolBlock(name)) {
            const blockId = nextId();
            const row: ToolRow = { toolCallId, name, args, status: "running", at: Date.now() };
            setItems((prev) => withToolStart(prev, row, blockId));
          }
          // Sub-agents also get a persistent, live feed in the transcript so the
          // user can watch parallel delegations by name + what each is doing.
          if (name === "subagent") {
            const newAgent: SubAgentLine = {
              toolCallId,
              agentName: typeof args.agent === "string" ? args.agent : undefined,
              status: "running",
              activities: [],
              toolUseCount: 0,
              tokenUsage: { input: 0, output: 0 },
            };
            const groupId = subagentGroupIdRef.current;
            if (groupId !== null) {
              setItems((prev) =>
                prev.map((it) =>
                  it.kind === "subagent_group" && it.id === groupId
                    ? { ...it, agents: [...it.agents, newAgent] }
                    : it,
                ),
              );
            } else {
              const id = nextId();
              subagentGroupIdRef.current = id;
              endStreamingText();
              pushItem({ kind: "subagent_group", id, agents: [newAgent] });
            }
          }
          // Image generation: show a shimmering square placeholder while the
          // tool runs. It gets replaced by the real image on tool_call_end.
          if (name === "generate_image") {
            const prompt = typeof args.prompt === "string" ? args.prompt : "generating image…";
            endStreamingText();
            pushItem({
              kind: "generating_image",
              id: nextId(),
              prompt,
              toolCallId,
              gif: typeof args.gif === "object" && args.gif !== null,
              startedAt: Date.now(),
            });
          }
          break;
        }
        case "tool_call_update": {
          // Live progress from a running sub-agent (toolUseCount + the tool it's
          // currently running). Append distinct activities into its feed.
          const id = String(d.toolCallId ?? "");
          const update = d.update as
            | {
                toolUseCount?: number;
                currentActivity?: string;
                tokenUsage?: SubAgentLine["tokenUsage"];
              }
            | undefined;
          const groupId = subagentGroupIdRef.current;
          if (!update || groupId === null) break;
          const activity = update.currentActivity;
          setItems((prev) => {
            const index = prev.findIndex((it) => it.kind === "subagent_group" && it.id === groupId);
            if (index === -1) return prev;
            const group = prev[index];
            if (group.kind !== "subagent_group") return prev;
            const agentIndex = group.agents.findIndex((a) => a.toolCallId === id);
            if (agentIndex === -1) return prev;
            const agent = group.agents[agentIndex];
            const last = agent.activities[agent.activities.length - 1];
            const activities =
              activity && activity !== last ? [...agent.activities, activity] : agent.activities;
            const toolUseCount = update.toolUseCount ?? agent.toolUseCount;
            const tokenUsage = update.tokenUsage ?? agent.tokenUsage;
            // Most updates are progress from some other tool (every stdout
            // chunk of a shell command is one). One that changes nothing leaves
            // the transcript as it is, so React has nothing to render.
            const unchanged =
              toolUseCount === agent.toolUseCount &&
              tokenUsage === agent.tokenUsage &&
              activities === agent.activities &&
              agent.activities.length <= 12;
            if (unchanged) return prev;
            const next = [...prev];
            next[index] = {
              ...group,
              agents: group.agents.map((a, i) =>
                i === agentIndex
                  ? { ...a, toolUseCount, tokenUsage, activities: activities.slice(-12) }
                  : a,
              ),
            };
            return next;
          });
          break;
        }
        case "tool_call_end": {
          const id = String(d.toolCallId ?? "");
          const isError = Boolean(d.isError);
          const result = typeof d.result === "string" ? d.result : undefined;
          const details = d.details;
          // Finalize a sub-agent's in-chat row: flip status + record duration.
          const groupId = subagentGroupIdRef.current;
          if (groupId !== null) {
            const endDetails = details as
              { durationMs?: number; tokenUsage?: SubAgentLine["tokenUsage"] } | undefined;
            const durationMs = endDetails?.durationMs;
            const finalTokens = endDetails?.tokenUsage;
            setItems((prev) =>
              prev.map((it) => {
                // Only the active group, and only when the ended tool is actually
                // one of its agents (tool_call_end carries no name to filter on).
                if (it.kind !== "subagent_group" || it.id !== groupId) return it;
                if (!it.agents.some((a) => a.toolCallId === id)) return it;
                return {
                  ...it,
                  agents: it.agents.map((a) =>
                    a.toolCallId === id
                      ? {
                          ...a,
                          status: isError ? ("error" as const) : ("done" as const),
                          durationMs: durationMs ?? a.durationMs,
                          tokenUsage: finalTokens ?? a.tokenUsage,
                        }
                      : a,
                  ),
                };
              }),
            );
          }
          setItems((prev) => withToolEnd(prev, id, isError, result));
          // The goal board's feed: the entry flips to done in place.
          setLiveToolFeed((prev) =>
            prev.map((entry) =>
              entry.toolCallId === id
                ? { ...entry, status: "done" as const, isError, result, details }
                : entry,
            ),
          );
          // Remove this call's generating_image placeholder — the tool has
          // finished (success or failure). If it produced images, they're pushed
          // below. Other tools ending must not clear a still-running generation.
          setItems((prev) =>
            prev.filter((it) => it.kind !== "generating_image" || it.toolCallId !== id),
          );
          // Surface any image previews (screenshot / read of an image) inline in
          // the transcript — the tool panel is text-only.
          const previews = (details as { imagePreviews?: ImagePreview[] } | undefined)
            ?.imagePreviews;
          if (Array.isArray(previews) && previews.length > 0) {
            endStreamingText();
            pushItem({
              kind: "images",
              id: nextId(),
              images: previews.map((p) => ({
                src: `data:${p.mediaType};base64,${p.base64}`,
                path: p.path,
              })),
            });
          }
          // Recordings (browser/device record → stop) play inline.
          const videos = videosFromDetails(details);
          if (videos.length > 0) {
            endStreamingText();
            pushItem({ kind: "videos", id: nextId(), videos });
          }
          // A Proof keeps one card that moves from plan to verdict.
          const proof = proofFromDetails(details);
          if (proof) {
            endStreamingText();
            setItems((prev) => upsertProof(prev, proof));
          }
          break;
        }
        case "turn_end": {
          const usage = d.usage as
            | {
                inputTokens?: number;
                outputTokens?: number;
                cacheRead?: number;
                cacheWrite?: number;
              }
            | undefined;
          turnsRef.current += 1;
          turnEndedRef.current = true;
          if (usage && typeof usage.outputTokens === "number") {
            tokensRef.current += usage.outputTokens;
            setTokens(tokensRef.current);
          }
          // Context-window usage (footer meter). Mirrors ggcoder: Anthropic has
          // separate input/output limits so only the input side counts; every
          // other provider shares one window, so add the output too.
          if (usage) {
            const inputContext =
              (usage.inputTokens ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
            const isAnthropic = stateRef.current?.provider === "anthropic";
            setContextTokens(inputContext + (isAnthropic ? 0 : (usage.outputTokens ?? 0)));
          }
          break;
        }
        case "truncated":
          // A reply cut off at the output limit continues mid-sentence: keep one bubble.
          if (d.continued === true) turnEndedRef.current = false;
          break;
        case "agent_done": {
          // The loop stopped and no review was injected, so anything held under
          // arming was the real final answer after all — paint it.
          releaseHeldText();
          const usage = d.totalUsage as { outputTokens?: number } | undefined;
          if (usage && typeof usage.outputTokens === "number") {
            // Authoritative final total — set rather than add to avoid
            // double-counting the per-turn accumulation above.
            if (usage.outputTokens > tokensRef.current) {
              tokensRef.current = usage.outputTokens;
              setTokens(tokensRef.current);
            }
          }
          break;
        }
        case "stream_rule_triggered": {
          // The aborted attempt is discarded by the loop (its retry is silent, so
          // nothing else rolls it back here): drop its partial text too.
          discardStreamingDraft();
          const names = Array.isArray(d.rules) ? d.rules.map(String) : [];
          const name = names.join(", ") || "stream rule";
          pushItem({
            kind: "info",
            id: nextId(),
            text: `Rule "${name}" caught the reply mid-stream — retrying`,
          });
          break;
        }
        case "compaction_start": {
          const id = nextId();
          compactionIdRef.current = id;
          compactionEndedRef.current = false;
          endStreamingText();
          pushItem({ kind: "compaction", id, status: "running" });
          break;
        }
        case "session_continued": {
          if (!isSessionContinuation(e)) break;
          const { from, to } = e.data;
          continueSession(from, to);
          setState((s) => (s?.sessionPath === from ? { ...s, sessionPath: to } : s));
          break;
        }
        case "compaction_end": {
          const originalCount = typeof d.originalCount === "number" ? d.originalCount : undefined;
          const newCount = typeof d.newCount === "number" ? d.newCount : undefined;
          const id = compactionIdRef.current;
          compactionIdRef.current = null;
          compactionEndedRef.current = true;
          setItems((prev) =>
            d.compacted === false
              ? prev.filter((it) => !(it.kind === "compaction" && it.id === id))
              : prev.map((it) =>
                  it.kind === "compaction" && it.id === id
                    ? { ...it, status: "done" as const, originalCount, newCount }
                    : it,
                ),
          );
          break;
        }
        case "run_cancelling":
          setRunning(true);
          setState((previous) =>
            previous ? { ...previous, running: true, runState: "cancelling" } : previous,
          );
          setStatus("cancelling...");
          break;
        case "cancel_failed":
          setRunning(true);
          setState((previous) =>
            previous ? { ...previous, running: true, runState: "running" } : previous,
          );
          setStatus("cancellation failed; agent still running");
          break;
        case "error": {
          pushItem({ kind: "error", id: nextId(), ...readChatError(d) });
          if (runOpenRef.current) runErroredRef.current = true;
          else playSound("error");
          break;
        }
        case "run_end": {
          // Cancels and errors end a run without agent_done; never strand held
          // text, and clear arming so the next run starts streaming live.
          releaseHeldText();
          armedHooksRef.current.clear();
          // Flush first so final sub-agent statuses are in place before the
          // aborted-marking pass below reads them.
          flushSubagentSnapshots();
          setRunning(false);
          setState((previous) =>
            previous ? { ...previous, running: false, runState: "idle" } : previous,
          );
          endStreamingText();
          finalizeThinking();
          // The queue drained into this run — un-dim any messages that were
          // waiting, since the agent has now consumed them.
          //
          // A question band closes ONLY on a cancelled run, which is the case
          // the sidecar answers with `asks.cancelAll()`. A plain run_end must
          // leave it live: autopilot emits one per injected round while the
          // parked tool call is still waiting, so closing here would kill a
          // question the user can still answer and strand the agent until it
          // timed out ten minutes later.
          const runCancelled = d.cancelled === true;
          const runErrored = runErroredRef.current || d.failed === true;
          runOpenRef.current = false;
          runErroredRef.current = false;
          setItems((prev) =>
            prev.map((it) => {
              if (it.kind === "user" && it.queued) return { ...it, queued: false };
              if (runCancelled && it.kind === "ask" && !it.sent && !it.cancelled) {
                return { ...it, cancelled: true };
              }
              return it;
            }),
          );
          // Exit the tool panel (mirrors ggcoder).
          setLiveToolFeed([]);
          {
            const endedAt = Date.now();
            const turnMs = runStartRef.current ? endedAt - runStartRef.current : 0;
            const fromItemId = runFromItemRef.current;
            setItems((prev) => withToolsClosed(prev, fromItemId, endedAt, turnMs));
          }
          // Safety: clear any lingering image-generation placeholders in case
          // tool_call_end didn't fire (e.g. hard cancel mid-fetch).
          setItems((prev) => prev.filter((it) => it.kind !== "generating_image"));
          // Mark any still-running sub-agents in this run's group as aborted.
          const saGroupId = subagentGroupIdRef.current;
          if (saGroupId !== null) {
            setItems((prev) =>
              prev.map((it) =>
                it.kind === "subagent_group" && it.id === saGroupId
                  ? {
                      ...it,
                      aborted: d.cancelled ? true : it.aborted,
                      agents: it.agents.map((a) =>
                        a.status === "running" && !a.async
                          ? { ...a, status: d.cancelled ? ("error" as const) : ("done" as const) }
                          : a,
                      ),
                    }
                  : it,
              ),
            );
          }
          onRunEnd?.({
            startedAt: runStartRef.current || Date.now(),
            endedAt: Date.now(),
            fromItemId: runFromItemRef.current,
            turns: turnsRef.current,
            outputTokens: tokensRef.current,
            outcome: d.cancelled
              ? "cancelled"
              : runErrored
                ? "failed"
                : d.unverified === true
                  ? "unverified"
                  : "done",
          });
          if (d.cancelled) {
            setDoneStatus(null);
            setStatus("cancelled");
          } else {
            const elapsedMs = runStartRef.current ? Date.now() - runStartRef.current : 0;
            const verb =
              d.unverified === true
                ? "Unverified"
                : d.failed === true
                  ? "Task failed after"
                  : "Response ready in";
            const parts = [`${verb} ${formatElapsed(elapsedMs)}`];
            if (tokensRef.current > 0) {
              parts.push(`\u2193 ${formatTokenCount(tokensRef.current)} tokens`);
            }
            setDoneStatus(parts.join(" \u2022 "));
            setStatus("ready");
            const completedPlan =
              planTotalRef.current > 0 &&
              Array.from({ length: planTotalRef.current }, (_, i) => i + 1).every((step) =>
                planDoneRef.current.has(step),
              );
            if (completedPlan && d.unverified !== true) {
              planTotalRef.current = 0;
              planDoneRef.current = new Set();
              setPlanTotal(0);
              setPlanSteps([]);
              setPlanDone(new Set());
            }
            // The agent couldn't continue: the error cue, not "done". A cancel
            // takes the branch above and stays silent.
            if (runErrored) playSound("error");
            else if (d.unverified !== true) playSound("done");
            // A run may have created/removed `.gg/commands/*.md` (e.g.
            // /setup-commit writing commit.md). Refresh so the top-right
            // commit button flips /setup-commit → /commit without a restart.
            refreshCommandList();
          }
          break;
        }
        case "model_change": {
          const from = stateRef.current?.model;
          const to = typeof d.model === "string" ? d.model : undefined;
          if (from && to && from !== to) setItems((prev) => addModelSwitch(prev, from, to));
          setState((s) => (s ? { ...s, ...(d as Partial<AgentState>) } : s));
          break;
        }
        case "chat_agent_change":
          setState((s) => (s ? { ...s, ...(d as Partial<AgentState>) } : s));
          break;
        // Ken's effective model changed — either his pin was set/cleared or he
        // followed a GG Coder switch. Payload keys (kenProvider/kenModel/
        // kenModelOverride) match AgentState, so a spread is enough.
        case "ken_model_change":
          setState((s) => (s ? { ...s, ...(d as Partial<AgentState>) } : s));
          break;
        // TLDR mode is app-wide: another window turned it on or off.
        case "tldr":
          setState((s) => (s ? { ...s, tldr: d.tldr === true } : s));
          break;
        case "thinking_change":
          setState((s) =>
            s
              ? {
                  ...s,
                  thinkingLevel: (d.thinkingLevel as string | null) ?? null,
                  supportedThinkingLevels: (d.supportedThinkingLevels as string[]) ?? [],
                }
              : s,
          );
          break;
        case "play_state":
          if (isPlayState(d)) onPlayState?.(d);
          break;
        case "play_prompt":
          // A message the daemon delivered (from the Lead, or a teammate's reply):
          // no window sent it, so its bubble arrives here.
          if (typeof d.text === "string") {
            const play = playBubbleOf(d);
            pushItem({
              kind: "user",
              id: nextId(),
              text: d.text,
              at: Date.now(),
              ...(play ? { play } : {}),
            });
          }
          break;
        case "goal_state":
          // The user started the goal: the window switches to its world view.
          setState((s) => {
            if (!s?.goal || s.goal.id !== d.id) return s;
            const phase = d.phase === "active" || d.phase === "briefing" ? d.phase : s.goal.phase;
            const critterModel =
              typeof d.critterModel === "string" || d.critterModel === null
                ? d.critterModel
                : s.goal.critterModel;
            const paused = typeof d.paused === "boolean" ? d.paused : s.goal.paused;
            return { ...s, goal: { ...s.goal, phase, critterModel, paused } };
          });
          break;
        case "plan_mode":
          // Back in plan mode to revise a plan (no new "entering plan" banner).
          setState((s) => (s ? { ...s, planMode: d.active === true } : s));
          break;
        case "plan_enter":
          setState((s) => (s ? { ...s, planMode: true } : s));
          pushItem({ kind: "plan", id: nextId(), reason: String(d.reason ?? "") });
          break;
        case "ask_user":
          // The agent's turn is parked on this question until App POSTs the
          // answers back (or the run ends and `run_end` closes the band). A
          // malformed frame is dropped rather than rendered as an empty band
          // the user could never answer.
          if (isAskUserPrompt(d)) pushItem({ kind: "ask", id: nextId(), prompt: d });
          break;
        case "ask_user_deferred":
          // Soft deadline passed: the agent continued on its best guess, but the
          // band stays answerable — a later answer is sent to it as a message.
          if (typeof d.id === "string") {
            const promptId = d.id;
            setItems((prev) => markAskDeferred(prev, promptId));
          }
          break;
        case "ask_user_answered":
          // Autopilot Ken answered the card in the user's place.
          if (typeof d.id === "string" && typeof d.answers === "object" && d.answers !== null) {
            const promptId = d.id;
            const answers: Record<string, string | string[]> = {};
            for (const [key, value] of Object.entries(d.answers as Record<string, unknown>)) {
              if (typeof value === "string") answers[key] = value;
              else if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
                answers[key] = value as string[];
              }
            }
            setItems((prev) => completeAskFromSidecar(prev, promptId, answers, nextId));
          }
          break;
        case "ask_user_left":
          // Autopilot Ken left the card to the user; it stays open.
          if (typeof d.id === "string") {
            const promptId = d.id;
            const reason = typeof d.reason === "string" ? d.reason : "";
            setItems((prev) => markAskLeftByKen(prev, promptId, reason));
          }
          break;
        case "ask_user_closed":
          // A newer question or a new session superseded deferred questions.
          if (Array.isArray(d.ids)) {
            const ids = d.ids.filter((id): id is string => typeof id === "string");
            setItems((prev) => closeAsks(prev, ids));
          }
          break;
        case "plan_progress": {
          // The sidecar reads the live approved-plan file, so this snapshot
          // stays accurate even if implementation expands or rewrites `## Steps`.
          // It is authoritative over the approval-time count and local streamed
          // marker detection, both of which can be stale between tool calls.
          const { total, completed, steps } = parsePlanProgress(d);
          setPlanSteps(steps);
          planTotalRef.current = total;
          planDoneRef.current = completed;
          setPlanTotal(total);
          setPlanDone(completed);
          break;
        }
        case "plan_exit": {
          setState((s) => (s ? { ...s, planMode: false } : s));
          // Always stash the submitted plan: autopilot needs the content to
          // seed the plan-progress widget if Ken approves it, and manual accept
          // needs the path when autopilot is off.
          planReviewPathRef.current = typeof d.planPath === "string" ? d.planPath : null;
          planReviewContentRef.current = String(d.content ?? "");
          // Don't open the box yet: the submitting run is still finishing (an
          // Accept now is refused) and autopilot Ken may still decide. The
          // sidecar sends plan_review once the plan is genuinely the user's.
          setPlanReview(null);
          break;
        }
        case "plan_review":
          openPlanReview(d);
          break;
        case "autopilot_plan_accepted":
          // Keep an approval-time fallback for older sidecars, close the review
          // modal, and render the approved marker. Current sidecars override this
          // fallback with the canonical live-file count on session_reset.
          pendingPlanTotalRef.current = planReviewContentRef.current
            ? countPlanSteps(planReviewContentRef.current)
            : 0;
          planReviewContentRef.current = null;
          setPlanReview(null);
          endStreamingText();
          pushItem({
            kind: "autopilot",
            id: nextId(),
            phase: "plan_approved",
            reason: typeof d.reason === "string" ? d.reason : undefined,
          });
          break;
        case "autopilot_prompted":
          // Autopilot-only plan revision path: Ken rejected/refined the plan and
          // the sidecar injected a revision prompt into GG Coder. Close the
          // stale human review modal so autopilot visibly continues. In
          // non-autopilot mode this frame never exists, so the normal modal +
          // manual Accept/Feedback/Reject flow stays unchanged.
          planReviewContentRef.current = null;
          planReviewPathRef.current = null;
          setPlanReview(null);
          break;
        case "tasks":
          setTasks((d.tasks as BackgroundTask[] | undefined) ?? []);
          break;
        case "tasks_list":
          // Project task list refresh (run-all advance, status flips).
          setProjectTasks((d.tasks as ProjectTask[] | undefined) ?? []);
          break;
        case "task_start":
          // A task run just opened a fresh session; show its title at the top of
          // the (already-cleared) transcript so the user sees what's running.
          pushItem({ kind: "task", id: nextId(), title: String(d.title ?? "") });
          break;
        case "fix_all_step":
          // A Fix all step opened a fresh session: head it with "Fix 3 of 41 · …", as a task run does.
          pushItem({ kind: "task", id: nextId(), title: String(d.title ?? "") });
          break;
        case "tasks_run_done":
          // Run-all sweep finished — nothing to render; the modal reflects it.
          break;
        case "queued": {
          setQueuedCount(Number(d.count ?? 0));
          // The sidecar sends the full pending list alongside the depth so each
          // row can offer an individual cancel.
          const list = Array.isArray(d.messages) ? (d.messages as QueuedMessage[]) : [];
          setQueuedMessages(list);
          const previousQueue = queueSnapshotRef.current;
          const returned = new Set(Array.isArray(d.returnedIds) ? d.returnedIds : []);
          const cancelled = previousQueue.find((m) => m.id === d.cancelledId);
          const cancelledIndex = cancelled
            ? previousQueue
                .filter((m) => m.text === cancelled.text)
                .findIndex((m) => m.id === cancelled.id)
            : -1;
          queueSnapshotRef.current = list;
          // This event also fires when the agent CONSUMES queued steering at a
          // turn boundary (the sidecar re-broadcasts `queue_drained` here), so
          // drop the pending affordance from bubbles that have left the queue.
          // Waiting for run_end instead would keep a message marked "queued" for
          // minutes after the agent already acted on it, which reads as though it
          // were still waiting and prompts a needless cancel.
          //
          // Matching is by COUNT per text, not set membership, because bubbles
          // carry no queue id: with two identical queued messages and one
          // consumed, the text is still present and a set test would clear
          // neither. Comparing counts clears exactly one.
          const pendingByText = new Map<string, number>();
          for (const m of list) pendingByText.set(m.text, (pendingByText.get(m.text) ?? 0) + 1);

          // A bubble is marked queued optimistically, before the sidecar acks the
          // enqueue. Clearing one that has never appeared in a pending list would
          // be permanent (nothing ever re-sets the flag), so only texts we have
          // actually seen queued are eligible.
          for (const [text, count] of pendingByText) {
            const seen = ackedQueueTextsRef.current.get(text) ?? 0;
            if (count > seen) ackedQueueTextsRef.current.set(text, count);
          }

          setItems((prev) => {
            if (returned.size > 0) {
              const ids = queueIdsForBubbles(prev, previousQueue);
              prev = prev.filter((it) => !returned.has(ids.get(it.id)?.id));
            }
            // Remove only a server-confirmed cancellation, before counting drains.
            // Match its ordinal in the previous queue so duplicate text is safe.
            if (cancelled && cancelledIndex >= 0) {
              let index = 0;
              prev = prev.filter((it) => {
                if (it.kind !== "user" || !it.queued || it.text !== cancelled.text) return true;
                return index++ !== cancelledIndex;
              });
            }
            // How many queued bubbles exist per text, so the number the agent has
            // taken is (bubbles - still pending).
            const bubbleCount = new Map<string, number>();
            for (const it of prev) {
              if (it.kind !== "user" || !it.queued) continue;
              if (!ackedQueueTextsRef.current.has(it.text)) continue;
              bubbleCount.set(it.text, (bubbleCount.get(it.text) ?? 0) + 1);
            }
            const toClear = new Map<string, number>();
            for (const [text, bubbles] of bubbleCount) {
              const consumed = bubbles - (pendingByText.get(text) ?? 0);
              if (consumed > 0) toClear.set(text, consumed);
            }
            if (toClear.size === 0) return prev;

            // Clear from the FRONT: the queue is FIFO, so the earliest matching
            // bubble is the one the agent just consumed. `promoted` marks the
            // bubble for one animation beat so it morphs into a normal one
            // instead of snapping out of the dim/dashed queued look.
            return prev.map((it) => {
              if (it.kind !== "user" || !it.queued) return it;
              const left = toClear.get(it.text) ?? 0;
              if (left <= 0) return it;
              toClear.set(it.text, left - 1);
              return { ...it, queued: false, promoted: true };
            });
          });
          schedulePromotionEnd();
          break;
        }
        case "pr_card": {
          // A PR the agent, a sub-agent or the ship key opened, after the run's
          // reply. The same PR again replaces its older card.
          const card = d as unknown as PrCardData;
          if (typeof card.url !== "string" || typeof card.number !== "number") break;
          endStreamingText();
          const item = prCardItem(card, nextId());
          setItems((prev) => withPrCards(prev, [item]));
          break;
        }
        case "cache_warning": {
          // The prompt cache keeps missing, so every step costs full price.
          if (isCacheWarningEvent(e)) {
            endStreamingText();
            pushItem({ kind: "info", id: nextId(), text: cacheWarningText(e.data) });
          }
          break;
        }
        case "checkout_notice": {
          // The conversation reopened somewhere new for its branch.
          if (typeof d.text === "string" && d.text) {
            pushItem({ kind: "info", id: nextId(), text: d.text });
          }
          break;
        }
        case "security_block": {
          // A guard refused a step: a lasting row in the chat (the step line
          // above the composer is gone once the run ends).
          endStreamingText();
          pushItem({
            kind: "security",
            id: nextId(),
            rule: String(d.rule ?? ""),
            target: String(d.target ?? ""),
          });
          break;
        }
        case "security_notice": {
          // A project lockfile pins a package now known to be malware. Shown
          // once; the agent was already told to replace it (never a prompt).
          for (const message of takeNewSecurityNotices(
            [{ key: String(d.key ?? ""), message: String(d.message ?? "") }],
            localStorage,
          )) {
            toast(message, "warning", 12000);
          }
          break;
        }
        case "diagnostics": {
          // Raw post-edit feedback belongs to the agent, not the conversation.
          // The session still delivers it to the model and enforces verification;
          // don't add chat rows, split streamed answers, or release held drafts.
          break;
        }
        case "hook_armed": {
          // Pre-final hooks hold text back; other hooks are mid-loop.
          const armedKind = String(d.kind ?? "ideal");
          if (armedKind !== "ideal" && armedKind !== "verification") break;
          if (d.armed !== false) {
            armedHooksRef.current.add(armedKind);
            break;
          }
          armedHooksRef.current.delete(armedKind);
          // Disarming without the hook firing (autopilot takes verification over
          // mid-run) must not strand text collected while armed — but only once
          // no other pre-final hook still wants it held.
          if (armedHooksRef.current.size === 0) releaseHeldText();
          break;
        }
        case "hook": {
          const kind = String(d.kind ?? "ideal");
          if (isHookKind(kind)) {
            if (kind === "ideal" || kind === "verification") {
              // Draft dies here — held (never painted) in the normal armed path,
              // or removed from the transcript when arming came too late. Both
              // pre-final hooks replace that draft with a later, better answer.
              discardStreamingDraft();
            } else {
              // Mid-loop hooks interrupt real work: keep what was said.
              releaseHeldText();
              endStreamingText();
            }
            // One review can inject several times (the read-coverage retries
            // and their escalation), and each injection announces itself so the
            // draft it supersedes is discarded. The DISCARD must happen every
            // time; the notice is the same sentence, so stacking identical
            // copies just tells the user the same thing four times.
            pushItem(
              {
                kind: "hook",
                id: nextId(),
                hook: kind,
                ...(kind === "verification" &&
                (d.verificationReason === "recheck" || d.verificationReason === "check_review")
                  ? { verificationReason: d.verificationReason }
                  : {}),
              },
              { skipIfSameAsLast: true },
            );
          }
          break;
        }
        case "session_reset":
          // Approval resets the model context, not the conversation on screen.
          // Buffered sub-agent snapshots are dropped, not flushed: a late
          // flush would recreate a stale group in the fresh transcript.
          dropPendingSubagentSnapshots();
          // Old queue acknowledgements must not gate clears in the new context.
          ackedQueueTextsRef.current.clear();
          queueSnapshotRef.current = [];
          armedHooksRef.current.clear();
          heldTextRef.current = "";
          if (heldSegRef.current) heldSegRef.current.dropped = true;
          heldSegRef.current = null;
          if (streamingIdRef.current !== null) liveText.release(streamingIdRef.current);
          stickToBottomRef.current = true;
          {
            const decision = pendingPlanDecisionRef.current;
            const approved =
              typeof d.planTotal === "number" || pendingPlanTotalRef.current !== null;
            pendingPlanDecisionRef.current = null;
            if (decision) pushItem({ kind: "plan_decision", id: nextId(), decision });
            else if (!approved) setItems([]);
          }
          // Do not carry the previous run’s status into the new context.
          setStatus("ready");
          setLiveToolFeed([]);
          setTokens(0);
          setDoneStatus(null);
          setContextTokens(0);
          setPlanReview(null);
          planReviewContentRef.current = null;
          {
            // On an accept-driven reset, restore the approved plan's step count
            // instead of zeroing it (the widget tracks the implementation run).
            const eventTotal =
              typeof d.planTotal === "number" && Number.isFinite(d.planTotal)
                ? Math.max(0, Math.floor(d.planTotal))
                : null;
            const carriedTotal = eventTotal ?? pendingPlanTotalRef.current ?? 0;
            pendingPlanTotalRef.current = null;
            planTotalRef.current = carriedTotal;
            planDoneRef.current = new Set();
            setPlanTotal(carriedTotal);
            setPlanSteps([]);
            setPlanDone(new Set());
          }
          setAttachments([]);
          setQueuedCount(0);
          setQueuedMessages([]);
          // The old session's title and file belong to it: the title row and
          // the sidebar must not carry them into the new one. An accepted
          // plan's build continues the same conversation, so its reset sends it.
          {
            const keptTitle =
              typeof d.sessionTitle === "string" && d.sessionTitle.trim()
                ? d.sessionTitle
                : undefined;
            // The new file, when the reset names it (the sidebar matches the window by it).
            const nextPath = typeof d.sessionPath === "string" ? d.sessionPath : "";
            // An accepted plan's build continues this conversation in a new file.
            const lastPath = stateRef.current?.sessionPath;
            if (typeof d.planTotal === "number" && lastPath && nextPath && lastPath !== nextPath)
              continueSession(lastPath, nextPath);
            const conversationId =
              typeof d.conversationId === "string" ? d.conversationId : undefined;
            setState((s) =>
              s ? { ...s, sessionTitle: keptTitle, sessionPath: nextPath, conversationId } : s,
            );
          }
          endStreamingText();
          subagentGroupIdRef.current = null;
          subagentGroupByAgentRef.current.clear();
          break;
        case "models_change":
          // The set of usable models changed: local-model discovery landed
          // (boot scan, manual scan, endpoint added/removed) or a provider was
          // connected/disconnected. Without this, neither the models found on
          // the user's machine nor the ones a fresh login unlocks reach the
          // picker until the session is reopened.
          //
          // `null` means the refetch failed — keep what we have. `[]` is a real
          // answer (the last provider was disconnected) and must clear the picker.
          void listModels().then((available) => {
            if (available) setModels(available);
          });
          break;
        case "extras":
          // Context window / git status refresh (model switch, run end).
          setState((s) =>
            s
              ? {
                  ...s,
                  contextWindow: (d.contextWindow as number | undefined) ?? s.contextWindow,
                  gitBranch: (d.gitBranch as string | null | undefined) ?? s.gitBranch,
                  isGitRepo: (d.isGitRepo as boolean | undefined) ?? s.isGitRepo,
                  gitDirtyFileCount:
                    (d.gitDirtyFileCount as number | undefined) ?? s.gitDirtyFileCount,
                  // null is meaningful here (counts unknown → chips hidden), so
                  // only fall back to the old value when the field is absent.
                  gitHubIssues:
                    d.gitHubIssues !== undefined
                      ? (d.gitHubIssues as number | null)
                      : s.gitHubIssues,
                  gitHubPRs:
                    d.gitHubPRs !== undefined ? (d.gitHubPRs as number | null) : s.gitHubPRs,
                  gitHubRepoUrl:
                    d.gitHubRepoUrl !== undefined
                      ? (d.gitHubRepoUrl as string | null)
                      : s.gitHubRepoUrl,
                  gitHubCI:
                    d.gitHubCI !== undefined ? (d.gitHubCI as AgentState["gitHubCI"]) : s.gitHubCI,
                  additionalRoots: (d.additionalRoots as string[] | undefined) ?? s.additionalRoots,
                  worktreeOf:
                    d.worktreeOf !== undefined ? (d.worktreeOf as string | null) : s.worktreeOf,
                  ggWorktreeOf:
                    d.ggWorktreeOf !== undefined
                      ? (d.ggWorktreeOf as string | null)
                      : s.ggWorktreeOf,
                  play: (d.play as boolean | undefined) ?? s.play,
                  sessionPath: (d.sessionPath as string | undefined) ?? s.sessionPath,
                }
              : s,
          );
          setTasks((d.tasks as BackgroundTask[] | undefined) ?? []);
          break;

        // Ken (mentor) events (`ken_*`) are handled by the useKenMentor hook via
        // the early-return guard at the top of this handler.
      }
    },
    [
      onPlayState,
      handleKenEvent,
      handleAutopilotEvent,
      handleShellEvent,
      handleActivityEvent,
      appendAssistant,
      fillReplyGap,
      pushItem,
      finalizeThinking,
      endStreamingText,
      discardStreamingDraft,
      releaseHeldText,
      schedulePromotionEnd,
      flushSubagentSnapshots,
      dropPendingSubagentSnapshots,
      nextId,
      setItems,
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
      setAttachments,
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
      openPlanReview,
      restoreSessionProgress,
      onGoalNeedsResume,
      onRunEnd,
    ],
  );

  return { handleEvent, pushItem, endStreamingText, forgetCompaction };
}

function isPlayState(value: unknown): value is PlayState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<PlayState>;
  return Array.isArray(v.channels) && Array.isArray(v.requests);
}

/** The Play label a delivered prompt's frame carries, or null. */
export function playBubbleOf(d: Record<string, unknown>): PlayBubble | null {
  for (const [key, kind] of [
    ["playMessage", "message"],
    ["playReply", "reply"],
  ] as const) {
    const value = d[key];
    if (typeof value === "object" && value !== null) {
      const { from, title, project, sessionPath } = value as Record<string, unknown>;
      if (typeof from === "string" && from) {
        return {
          kind,
          from,
          // A job's short title, and a reply's coder session (its Open work link).
          ...(typeof title === "string" && title.trim() ? { title: title.trim() } : {}),
          ...(typeof project === "string" && project ? { project } : {}),
          ...(typeof sessionPath === "string" && sessionPath ? { sessionPath } : {}),
        };
      }
    }
  }
  return null;
}
