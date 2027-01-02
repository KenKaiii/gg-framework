import type { NextStepsSource } from "./agent";
import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { getState, type SidecarEvent } from "./agent";
import type { Item } from "./App";
import { readChatError } from "./chat-error";
import { filledReply, type LiveTextStore } from "./live-text";

/**
 * Ken Kai (mentor agent) client state + event handling, extracted from App.tsx.
 *
 * Ken runs as a second, read-only agent alongside the GG Coder build session, so
 * his activity is fully independent: his own running flag, token count, and
 * thinking timer (mirroring the build session's so his activity bar reads the
 * same), plus his own streaming bubble in the shared transcript. All of it is
 * driven by the `ken_*` family of SSE events, which `handleKenEvent` consumes.
 *
 * The hook owns no transcript array of its own — it appends/updates Ken bubbles
 * through the App's `setItems` (so Ken's messages interleave with the build
 * transcript) and mints ids with the App's shared `nextId` (so ids stay globally
 * unique). Only the `Item` type is imported, type-only, so there's no runtime
 * import cycle with App.
 */
export interface KenMentor {
  /** True while Ken is mid-run (drives his activity bar's visibility). */
  kenRunning: boolean;
  /** Accumulated output tokens for Ken's current run. */
  kenTokens: number;
  /** Timestamp (ms) Ken's run began, or null when idle. */
  kenRunStartTs: number | null;
  /** True while Ken is actively emitting reasoning/thinking. */
  kenIsThinking: boolean;
  /** Timestamp (ms) Ken's current thinking span began, or null. */
  kenThinkingStartTs: number | null;
  /** Completed thinking time (ms) from earlier spans in this run. */
  kenThinkingAccumMs: number;
  /**
   * Handle one `ken_*` SSE event. Returns true when the event belonged to Ken
   * and was consumed, so the caller can early-return; false for anything else.
   */
  handleKenEvent: (e: SidecarEvent) => boolean;
}

export function useKenMentor(opts: {
  setItems: Dispatch<SetStateAction<Item[]>>;
  nextId: () => number;
  /** Where Ken's streaming reply grows until it ends (live-text.ts). */
  liveText: LiveTextStore;
}): KenMentor {
  const { setItems, nextId, liveText } = opts;

  const [kenRunning, setKenRunning] = useState(false);
  // Ken's own activity metrics, mirroring the build session's so Ken's activity
  // bar shows the SAME elapsed/tokens/thinking readout (just tinted to Ken).
  const [kenTokens, setKenTokens] = useState(0);
  const [kenRunStartTs, setKenRunStartTs] = useState<number | null>(null);
  const [kenIsThinking, setKenIsThinking] = useState(false);
  const [kenThinkingStartTs, setKenThinkingStartTs] = useState<number | null>(null);
  const [kenThinkingAccumMs, setKenThinkingAccumMs] = useState(0);
  const kenTokensRef = useRef(0);
  const kenThinkingStartRef = useRef<number | null>(null);
  const kenThinkingAccumRef = useRef(0);
  // Id of the active Ken streaming bubble (null when Ken isn't streaming).
  const origin = useRef<NextStepsSource | undefined>(undefined);
  const startThread = useCallback(
    (data: unknown) => {
      const thread = data as { source?: NextStepsSource; text?: string } | undefined;
      const src = thread?.source;
      if (
        typeof src?.runId !== "string" ||
        typeof src.conversationId !== "string" ||
        typeof thread?.text !== "string"
      ) {
        origin.current = undefined;
        return;
      }
      if (origin.current?.runId === src.runId) return;
      origin.current = src;
      const id = nextId(),
        text = `@Ken ${thread.text}`;
      setItems((prev) => [...prev, { kind: "user", ken: true, id, text, kenSource: src }]);
    },
    [nextId, setItems],
  );
  const kenStreamingIdRef = useRef<number | null>(null);

  // Ken's streaming bubble, kept independent of GG Coder's path. The first
  // delta adds the bubble to `items`; later deltas grow it in the live-text
  // store, which re-renders only his row instead of the whole App per token.
  const appendKen = useCallback(
    (text: string) => {
      const current = kenStreamingIdRef.current;
      if (current === null) {
        const id = nextId();
        kenStreamingIdRef.current = id;
        liveText.begin(id, text);
        const kenSource = origin.current;
        setItems((prev) => [
          ...prev,
          { kind: "ken", id, text, ...(kenSource ? { kenSource } : {}) },
        ]);
      } else {
        liveText.append(current, text);
      }
    },
    [liveText, setItems, nextId],
  );

  // Where Ken's reply stands, in the sidecar's count and in this window's text.
  // They part when the window missed some of it (joined mid-reply, or its
  // stream dropped); the sidecar's copy fills the gap.
  const kenReplyEndRef = useRef(0);
  const kenReplyLenRef = useRef(0);
  const fillKenGap = useCallback(
    (id: number, appAt: number, offset: number, chunk: string) => {
      void getState().then(
        (st) => {
          const sofar = typeof st.kenStreamingReply === "string" ? st.kenStreamingReply : "";
          const fill = (text: string): string | null =>
            filledReply(text, appAt, sofar, offset, chunk);
          let filled = false;
          const live = liveText.update(id, (text) => {
            const next = fill(text);
            filled = next !== null;
            return next ?? text;
          });
          if (!live) {
            setItems((prev) =>
              prev.map((it) =>
                it.kind === "ken" && it.id === id ? { ...it, text: fill(it.text) ?? it.text } : it,
              ),
            );
          } else if (filled && kenStreamingIdRef.current === id) {
            kenReplyLenRef.current += offset - appAt;
          }
        },
        () => undefined,
      );
    },
    [liveText, setItems],
  );

  // Ends the CURRENT Ken streaming bubble (also called mid-turn on tool calls to
  // break the bubble so post-tool text starts a fresh paragraph), writing its
  // final text into `items` once.
  const endKenStreaming = useCallback(() => {
    const current = kenStreamingIdRef.current;
    kenStreamingIdRef.current = null;
    if (current === null) return;
    const final = liveText.get(current);
    if (final !== undefined) {
      setItems((prev) =>
        prev.map((it) => (it.kind === "ken" && it.id === current ? { ...it, text: final } : it)),
      );
    }
    liveText.release(current);
  }, [liveText, setItems]);

  // Close Ken's open thinking span (if any), folding its duration into the
  // accumulator. Mirrors the build's finalizeThinking. Called when text or a
  // tool begins, or the run ends, so the thinking timer doesn't over-count.
  const finalizeKenThinking = useCallback(() => {
    if (kenThinkingStartRef.current !== null) {
      kenThinkingAccumRef.current += Date.now() - kenThinkingStartRef.current;
      kenThinkingStartRef.current = null;
      setKenThinkingAccumMs(kenThinkingAccumRef.current);
      setKenThinkingStartTs(null);
    }
    setKenIsThinking(false);
  }, []);

  const handleKenEvent = useCallback(
    (e: SidecarEvent): boolean => {
      const d = e.data as Record<string, unknown>;
      switch (e.type) {
        // ── Ken Kai (mentor agent) ──────────────────────────────
        // Separate event family so Ken's reply renders in its own magenta
        // bubble and never touches GG Coder's streaming bubble / tool feed.
        // Opening or reconnecting to a session: Ken's state is that session's.
        // Not consumed: the rest of the app reads `ready` too.
        case "ready":
          startThread(d.kenThread);
          if (d.kenRunning === true) {
            setKenRunning(true);
            setKenRunStartTs((start) => start ?? Date.now());
          } else {
            setKenRunning(false);
            endKenStreaming();
            finalizeKenThinking();
            setKenRunStartTs(null);
          }
          return false;
        case "ken_run_start":
          startThread(d);
          setKenRunning(true);
          endKenStreaming();
          // Reset Ken's activity metrics for this run (mirrors the build run_start).
          kenTokensRef.current = 0;
          kenThinkingStartRef.current = null;
          kenThinkingAccumRef.current = 0;
          setKenTokens(0);
          setKenRunStartTs(Date.now());
          setKenIsThinking(false);
          setKenThinkingStartTs(null);
          setKenThinkingAccumMs(0);
          return true;
        case "ken_text_delta":
          // First visible output ends any thinking span (mirrors finalizeThinking).
          finalizeKenThinking();
          {
            const chunk = String(d.text ?? "");
            const offset = typeof d.offset === "number" ? d.offset : null;
            if (kenStreamingIdRef.current === null) {
              kenReplyEndRef.current = 0;
              kenReplyLenRef.current = 0;
            }
            const appAt = kenReplyLenRef.current;
            const missed = offset !== null && chunk !== "" && offset > kenReplyEndRef.current;
            appendKen(chunk);
            kenReplyLenRef.current += chunk.length;
            if (offset !== null) kenReplyEndRef.current = offset + chunk.length;
            const bubble = kenStreamingIdRef.current;
            if (missed && bubble !== null) fillKenGap(bubble, appAt, offset, chunk);
          }
          return true;
        case "ken_thinking_delta":
          if (kenThinkingStartRef.current === null) {
            const now = Date.now();
            kenThinkingStartRef.current = now;
            setKenThinkingStartTs(now);
            setKenIsThinking(true);
          }
          return true;
        // A tool runs mid-turn: end Ken's current bubble so text streamed AFTER
        // the tool starts a fresh paragraph instead of gluing onto the pre-tool
        // text ("...work.Local tools..."). Mirrors the build session's
        // tool_call_start / server_tool_call handling. Covers both client tools
        // (read/grep) and Anthropic's native server web_search.
        case "ken_tool_call_start":
        case "ken_server_tool_call":
          // Close any open thinking span (mirrors the build's finalizeThinking on
          // tool_call_start) so the timer doesn't keep counting while a tool runs.
          finalizeKenThinking();
          endKenStreaming();
          return true;
        case "ken_turn_end": {
          const usage = d.usage as { outputTokens?: number } | undefined;
          if (usage && typeof usage.outputTokens === "number") {
            kenTokensRef.current += usage.outputTokens;
            setKenTokens(kenTokensRef.current);
          }
          return true;
        }
        case "ken_run_end":
          origin.current = undefined;
          setKenRunning(false);
          endKenStreaming();
          // Close any open thinking span so the final readout is accurate.
          finalizeKenThinking();
          setKenRunStartTs(null);
          return true;
        case "ken_error": {
          origin.current = undefined;
          setKenRunning(false);
          endKenStreaming();
          setKenIsThinking(false);
          setKenRunStartTs(null);
          setItems((prev) => [
            ...prev,
            { kind: "error", id: nextId(), ...readChatError(d, "ken_error") },
          ]);
          return true;
        }
        // ken_tool_call_update / ken_tool_call_end carry Ken's read-only tool
        // activity; the activity bar (kenRunning) is the indicator, so they need
        // no transcript row. (ken_tool_call_start IS handled above to break the
        // streaming bubble around mid-turn tool calls.) Consume them so the
        // caller doesn't fall through to the build-event switch.
        case "ken_tool_call_update":
        case "ken_tool_call_end":
          return true;
        default:
          return false;
      }
    },
    [startThread, appendKen, endKenStreaming, finalizeKenThinking, fillKenGap, setItems, nextId],
  );

  return {
    kenRunning,
    kenTokens,
    kenRunStartTs,
    kenIsThinking,
    kenThinkingStartTs,
    kenThinkingAccumMs,
    handleKenEvent,
  };
}
