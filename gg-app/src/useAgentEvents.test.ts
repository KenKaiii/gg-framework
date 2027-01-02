// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createRef } from "react";
import type { MutableRefObject } from "react";

// playSound builds an <audio> element and ./agent calls Tauri APIs at module
// scope (getCurrentWebviewWindow) which blow up in jsdom. Fully stub both.
vi.mock("./sounds", () => ({ playSound: vi.fn() }));
vi.mock("./agent", () => ({
  listModels: vi.fn().mockResolvedValue([]),
  getState: vi.fn().mockResolvedValue({}),
  // The payload check itself is covered in cache-warning.test.ts.
  isCacheWarningEvent: (e: { type: string }) => e.type === "cache_warning",
}));

import { getState, listModels } from "./agent";
import { playSound } from "./sounds";
import {
  parsePlanProgress,
  playBubbleOf,
  useAgentEvents,
  withCallsEnded,
  type AgentEventsDeps,
} from "./useAgentEvents";
import { createLiveTextStore } from "./live-text";
import * as planSteps from "./plan-steps";
import type { Item } from "./App";
import type { AgentState, SidecarEvent } from "./agent";
import { nextId, type LiveToolEntry } from "./transcript-item";
import type { SubAgentLine } from "./SubAgentFeed";
import { collectFloorAgents, type CritterGroup } from "./floor-agents";
import { EMPTY_TALLY, floorPhase, tallyGoal } from "./goal-progress";

const ev = (type: string, data: Record<string, unknown> = {}): SidecarEvent =>
  ({ type, data }) as SidecarEvent;

// subagent_state snapshots are buffered and flushed on a 150ms timer (burst
// coalescing). Tests that assert on subagent groups let the flush fire first.
const flushSubagents = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
};

function setup(
  handleKenEvent: (e: SidecarEvent) => boolean = () => false,
  initialState: Partial<AgentState> = {},
  handleAutopilotEvent: (e: SidecarEvent) => boolean = () => false,
) {
  let items: Item[] = [];
  const setItems = (u: Item[] | ((prev: Item[]) => Item[])): void => {
    items = typeof u === "function" ? u(items) : u;
  };

  // Track the outputs the assertions read; spy the rest so nothing throws.
  let liveToolFeed: LiveToolEntry[] = [];
  let planReview: string | null = null;
  const setLiveToolFeed = vi.fn(
    (u: LiveToolEntry[] | ((p: LiveToolEntry[]) => LiveToolEntry[])) => {
      liveToolFeed = typeof u === "function" ? u(liveToolFeed) : u;
    },
  ) as unknown as AgentEventsDeps["setLiveToolFeed"];
  const setRunning = vi.fn() as unknown as AgentEventsDeps["setRunning"];
  const setTokens = vi.fn() as unknown as AgentEventsDeps["setTokens"];

  // Real reducer-style state holder so functional setState updates (used by
  // model_change / ken_model_change spreads) apply against a base state.
  let agentState: AgentState | null = {
    provider: "anthropic",
    model: "claude-opus-5-5",
    cwd: "/tmp/proj",
    running: false,
    ...initialState,
  } as AgentState;
  const stateRef = createRef() as MutableRefObject<AgentEventsDeps["stateRef"]["current"]>;
  const setState = ((u: AgentState | null | ((p: AgentState | null) => AgentState | null)) => {
    agentState = typeof u === "function" ? u(agentState) : u;
    stateRef.current = agentState;
  }) as AgentEventsDeps["setState"];

  let models: unknown[] = [];
  const setModels = ((u: unknown) => {
    models =
      typeof u === "function" ? (u as (p: unknown[]) => unknown[])(models) : (u as unknown[]);
  }) as unknown as AgentEventsDeps["setModels"];

  const noop = (): void => {};
  stateRef.current = agentState;
  const deps: AgentEventsDeps = {
    setItems: setItems as AgentEventsDeps["setItems"],
    nextId,
    handleKenEvent,
    handleAutopilotEvent,
    handleActivityEvent: vi.fn(),
    setState,
    setTasks: noop as unknown as AgentEventsDeps["setTasks"],
    setProjectTasks: noop as unknown as AgentEventsDeps["setProjectTasks"],
    setStatus: vi.fn<AgentEventsDeps["setStatus"]>(),
    setRunning,
    setLiveToolFeed,
    setTokens,
    setContextTokens: noop as unknown as AgentEventsDeps["setContextTokens"],
    setDoneStatus: vi.fn<AgentEventsDeps["setDoneStatus"]>(),
    setIsThinking: noop as unknown as AgentEventsDeps["setIsThinking"],
    setThinkingStartTs: noop as unknown as AgentEventsDeps["setThinkingStartTs"],
    setThinkingAccumMs: noop as unknown as AgentEventsDeps["setThinkingAccumMs"],
    setPlanTotal: noop as unknown as AgentEventsDeps["setPlanTotal"],
    setPlanSteps: vi.fn<AgentEventsDeps["setPlanSteps"]>(),
    setPlanDone: noop as unknown as AgentEventsDeps["setPlanDone"],
    setPlanReview: ((u: string | null | ((p: string | null) => string | null)) => {
      planReview = typeof u === "function" ? u(planReview) : u;
    }) as AgentEventsDeps["setPlanReview"],
    setQueuedCount: vi.fn<AgentEventsDeps["setQueuedCount"]>(),
    setQueuedMessages: vi.fn<AgentEventsDeps["setQueuedMessages"]>(),
    setAttachments: noop as unknown as AgentEventsDeps["setAttachments"],
    refreshCommandList: noop,
    setModels,
    stateRef,
    planDoneRef: { current: new Set<number>() },
    planTotalRef: { current: 0 },
    planReviewPathRef: { current: null },
    pendingPlanTotalRef: { current: null },
    pendingPlanDecisionRef: { current: null },
    stickToBottomRef: { current: true },
    liveText: createLiveTextStore(),
  };

  const hook = renderHook(() => useAgentEvents(deps));
  return {
    hook,
    deps,
    getItems: () => items,
    pushUserItem: (text: string, queued: boolean): void => {
      setItems((prev) => [...prev, { kind: "user", id: nextId(), text, queued } as Item]);
    },
    getLiveToolFeed: () => liveToolFeed,
    getPlanReview: () => planReview,
    getState: () => agentState,
    getModels: () => models,
    setRunning,
    setTokens,
  };
}

describe("useAgentEvents", () => {
  it("shows a live preview message as a user bubble with the picked element", () => {
    const { hook, getItems } = setup();
    act(() =>
      hook.result.current.handleEvent(
        ev("live_preview_prompt", {
          text: "Change to Spanish Latte",
          element: "<h2> Iced latte",
          queued: false,
        }),
      ),
    );
    expect(getItems()).toEqual([
      expect.objectContaining({
        kind: "user",
        text: "Change to Spanish Latte",
        attachments: [{ kind: "file", name: "<h2> Iced latte" }],
      }),
    ]);
  });

  it("shows files pasted into the live preview chat on its bubble, even with no text", () => {
    const { hook, getItems } = setup();
    act(() =>
      hook.result.current.handleEvent(
        ev("live_preview_prompt", {
          text: "",
          element: null,
          queued: false,
          images: ["data:image/png;base64,iVBORw0K", "javascript:alert(1)"],
          attachments: [{ kind: "file", name: "spec.pdf" }],
        }),
      ),
    );
    expect(getItems()).toEqual([
      expect.objectContaining({
        kind: "user",
        images: ["data:image/png;base64,iVBORw0K"],
        attachments: [{ kind: "file", name: "spec.pdf" }],
      }),
    ]);
  });

  it("shows a message sent from the phone as a user bubble", () => {
    const { hook, getItems } = setup();
    act(() =>
      hook.result.current.handleEvent(
        ev("phone_prompt", {
          text: "how's it going?",
          queued: false,
          attachments: [{ kind: "file", name: "spec.pdf" }],
        }),
      ),
    );
    expect(getItems()).toEqual([
      expect.objectContaining({
        kind: "user",
        text: "how's it going?",
        attachments: [{ kind: "file", name: "spec.pdf" }],
      }),
    ]);
  });

  it("shows a cache warning as an info row", () => {
    const { hook, getItems } = setup();
    act(() =>
      hook.result.current.handleEvent(
        ev("cache_warning", {
          provider: "openai",
          model: "gpt-6.3-astra",
          modelName: "GPT-6.3 Astra",
          reusePercent: 4,
          turns: 3,
          promptTokens: 85_000,
        }),
      ),
    );
    expect(getItems()).toEqual([
      {
        kind: "info",
        id: expect.any(Number),
        text: expect.stringContaining(
          "Prompt caching isn't working for GPT-6.3 Astra: only 4% of the last 3 requests",
        ),
      },
    ]);
  });

  it("updates task activity before an autopilot delegate consumes its event", () => {
    const { hook, deps } = setup(
      () => false,
      {},
      () => true,
    );
    const review = ev("autopilot_review_start");
    act(() => hook.result.current.handleEvent(review));
    expect(deps.handleActivityEvent).toHaveBeenCalledWith(review);
  });

  it("shows Unverified instead of completion and does not finish an approved plan", () => {
    const { hook, deps } = setup();
    act(() => hook.result.current.handleEvent(ev("run_start", {})));
    deps.planTotalRef.current = 2;
    deps.planDoneRef.current = new Set([1, 2]);
    act(() => hook.result.current.handleEvent(ev("run_end", { unverified: true })));
    expect(deps.setDoneStatus).toHaveBeenLastCalledWith(expect.stringMatching(/^Unverified /));
    expect(deps.planTotalRef.current).toBe(2);
    expect(deps.planDoneRef.current).toEqual(new Set([1, 2]));
  });

  it("forgets an interrupted session's run errors and counters before joining another run", () => {
    const { hook, deps } = setup();
    const onRunEnd = vi.fn<NonNullable<AgentEventsDeps["onRunEnd"]>>();
    deps.onRunEnd = onRunEnd;
    hook.rerender();
    act(() => {
      const { handleEvent, forgetSession } = hook.result.current;
      handleEvent(ev("run_start"));
      handleEvent(ev("turn_end", { usage: { outputTokens: 123 } }));
      handleEvent(ev("error", { headline: "Old session" }));
      forgetSession();
      handleEvent(ev("ready", { running: true }));
      handleEvent(ev("run_end"));
    });
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: "done", turns: 0, outputTokens: 0 }),
    );
  });

  it("reports how each run ended, with its turns and tokens, for the goal finish card", () => {
    const { hook, deps } = setup();
    const onRunEnd = vi.fn<NonNullable<AgentEventsDeps["onRunEnd"]>>();
    deps.onRunEnd = onRunEnd;
    hook.rerender();
    act(() => hook.result.current.handleEvent(ev("run_start", {})));
    act(() => hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 300 } })));
    act(() => hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 200 } })));
    act(() => hook.result.current.handleEvent(ev("run_end", {})));
    expect(onRunEnd).toHaveBeenLastCalledWith(
      expect.objectContaining({ turns: 2, outputTokens: 500, outcome: "done" }),
    );
    act(() => hook.result.current.handleEvent(ev("run_start", {})));
    act(() => hook.result.current.handleEvent(ev("run_end", { cancelled: true })));
    expect(onRunEnd).toHaveBeenLastCalledWith(
      expect.objectContaining({ turns: 0, outcome: "cancelled" }),
    );
  });

  beforeEach(() => vi.clearAllMocks());

  describe("run-end sounds", () => {
    const sounds = (): unknown[] => vi.mocked(playSound).mock.calls.map(([s]) => s);

    it("plays done for a clean run", () => {
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() => hook.result.current.handleEvent(ev("run_end", { failed: false })));
      expect(sounds()).toEqual(["done"]);
    });

    it("plays error, not done, when the agent errored but the run settled", () => {
      // The loop yields an error frame and returns, so run_end says failed:false.
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() => hook.result.current.handleEvent(ev("error", { headline: "Provider error" })));
      act(() => hook.result.current.handleEvent(ev("run_end", { failed: false })));
      expect(sounds()).toEqual(["error"]);
      // The next clean run is "done" again.
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() => hook.result.current.handleEvent(ev("run_end", { failed: false })));
      expect(sounds()).toEqual(["error", "done"]);
    });

    it("does not play done on top of the input cue for a submitted plan", () => {
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() =>
        hook.result.current.handleEvent(
          ev("plan_exit", { content: "Review this", planPath: "plan.md" }),
        ),
      );
      act(() => hook.result.current.handleEvent(ev("run_end", { failed: false })));
      expect(sounds()).toEqual([]);
    });

    it("plays error for a failed run", () => {
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() => hook.result.current.handleEvent(ev("run_end", { failed: true })));
      expect(sounds()).toEqual(["error"]);
    });

    it("stays silent on a cancel, even after an error frame", () => {
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("run_start", {})));
      act(() => hook.result.current.handleEvent(ev("error", { headline: "Aborted" })));
      act(() => hook.result.current.handleEvent(ev("run_end", { cancelled: true })));
      expect(sounds()).toEqual([]);
    });

    it("sounds an error that lands outside any run at once", () => {
      const { hook } = setup();
      act(() => hook.result.current.handleEvent(ev("error", { headline: "Compaction failed" })));
      expect(sounds()).toEqual(["error"]);
    });
  });

  describe("queued pill lifecycle", () => {
    it("removes the cancelled duplicate, not the identical message still pending", () => {
      const { hook, getItems, pushUserItem } = setup();
      pushUserItem("same", true);
      pushUserItem("same", true);
      const firstId = getItems()[0]!.id;
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 2,
            messages: [
              { id: "a", text: "same" },
              { id: "b", text: "same" },
            ],
          }),
        ),
      );
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 1,
            messages: [{ id: "a", text: "same" }],
            cancelledId: "b",
          }),
        ),
      );
      expect(getItems()).toEqual([
        expect.objectContaining({ id: firstId, text: "same", queued: true }),
      ]);
    });

    it("keeps newer enqueues and drains after cancellation, including repeated cancellation events", () => {
      const { hook, getItems, pushUserItem, deps } = setup();
      pushUserItem("cancel me", true);
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 1,
            messages: [{ id: "a", text: "cancel me" }],
          }),
        ),
      );
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 0,
            messages: [],
            cancelledId: "a",
          }),
        ),
      );
      expect(getItems()).toEqual([]);
      pushUserItem("newer", true);
      const pending = [{ id: "b", text: "newer" }];
      act(() => hook.result.current.handleEvent(ev("queued", { count: 1, messages: pending })));
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 1,
            messages: pending,
            cancelledId: "a",
          }),
        ),
      );
      expect(deps.setQueuedMessages).toHaveBeenLastCalledWith(pending);
      expect(getItems()).toEqual([expect.objectContaining({ text: "newer", queued: true })]);
      act(() => hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] })));
      expect(deps.setQueuedCount).toHaveBeenLastCalledWith(0);
      expect(deps.setQueuedMessages).toHaveBeenLastCalledWith([]);
      expect(getItems()).toEqual([expect.objectContaining({ text: "newer", queued: false })]);
    });

    it("preserves consumed input when cancellation loses the race", () => {
      const { hook, getItems, pushUserItem } = setup();
      pushUserItem("already running", true);
      act(() =>
        hook.result.current.handleEvent(
          ev("queued", {
            count: 1,
            messages: [{ id: "a", text: "already running" }],
          }),
        ),
      );
      act(() => hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] })));
      // Failed cancellation broadcasts the current list without a cancelled id.
      act(() => hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] })));
      expect(getItems()).toEqual([
        expect.objectContaining({ text: "already running", queued: false }),
      ]);
    });
    it("clears a bubble's queued pill as soon as the agent consumes it, mid-run", () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("first queued", true);
      pushUserItem("second queued", true);

      // The sidecar acknowledges both enqueues.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", {
            count: 2,
            messages: [
              { id: "a", text: "first queued" },
              { id: "b", text: "second queued" },
            ],
          }),
        );
      });
      // The agent drains ONE message at the turn boundary: the sidecar
      // re-broadcasts queue_drained as `queued` with the remaining list.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "b", text: "second queued" }] }),
        );
      });

      const users = getItems().filter((it) => it.kind === "user");
      expect(users[0]?.queued).toBe(false);
      // Marked for the queued→sent morph, so the bubble animates out of the dim
      // dashed look instead of snapping.
      expect(users[0]?.promoted).toBe(true);
      // The still-pending one keeps its pill.
      expect(users[1]?.queued).toBe(true);
      expect(users[1]?.promoted).toBeUndefined();
    });

    it("drops the morph flag once the animation beat is over", async () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("only queued", true);

      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "a", text: "only queued" }] }),
        );
      });
      act(() => {
        hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] }));
      });
      expect(getItems().find((it) => it.kind === "user")?.promoted).toBe(true);

      // Left set, the flag would replay the collapse whenever the transcript
      // remounts (a picker view taking the window and coming back).
      await act(async () => {
        await new Promise((r) => setTimeout(r, 400));
      });
      expect(getItems().find((it) => it.kind === "user")?.promoted).toBe(false);
    });

    it("clears the rest once the queue fully drains, still mid-run", () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("first queued", true);
      pushUserItem("second queued", true);

      act(() => {
        hook.result.current.handleEvent(
          ev("queued", {
            count: 2,
            messages: [
              { id: "a", text: "first queued" },
              { id: "b", text: "second queued" },
            ],
          }),
        );
      });
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "b", text: "second queued" }] }),
        );
      });
      act(() => {
        hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] }));
      });

      expect(
        getItems()
          .filter((it) => it.kind === "user")
          .every((it) => it.queued === false),
      ).toBe(true);
    });

    it("keeps the pill while the message is still pending", () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("still waiting", true);

      // A fresh enqueue (depth grew) must not clear anything.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "a", text: "still waiting" }] }),
        );
      });

      expect(getItems().find((it) => it.kind === "user")?.queued).toBe(true);
    });

    it("clears exactly one of two identical queued messages", () => {
      // Set membership would leave BOTH lit here: the text is still present in
      // the pending list, so nothing would ever clear until the queue emptied.
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("same text", true);
      pushUserItem("same text", true);

      // Both acknowledged as queued.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", {
            count: 2,
            messages: [
              { id: "a", text: "same text" },
              { id: "b", text: "same text" },
            ],
          }),
        );
      });
      // One consumed.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "b", text: "same text" }] }),
        );
      });

      const users = getItems().filter((it) => it.kind === "user");
      // FIFO: the older bubble is the one the agent took.
      expect(users[0]?.queued).toBe(false);
      expect(users[1]?.queued).toBe(true);
    });

    it("keeps the pill on a message the sidecar has not acknowledged yet", () => {
      // The bubble is marked queued optimistically. A queue snapshot that
      // predates the enqueue must not clear it, because nothing re-sets the flag.
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("first", true);
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "a", text: "first" }] }),
        );
      });

      // User sends a second message; its bubble exists before the sidecar acks.
      pushUserItem("second", true);
      // A stale snapshot arrives listing only the first message.
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "a", text: "first" }] }),
        );
      });

      const users = getItems().filter((it) => it.kind === "user");
      expect(users[1]?.queued).toBe(true);
    });

    it("forgets acknowledged queue texts on session reset", () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("recycled", true);
      act(() => {
        hook.result.current.handleEvent(
          ev("queued", { count: 1, messages: [{ id: "a", text: "recycled" }] }),
        );
      });
      act(() => {
        hook.result.current.handleEvent(ev("session_reset"));
      });

      // Same text queued again in the FRESH session, not yet acked.
      pushUserItem("recycled", true);
      act(() => {
        hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] }));
      });

      expect(getItems().find((it) => it.kind === "user")?.queued).toBe(true);
    });

    it("leaves already-sent bubbles untouched", () => {
      const { hook, getItems, pushUserItem, setRunning } = setup();
      act(() => setRunning(true));
      pushUserItem("sent normally", false);

      act(() => {
        hook.result.current.handleEvent(ev("queued", { count: 0, messages: [] }));
      });

      expect(getItems().find((it) => it.kind === "user")?.queued).toBe(false);
    });
  });

  it("removes the notice when compaction is skipped", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("compaction_start", { messageCount: 466 }));
      hook.result.current.handleEvent(
        ev("compaction_end", { compacted: false, originalCount: 466, newCount: 466 }),
      );
    });

    expect(getItems()).toEqual([]);
  });

  it("drops the aborted draft and shows a notice when a stream rule fires", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "TODO: later" }));
      hook.result.current.handleEvent(
        ev("stream_rule_triggered", { rules: ["no-todo"], source: "text" }),
      );
    });

    expect(getItems()).toEqual([
      expect.objectContaining({
        kind: "info",
        text: 'Rule "no-todo" caught the reply mid-stream — retrying',
      }),
    ]);
  });

  it("completes the notice when messages were compacted", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("compaction_start", { messageCount: 466 }));
      hook.result.current.handleEvent(
        ev("compaction_end", { compacted: true, originalCount: 466, newCount: 42 }),
      );
    });

    expect(getItems()).toEqual([
      expect.objectContaining({
        kind: "compaction",
        status: "done",
        originalCount: 466,
        newCount: 42,
      }),
    ]);
  });

  it("keeps the run owned while cancellation is pending", () => {
    const { hook, getState, setRunning } = setup(() => false, {
      running: true,
      runState: "running",
    });
    act(() => hook.result.current.handleEvent(ev("run_cancelling", { runState: "cancelling" })));
    expect(getState()).toMatchObject({ running: true, runState: "cancelling" });
    expect(setRunning).toHaveBeenLastCalledWith(true);
  });

  it("restores the running affordance after cancellation failure", () => {
    const { hook, getState, setRunning } = setup(() => false, {
      running: true,
      runState: "cancelling",
    });
    act(() => hook.result.current.handleEvent(ev("cancel_failed", { runState: "running" })));
    expect(getState()).toMatchObject({ running: true, runState: "running" });
    expect(setRunning).toHaveBeenLastCalledWith(true);
  });

  it("becomes idle only when the owning run emits run_end", () => {
    const { hook, getState, setRunning } = setup(() => false, {
      running: true,
      runState: "cancelling",
    });
    act(() => hook.result.current.handleEvent(ev("run_end", { cancelled: true })));
    expect(getState()).toMatchObject({ running: false, runState: "idle" });
    expect(setRunning).toHaveBeenLastCalledWith(false);
  });

  it("restores the empty-session welcome state after cancelling then starting a new session", () => {
    const { hook, deps, getItems, pushUserItem } = setup();
    pushUserItem("Stop this run", false);
    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("run_cancelling"));
      hook.result.current.handleEvent(ev("run_end", { cancelled: true }));
    });
    expect(deps.setStatus).toHaveBeenLastCalledWith("cancelled");
    expect(getItems()).toHaveLength(1);

    act(() => hook.result.current.handleEvent(ev("session_reset")));

    expect(getItems()).toEqual([]);
    expect(deps.setStatus).toHaveBeenLastCalledWith("ready");
    expect(deps.setDoneStatus).toHaveBeenLastCalledWith(null);
  });

  it("drops the old session's title and file on a new session, and learns the new file", () => {
    const { hook, getState } = setup(undefined, {
      sessionTitle: "hi there",
      sessionLabel: "hi there",
      sessionPath: "/s/old.jsonl",
    });

    act(() => hook.result.current.handleEvent(ev("session_reset")));
    expect(getState()?.sessionTitle).toBeUndefined();
    expect(getState()?.sessionLabel).toBeUndefined();
    expect(getState()?.sessionPath).toBe("");

    act(() => hook.result.current.handleEvent(ev("extras", { sessionPath: "/s/new.jsonl" })));
    expect(getState()?.sessionPath).toBe("/s/new.jsonl");
  });

  it("keeps planning messages and the approval when Autopilot starts the build", () => {
    const { hook, getItems, pushUserItem } = setup();
    pushUserItem("Plan the release", false);
    act(() => {
      hook.result.current.handleEvent(ev("autopilot_plan_accepted"));
      hook.result.current.handleEvent(ev("session_reset", { planTotal: 0 }));
    });
    expect(getItems()).toMatchObject([
      { kind: "user", text: "Plan the release" },
      { kind: "autopilot", phase: "plan_approved" },
    ]);
  });

  it("keeps the conversation and title when an accepted plan's build resets the context", () => {
    const { hook, deps, getItems, pushUserItem, getState } = setup(undefined, {
      sessionTitle: "plan the thing",
      sessionLabel: "plan the thing",
      sessionPath: "/s/plan.jsonl",
    });
    pushUserItem("plan the thing", false);
    deps.pendingPlanDecisionRef.current = "accepted";

    act(() =>
      hook.result.current.handleEvent(
        ev("session_reset", {
          planTotal: 3,
          sessionTitle: "plan the thing",
          sessionPath: "/s/build.jsonl",
        }),
      ),
    );
    expect(getItems()).toMatchObject([
      { kind: "user", text: "plan the thing" },
      { kind: "plan_decision", decision: "accepted" },
    ]);
    expect(getState()?.sessionTitle).toBe("plan the thing");
    expect(getState()?.sessionLabel).toBe("plan the thing");
    // Regression: the build's file only arrived at the run's end, so the sidebar listed it twice.
    expect(getState()?.sessionPath).toBe("/s/build.jsonl");
  });

  it("refreshes branch and uncommitted-file count from workspace extras", () => {
    const { hook, getState } = setup();

    act(() => {
      hook.result.current.handleEvent(
        ev("extras", { gitBranch: "feature/dirty", isGitRepo: true, gitDirtyFileCount: 4 }),
      );
    });

    expect(getState()).toMatchObject({
      gitBranch: "feature/dirty",
      isGitRepo: true,
      gitDirtyFileCount: 4,
    });
  });

  it("merges CI updates, preserves them in partial frames, and clears them on null", () => {
    const { hook, getState } = setup();
    const ci: NonNullable<AgentState["gitHubCI"]> = {
      key: "repo:sha:1.1",
      url: "https://github.com/owner/repo/actions/runs/1",
      active: true,
      total: 6,
      completed: 4,
      failed: 0,
      conclusion: null,
    };
    act(() => hook.result.current.handleEvent(ev("extras", { gitHubCI: ci })));
    expect(getState()?.gitHubCI).toEqual(ci);
    act(() => hook.result.current.handleEvent(ev("extras", { gitDirtyFileCount: 1 })));
    expect(getState()?.gitHubCI).toEqual(ci);
    act(() => hook.result.current.handleEvent(ev("extras", { gitHubCI: null })));
    expect(getState()?.gitHubCI).toBeNull();
  });

  it("text_delta streams assistant text into a single item", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Hello" }));
    });
    let items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "assistant", text: "Hello" });

    // First-token path creates the bubble synchronously; a second delta buffers
    // via the 100ms flush timer, so flush it by ending the stream
    // (endStreamingText drains the buffer).
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: " world" }));
      hook.result.current.endStreamingText();
    });
    items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "assistant", text: "Hello world" });
  });

  it("puts back the start of a reply joined midway, so its code fence isn't lost", async () => {
    vi.mocked(getState).mockResolvedValueOnce({
      streamingReply: "Options:\n\n```html\n<div>a</div>",
    } as AgentState);
    const { hook, getItems } = setup();
    await act(async () => {
      hook.result.current.handleEvent(ev("text_delta", { text: "<div>a</div>", offset: 18 }));
      await Promise.resolve();
    });
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "\n```", offset: 30 }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toMatchObject([
      { kind: "assistant", text: "Options:\n\n```html\n<div>a</div>\n```" },
    ]);
  });

  it("leaves a joined reply alone when the sidecar has moved on to another", async () => {
    vi.mocked(getState).mockResolvedValueOnce({ streamingReply: "Something else" } as AgentState);
    const { hook, getItems } = setup();
    await act(async () => {
      hook.result.current.handleEvent(ev("text_delta", { text: "tail", offset: 40 }));
      await Promise.resolve();
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toMatchObject([{ kind: "assistant", text: "tail" }]);
  });

  it("fills the middle of a reply its dropped stream missed", async () => {
    vi.mocked(getState).mockResolvedValueOnce({
      streamingReply: "One two three four",
    } as AgentState);
    const { hook, getItems } = setup();
    await act(async () => {
      hook.result.current.handleEvent(ev("text_delta", { text: "One ", offset: 0 }));
      // " two " never arrived.
      hook.result.current.handleEvent(ev("text_delta", { text: "three", offset: 8 }));
      await Promise.resolve();
    });
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: " four", offset: 13 }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toMatchObject([{ kind: "assistant", text: "One two three four" }]);
  });

  it("holds a draft for a hook armed before the window joined, with the draft's start filled in", async () => {
    vi.mocked(getState).mockResolvedValueOnce({ streamingReply: "Draft answer" } as AgentState);
    const { hook, getItems } = setup();
    await act(async () => {
      hook.result.current.handleEvent(
        ev("ready", { running: true, armedHooks: ["ideal"], compacting: false }),
      );
      hook.result.current.handleEvent(ev("text_delta", { text: "answer", offset: 6 }));
      await Promise.resolve();
    });
    expect(getItems().filter((it) => it.kind === "assistant")).toEqual([]);
    // The run ended without the review: the held draft was the answer, whole.
    act(() => {
      hook.result.current.handleEvent(ev("agent_done", {}));
      hook.result.current.endStreamingText();
    });
    expect(getItems().filter((it) => it.kind === "assistant")).toMatchObject([
      { text: "Draft answer" },
    ]);
  });

  it("shows a compaction already under way when the window joins, and closes it when it ends", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("ready", { running: true, compacting: true }));
    });
    expect(getItems()).toMatchObject([{ kind: "compaction", status: "running" }]);
    act(() => {
      hook.result.current.handleEvent(ev("compaction_end", { compacted: true, newCount: 3 }));
    });
    expect(getItems()).toMatchObject([{ kind: "compaction", status: "done", newCount: 3 }]);
  });

  it("closes a background compaction that ends after the next message started a run", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("compaction_start", { messageCount: 40 }));
      hook.result.current.handleEvent(ev("run_start", {}));
      hook.result.current.handleEvent(ev("compaction_end", { compacted: true, newCount: 3 }));
    });
    expect(getItems()).toMatchObject([{ kind: "compaction", status: "done", newCount: 3 }]);
  });

  it("ignores a state read that still says compacting after the stream said it ended", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("compaction_end", { compacted: true, newCount: 3 }));
      hook.result.current.handleEvent(
        ev("ready", { running: true, compacting: true, fromState: true }),
      );
    });
    expect(getItems()).toEqual([]);
  });

  it("shows the next session's compaction after leaving one mid-compaction", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("compaction_start", { messageCount: 40 }));
      hook.result.current.forgetSession();
      hook.result.current.handleEvent(ev("ready", { running: true, compacting: true }));
    });
    expect(getItems()).toHaveLength(2);
  });

  it("gives each model turn's text its own bubble, but keeps an auto-continued reply in one", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "those skills." }));
      hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 5 } }));
      // A mid-run message (e.g. a status update) starts another turn in the same run.
      hook.result.current.handleEvent(ev("text_delta", { text: "**Dev isn't stuck.**" }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toMatchObject([
      { kind: "assistant", text: "those skills." },
      { kind: "assistant", text: "**Dev isn't stuck.**" },
    ]);

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Cut off mid" }));
      hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 5 } }));
      hook.result.current.handleEvent(ev("truncated", { reason: "max_tokens", continued: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "-sentence." }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()[2]).toMatchObject({ kind: "assistant", text: "Cut off mid-sentence." });
    expect(getItems()).toHaveLength(3);
  });

  it("grows a streaming reply in the live-text store, not the transcript, until it ends", () => {
    vi.useFakeTimers();
    try {
      const { hook, deps, getItems } = setup();
      act(() => hook.result.current.handleEvent(ev("text_delta", { text: "Hello" })));
      const before = getItems();
      const id = before[0]?.id ?? -1;

      // Mid-stream flushes reach only the live-text store: the transcript
      // array (and so the whole App) is untouched while the reply grows.
      act(() => {
        hook.result.current.handleEvent(ev("text_delta", { text: " there" }));
        vi.advanceTimersByTime(100);
        hook.result.current.handleEvent(ev("text_delta", { text: " world" }));
        vi.advanceTimersByTime(100);
      });
      expect(getItems()).toBe(before);
      expect(deps.liveText.get(id)).toBe("Hello there world");

      // The end of the stream writes the final text into the transcript once
      // and releases the store entry.
      act(() => hook.result.current.endStreamingText());
      expect(getItems()[0]).toMatchObject({ kind: "assistant", text: "Hello there world" });
      expect(deps.liveText.get(id)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("releases a streaming reply's live text when the session resets", () => {
    const { hook, deps, getItems } = setup();
    act(() => hook.result.current.handleEvent(ev("text_delta", { text: "Hello" })));
    const id = getItems()[0]?.id ?? -1;
    act(() => hook.result.current.handleEvent(ev("session_reset")));
    expect(getItems()).toEqual([]);
    expect(deps.liveText.get(id)).toBeUndefined();
  });

  it("keeps raw diagnostics out of chat without interrupting plan progress", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "[DONE:2]" }));
      hook.result.current.handleEvent(
        ev("diagnostics", { text: "Diagnostics in a.ts: type mismatch" }),
      );
      hook.result.current.handleEvent(ev("text_delta", { text: "Continuing step 3." }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "assistant", text: "[DONE:2]Continuing step 3." }),
    ]);
  });

  it("does not add chat rows for repeated diagnostic or timeout notices", () => {
    const { hook, getItems } = setup();
    act(() => {
      for (const text of [
        "Post-edit diagnostics for the latest queued changes:\nL16:30 Expected 1 arguments, but got 4.",
        "a.ts: diagnostics timeout; not verified. Run the project checks.",
        "a.ts: diagnostics timeout; not verified. Run the project checks.",
      ]) {
        hook.result.current.handleEvent(ev("diagnostics", { text }));
      }
    });
    expect(getItems()).toEqual([]);
  });

  it("does not release an armed final draft when diagnostics arrive", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Unverified draft" }));
      hook.result.current.handleEvent(
        ev("diagnostics", { text: "Diagnostics in a.ts: type mismatch" }),
      );
    });
    expect(getItems()).toEqual([]);
    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: false }));
      hook.result.current.endStreamingText();
    });
    expect(getItems().some((item) => item.kind === "assistant")).toBe(false);
  });

  it("discards a draft the late-arming fallback could not hold back", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Unreviewed draft" }));
      hook.result.current.handleEvent(ev("text_delta", { text: " tail" }));
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "hook", hook: "ideal" })]);

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Reviewed final" }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "ideal" }),
      expect.objectContaining({ kind: "assistant", text: "Reviewed final" }),
    ]);
  });

  it("discards every repeated draft but shows the review notice once", () => {
    // One review injects up to four times (the read-coverage retries and their
    // escalation). Each injection must kill the draft it interrupts, but the
    // notice is the same sentence — stacking copies says nothing new.
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Draft two" }));
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Draft three" }));
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "hook", hook: "ideal" })]);

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Reviewed final" }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "ideal" }),
      expect.objectContaining({ kind: "assistant", text: "Reviewed final" }),
    ]);
  });

  it("distinguishes a post-edit recheck while deduplicating repeated recheck notices", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(
        ev("hook", { kind: "verification", verificationReason: "recheck" }),
      );
      hook.result.current.handleEvent(
        ev("hook", { kind: "verification", verificationReason: "recheck" }),
      );
    });
    expect(getItems()).toHaveLength(2);
    expect(getItems()[1]).toMatchObject({ hook: "verification", verificationReason: "recheck" });
  });

  it("keeps check-review notices distinct and shows the completed outcome after the hook", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Unreviewed draft" }));
      hook.result.current.handleEvent(
        ev("hook", { kind: "verification", verificationReason: "check_review" }),
      );
      hook.result.current.handleEvent(
        ev("hook", { kind: "verification", verificationReason: "check_review" }),
      );
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: false }));
      hook.result.current.handleEvent(
        ev("text_delta", {
          text: "Two fixes complete. Tests pass. Commit and push remain paused.",
        }),
      );
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "verification" }),
      expect.objectContaining({
        kind: "hook",
        hook: "verification",
        verificationReason: "check_review",
      }),
      expect.objectContaining({
        kind: "assistant",
        text: "Two fixes complete. Tests pass. Commit and push remain paused.",
      }),
    ]);
  });

  it("retains an evidence limitation on an approved plan marker", () => {
    const { hook, getItems } = setup();
    act(() =>
      hook.result.current.handleEvent(ev("autopilot_plan_accepted", { reason: "Limited review." })),
    );
    expect(getItems()).toContainEqual(
      expect.objectContaining({
        kind: "autopilot",
        phase: "plan_approved",
        reason: "Limited review.",
      }),
    );
  });

  it("still shows a second notice when a DIFFERENT hook follows", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "verification" }),
      expect.objectContaining({ kind: "hook", hook: "ideal" }),
    ]);
  });

  it("never paints the draft while the Ideal review is armed", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Unreviewed draft" }));
      hook.result.current.handleEvent(ev("text_delta", { text: " tail" }));
    });
    // Held, never rendered: the user cannot read text the review will replace.
    expect(getItems()).toEqual([]);

    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: false }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "hook", hook: "ideal" })]);

    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "Reviewed final" }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "ideal" }),
      expect.objectContaining({ kind: "assistant", text: "Reviewed final" }),
    ]);
  });

  it("keeps holding the draft when one of two armed hooks disarms", () => {
    const { hook, getItems } = setup();

    // Both pre-final hooks armed in the same run: verification is owed AND the
    // ideal review would fire. The sidecar arms each once, on its own edge.
    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: true }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Unverified draft" }));
    });
    expect(getItems()).toEqual([]);

    // Verification fires and disarms. Ideal is still armed and will NOT be
    // re-armed (edge-triggered), so releasing here would paint a draft the
    // review is about to delete.
    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: false }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Verified draft" }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "hook", hook: "verification" })]);

    // Only the last disarm releases.
    act(() => {
      hook.result.current.handleEvent(ev("hook", { kind: "ideal" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: false }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Reviewed final" }));
      hook.result.current.endStreamingText();
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "hook", hook: "verification" }),
      expect.objectContaining({ kind: "hook", hook: "ideal" }),
      expect.objectContaining({ kind: "assistant", text: "Reviewed final" }),
    ]);
  });

  it("never paints the draft while the verification gate is armed", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Unverified draft" }));
      hook.result.current.handleEvent(ev("hook", { kind: "verification" }));
      hook.result.current.handleEvent(ev("hook_armed", { kind: "verification", armed: false }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "hook", hook: "verification" })]);
  });

  it("releases text held under arming when the turn calls a tool instead of stopping", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Checking the file" }));
      hook.result.current.handleEvent(ev("tool_call_start", { toolCallId: "t1", name: "read" }));
    });
    expect(getItems()).toEqual([
      expect.objectContaining({ kind: "assistant", text: "Checking the file" }),
      expect.objectContaining({ kind: "tools" }),
    ]);
  });

  it("closes a resumed tool block allocated in the preview before ready", () => {
    const { hook, getItems } = setup();
    act(() => {
      const { handleEvent, pushItem } = hook.result.current;
      pushItem({
        kind: "tools",
        id: nextId(),
        tools: [{ toolCallId: "preview", name: "read", args: {}, status: "running" }],
      });
      handleEvent(ev("ready", { running: true }));
      handleEvent(ev("run_end"));
    });
    expect(getItems()[0]).toMatchObject({
      endedAt: expect.any(Number),
      tools: [{ status: "done" }],
    });
  });

  it("groups tool calls into one block per run of calls between text", () => {
    const { hook, getItems } = setup();
    const call = (id: string, name: string, args: Record<string, unknown> = {}) =>
      hook.result.current.handleEvent(ev("tool_call_start", { toolCallId: id, name, args }));
    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      call("a", "bash", { command: "pnpm test" });
      call("b", "read", { file_path: "src/a.ts" });
      hook.result.current.handleEvent(
        ev("tool_call_end", { toolCallId: "a", isError: true, result: "boom" }),
      );
      hook.result.current.handleEvent(ev("text_delta", { text: "Now the fix." }));
      call("c", "edit", { file_path: "src/a.ts" });
      // Sub-agents keep their own row; they never join a tool block.
      call("d", "subagent", { agent: "scout" });
    });
    const blocks = getItems().filter((it) => it.kind === "tools");
    expect(blocks).toHaveLength(2);
    const [first, second] = blocks;
    if (first.kind !== "tools" || second.kind !== "tools") throw new Error("not a block");
    expect(first.tools.map((t) => t.toolCallId)).toEqual(["a", "b"]);
    expect(first.tools[0]).toMatchObject({ status: "done", isError: true, result: "boom" });
    expect(first.tools[1].status).toBe("running");
    expect(second.tools.map((t) => t.name)).toEqual(["edit"]);

    act(() => {
      hook.result.current.handleEvent(ev("run_end", {}));
    });
    const closed = getItems().filter((it) => it.kind === "tools");
    // Every row is settled, and only the run's last block carries the turn's time.
    for (const block of closed) {
      if (block.kind !== "tools") continue;
      expect(block.endedAt).toBeTypeOf("number");
      expect(block.tools.every((t) => t.status === "done")).toBe(true);
    }
    expect(closed[0]).not.toHaveProperty("turnMs");
    expect(closed[1]).toHaveProperty("turnMs");
  });

  it("attaches the sidecar's measured question time to the final tool block", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("tool_call_start", { toolCallId: "a", name: "ls" }));
      hook.result.current.handleEvent(ev("run_end", { questionWaitMs: 12000 }));
    });
    expect(getItems().find((it) => it.kind === "tools")).toMatchObject({ questionWaitMs: 12000 });
  });

  it("starts a new block for a new run even when tools came last", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("tool_call_start", { toolCallId: "a", name: "ls" }));
      hook.result.current.handleEvent(ev("run_end", {}));
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("tool_call_start", { toolCallId: "b", name: "ls" }));
    });
    expect(getItems().filter((it) => it.kind === "tools")).toHaveLength(2);
  });

  it("releases held text when the run ends without the review firing", () => {
    const { hook, getItems } = setup();

    act(() => {
      hook.result.current.handleEvent(ev("hook_armed", { kind: "ideal", armed: true }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Done here" }));
      hook.result.current.handleEvent(ev("agent_done", { totalTurns: 3 }));
    });
    expect(getItems()).toEqual([expect.objectContaining({ kind: "assistant", text: "Done here" })]);
  });

  it("error with a structured payload (headline/message/guidance) pushes a structured error item", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("error", {
          headline: "Anthropic usage limit reached.",
          message: "Your Anthropic usage is finished. It resets at 12:50 PM.",
          guidance: "Try again once it's back. Your conversation is preserved.",
          reason: "usage_limit",
          resetsAt: 1_800_000_000,
          occurredAt: 1_799_000_000_000,
          provider: "anthropic",
        }),
      );
    });
    const items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "error",
      headline: "Anthropic usage limit reached.",
      message: "Your Anthropic usage is finished. It resets at 12:50 PM.",
      guidance: "Try again once it's back. Your conversation is preserved.",
      reason: "usage_limit",
      resetsAt: 1_800_000_000,
      occurredAt: 1_799_000_000_000,
      provider: "anthropic",
    });
  });

  it("error with only a message (legacy shape) falls back to a flat text item", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("error", { message: "boom" }));
    });
    const items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "error" });
    expect((items[0] as { text: string }).text).toContain("boom");
  });

  it("tool_call_start then tool_call_end drive the live tool feed", () => {
    const { hook, getLiveToolFeed } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("tool_call_start", { toolCallId: "t1", name: "read", args: { file_path: "a.ts" } }),
      );
    });
    let feed = getLiveToolFeed();
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ toolCallId: "t1", status: "running" });

    act(() => {
      hook.result.current.handleEvent(ev("tool_call_end", { toolCallId: "t1", isError: false }));
    });
    feed = getLiveToolFeed();
    expect(feed[0]).toMatchObject({ toolCallId: "t1", status: "done" });
  });

  it("keeps an image placeholder until its own generate_image call ends", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("tool_call_start", {
          toolCallId: "g1",
          name: "generate_image",
          args: { prompt: "a cat" },
        }),
      );
      hook.result.current.handleEvent(
        ev("tool_call_start", { toolCallId: "r1", name: "read", args: { file_path: "a.ts" } }),
      );
      hook.result.current.handleEvent(ev("tool_call_end", { toolCallId: "r1", isError: false }));
    });
    const placeholders = getItems().filter((it) => it.kind === "generating_image");
    expect(placeholders).toHaveLength(1);
    expect(placeholders[0]).toMatchObject({ prompt: "a cat", gif: false });

    act(() => {
      hook.result.current.handleEvent(ev("tool_call_end", { toolCallId: "g1", isError: false }));
    });
    expect(getItems().filter((it) => it.kind === "generating_image")).toHaveLength(0);
  });

  it("shows a generated GIF as an animated image in the transcript", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("tool_call_start", {
          toolCallId: "g1",
          name: "generate_image",
          args: { prompt: "x", gif: {} },
        }),
      );
    });
    expect(getItems().find((it) => it.kind === "generating_image")).toMatchObject({ gif: true });
    act(() => {
      hook.result.current.handleEvent(
        ev("tool_call_end", {
          toolCallId: "g1",
          isError: false,
          details: {
            imagePreviews: [
              { base64: "R0lGODlhAQ", mediaType: "image/gif", path: "/p/.gg/generated/a.gif" },
            ],
          },
        }),
      );
    });
    const images = getItems().find((it) => it.kind === "images");
    expect(images).toMatchObject({
      images: [{ src: "data:image/gif;base64,R0lGODlhAQ", path: "/p/.gg/generated/a.gif" }],
    });
  });

  it("plays recordings inline and keeps one Proof card that moves to its verdict", () => {
    const { hook, getItems } = setup();
    const proof = (stage: string) => ({
      id: "p1",
      title: "Login",
      stage,
      target: "web",
      steps: [{ title: "Sign in", status: stage === "pass" ? "pass" : "pending" }],
      evidence: [],
      plan: ["Sign in"],
    });
    act(() => {
      hook.result.current.handleEvent(
        ev("tool_call_end", { toolCallId: "p", isError: false, details: { proof: proof("plan") } }),
      );
      hook.result.current.handleEvent(
        ev("tool_call_end", {
          toolCallId: "b",
          isError: false,
          details: {
            videos: [
              {
                path: "/p/.gg/browser/video-1.mp4",
                poster: "/p/.gg/browser/video-1.jpg",
                mediaType: "video/mp4",
                durationMs: 9000,
              },
            ],
          },
        }),
      );
      hook.result.current.handleEvent(
        ev("tool_call_end", { toolCallId: "q", isError: false, details: { proof: proof("pass") } }),
      );
    });
    expect(getItems().find((it) => it.kind === "videos")).toMatchObject({
      videos: [{ kind: "video", path: "/p/.gg/browser/video-1.mp4", durationMs: 9000 }],
    });
    const cards = getItems().filter((it) => it.kind === "proof");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ proof: { id: "p1", stage: "pass" } });
  });

  it("turn_end accumulates output tokens across turns", () => {
    const { hook, setTokens } = setup();
    act(() => {
      hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 10 } }));
    });
    expect(setTokens).toHaveBeenLastCalledWith(10);
    act(() => {
      hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 5 } }));
    });
    // Accumulates (tokensRef is internal): 10 + 5 = 15.
    expect(setTokens).toHaveBeenLastCalledWith(15);
  });

  it("updates the active chat agent after a handoff", () => {
    const { hook, getState } = setup(() => false, { chatAgent: "general" });
    act(() => {
      hook.result.current.handleEvent(ev("chat_agent_change", { chatAgent: "therapist" }));
    });
    expect(getState()).toMatchObject({ chatAgent: "therapist" });
  });
  it("delegates ken_ events to handleKenEvent and does not handle them locally", () => {
    const handleKenEvent = vi.fn(() => true);
    const { hook, getItems, setRunning } = setup(handleKenEvent);
    act(() => {
      hook.result.current.handleEvent(ev("ken_text_delta", { text: "from ken" }));
      hook.result.current.handleEvent(ev("ken_run_start"));
    });
    expect(handleKenEvent).toHaveBeenCalledTimes(2);
    // Nothing handled locally: no assistant item, run state untouched.
    expect(getItems()).toHaveLength(0);
    expect(setRunning).not.toHaveBeenCalled();
  });

  it("ken_model_change updates Ken's footer model state (falls through ken_ delegation)", () => {
    // useKenMentor's handleKenEvent returns false for ken_model_change (it only
    // owns the chat-bubble events), so the event must reach the main switch —
    // the default setup handleKenEvent mirrors that by returning false.
    const { hook, getState } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("ken_model_change", {
          kenProvider: "openai",
          kenModel: "gpt-5.5",
          kenModelOverride: true,
        }),
      );
    });
    expect(getState()).toMatchObject({
      kenProvider: "openai",
      kenModel: "gpt-5.5",
      kenModelOverride: true,
      // GG Coder's own model is untouched by a Ken pin.
      model: "claude-opus-5-5",
      provider: "anthropic",
    });

    // Clearing the pin: sidecar broadcasts Ken back on GG Coder's model.
    act(() => {
      hook.result.current.handleEvent(
        ev("ken_model_change", {
          kenProvider: "anthropic",
          kenModel: "claude-opus-5-5",
          kenModelOverride: false,
        }),
      );
    });
    expect(getState()).toMatchObject({ kenModel: "claude-opus-5-5", kenModelOverride: false });
  });

  it("tldr updates the switch when another window turns TLDR mode on or off", () => {
    const { hook, getState } = setup();
    act(() => hook.result.current.handleEvent(ev("tldr", { tldr: true })));
    expect(getState()).toMatchObject({ tldr: true });
    act(() => hook.result.current.handleEvent(ev("tldr", { tldr: false })));
    expect(getState()).toMatchObject({ tldr: false });
  });

  it.each([false, true])(
    "plan_exit stashes the plan but waits for the sidecar to open the box (autopilot %s)",
    (autopilot) => {
      const { hook, getPlanReview, deps } = setup(() => false, { autopilot });
      act(() => {
        hook.result.current.handleEvent(
          ev("plan_exit", { planPath: "/tmp/p.md", content: "# Plan" }),
        );
      });
      // Opening here let Accept land while the submitting run was still
      // finishing — the sidecar refused it and the plan sat in limbo.
      expect(getPlanReview()).toBeNull();
      expect(deps.planReviewPathRef.current).toBe("/tmp/p.md");
    },
  );

  it("plan_review opens the human review box, even with autopilot on", () => {
    const { hook, getPlanReview, deps } = setup(() => false, { autopilot: true });
    act(() => {
      hook.result.current.handleEvent(
        ev("plan_review", { planPath: "/tmp/q.md", content: "# Plan Q" }),
      );
    });
    expect(getPlanReview()).toBe("# Plan Q");
    expect(deps.planReviewPathRef.current).toBe("/tmp/q.md");
  });

  it("ready re-opens the review box for a plan still waiting after a reconnect", () => {
    const { hook, getPlanReview, deps } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("ready", {
          running: false,
          pendingPlan: { planPath: "/tmp/r.md", content: "# Plan R" },
        }),
      );
    });
    expect(getPlanReview()).toBe("# Plan R");
    expect(deps.planReviewPathRef.current).toBe("/tmp/r.md");
  });

  it("autopilot_plan_accepted seeds the plan step count and pushes the marker", () => {
    const { hook, deps, getItems } = setup();
    const plan =
      "# Plan\n\n## Steps\n\n1. Add the provider config module\n2. Wire the callback route";
    act(() => {
      // plan_exit stashes the plan content the accepted-frame reads.
      hook.result.current.handleEvent(ev("plan_exit", { planPath: "/tmp/p.md", content: plan }));
      hook.result.current.handleEvent(ev("autopilot_plan_accepted", {}));
    });
    // Step count seeded for the accept-driven session_reset to carry over.
    expect(deps.pendingPlanTotalRef.current).toBe(2);
    // The approved marker lands in the transcript (rendered as a Ken bubble).
    const marker = getItems().find((i) => i.kind === "autopilot");
    expect(marker).toMatchObject({ kind: "autopilot", phase: "plan_approved" });
  });

  it("counts steps the model skipped marking before a later [DONE:n]", () => {
    const { hook, deps } = setup();
    deps.planTotalRef.current = 15;
    act(() => {
      hook.result.current.handleEvent(ev("text_delta", { text: "[DONE:2] Step 3 now. " }));
      hook.result.current.handleEvent(ev("text_delta", { text: "Step 7 done. [DONE:7]" }));
    });
    expect([...deps.planDoneRef.current].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("skips the plan-marker scan while no plan is being tracked", () => {
    const scan = vi.spyOn(planSteps, "findCompletedSteps");
    const { hook, deps } = setup();
    try {
      act(() => {
        hook.result.current.handleEvent(ev("text_delta", { text: "Step 1 done. [DONE:1]" }));
      });
      // The scan reads everything the run has written so far; with no plan
      // total there is no step to mark, so it must not run at all.
      expect(scan).not.toHaveBeenCalled();
      expect(deps.planDoneRef.current.size).toBe(0);

      // A plan can be accepted mid-run: from then on the scan resumes over the
      // whole run text, markers from before it included.
      deps.planTotalRef.current = 3;
      act(() => {
        hook.result.current.handleEvent(ev("text_delta", { text: " On to step 2." }));
      });
      expect(scan).toHaveBeenCalledOnce();
      expect(scan).toHaveBeenCalledWith("Step 1 done. [DONE:1] On to step 2.");
      expect([...deps.planDoneRef.current]).toEqual([1]);
    } finally {
      scan.mockRestore();
    }
  });

  it("uses sidecar plan progress as the authoritative live-file snapshot", () => {
    const { hook, deps } = setup();
    deps.planTotalRef.current = 2;
    deps.planDoneRef.current = new Set([1]);

    act(() => {
      hook.result.current.handleEvent(
        ev("plan_progress", { total: 4, completed: [1, 2, 4, 99, "3"] }),
      );
    });

    expect(deps.planTotalRef.current).toBe(4);
    expect([...deps.planDoneRef.current]).toEqual([1, 2, 4]);
  });

  it("seeds an accepted plan from the canonical total on session reset", () => {
    const { hook, deps } = setup();
    deps.pendingPlanTotalRef.current = 2;

    act(() => {
      hook.result.current.handleEvent(ev("session_reset", { planTotal: 5 }));
    });

    expect(deps.pendingPlanTotalRef.current).toBeNull();
    expect(deps.planTotalRef.current).toBe(5);
    expect(deps.planDoneRef.current.size).toBe(0);
  });

  it("autopilot_prompted closes the stale plan modal after Ken asks for revision", () => {
    const { hook, getPlanReview } = setup();
    act(() => {
      hook.result.current.handleEvent(
        ev("plan_review", { planPath: "/tmp/p.md", content: "# Plan" }),
      );
    });
    expect(getPlanReview()).toBe("# Plan");
    act(() => {
      hook.result.current.handleEvent(ev("autopilot_prompted", { round: 1, body: "revise it" }));
    });
    // Autopilot-only: a revision prompt means Ken took over the plan review;
    // the human modal should disappear. Non-autopilot never emits this frame.
    expect(getPlanReview()).toBeNull();
  });

  it("run_end clears completed plan progress and running state", () => {
    const { hook, deps, setRunning } = setup();
    deps.planTotalRef.current = 3;
    deps.planDoneRef.current = new Set([1, 2, 3]);

    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("run_end", { cancelled: false }));
    });

    expect(setRunning).toHaveBeenLastCalledWith(false);
    expect(deps.planTotalRef.current).toBe(0);
    expect(deps.planDoneRef.current.size).toBe(0);
  });

  it("upserts persistent async agents by agent_id through idle and interrupted states", async () => {
    const { hook, getItems } = setup();
    const base = {
      agent_id: "abcd1234",
      task_name: "scan auth",
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 10,
      turn_count: 0,
      tool_use_count: 0,
      token_usage: { input: 0, output: 0 },
    };
    act(() =>
      hook.result.current.handleEvent(ev("subagent_state", { ...base, state: "starting" })),
    );
    act(() =>
      hook.result.current.handleEvent(
        ev("subagent_state", {
          ...base,
          state: "completed",
          elapsed_ms: 30,
          tool_use_count: 2,
          token_usage: { input: 10, output: 3, cacheRead: 20, cacheWrite: 5 },
        }),
      ),
    );
    await flushSubagents();
    const groups = getItems().filter((item) => item.kind === "subagent_group");
    expect(groups).toHaveLength(1);
    const group = groups[0];
    expect(group?.kind === "subagent_group" ? group.agents : []).toMatchObject([
      {
        toolCallId: "abcd1234",
        status: "idle",
        async: true,
        toolUseCount: 2,
        tokenUsage: { input: 10, output: 3, cacheRead: 20, cacheWrite: 5 },
      },
    ]);
  });

  it("preserves distinct subagent activities coalesced within one flush", async () => {
    const { hook, getItems } = setup();
    const base = {
      agent_id: "abcd1234",
      task_name: "scan auth",
      state: "running",
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 10,
      turn_count: 0,
      tool_use_count: 1,
      token_usage: { input: 0, output: 0 },
    };

    act(() => {
      hook.result.current.handleEvent(
        ev("subagent_state", { ...base, current_activity: "Reading auth.ts" }),
      );
      hook.result.current.handleEvent(
        ev("subagent_state", {
          ...base,
          tool_use_count: 2,
          current_activity: "Searching token refresh",
        }),
      );
    });
    await flushSubagents();

    const group = getItems().find((item) => item.kind === "subagent_group");
    expect(group?.kind === "subagent_group" ? group.agents[0]?.activities : []).toEqual([
      "Reading auth.ts",
      "Searching token refresh",
    ]);
  });

  it("settles only the loaded rows whose call ended", () => {
    const tool = (toolCallId: string, status: "running" | "done", result?: string) => ({
      toolCallId,
      name: "bash",
      args: {},
      status,
      ...(result ? { result } : {}),
    });
    const items: Item[] = [
      { kind: "tools", id: 1, tools: [tool("a", "running"), tool("b", "done", "saved")] },
      { kind: "tools", id: 2, tools: [tool("c", "running")] },
    ];
    const ended = new Map([
      ["a", { isError: true, result: "boom" }],
      ["b", { isError: false, result: "live" }],
    ]);
    expect(withCallsEnded(items, ended)).toMatchObject([
      {
        tools: [
          { status: "done", isError: true, result: "boom" },
          { status: "done", result: "saved" },
        ],
      },
      { tools: [{ status: "running" }] },
    ]);
    expect(withCallsEnded(items, new Map())).toBe(items);
  });

  describe("sub-agents restored from history", () => {
    const state = (agentId: string, now: string) => ({
      agent_id: agentId,
      task_name: agentId,
      state: now,
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 10,
      turn_count: 0,
      tool_use_count: 0,
      token_usage: { input: 0, output: 0 },
    });
    const restore = (deps: AgentEventsDeps, ...agents: SubAgentLine[]): void =>
      deps.setItems([{ kind: "subagent_group", id: deps.nextId(), agents }]);
    const line = (toolCallId: string, async?: boolean): SubAgentLine => ({
      toolCallId,
      status: "running",
      activities: [],
      toolUseCount: 0,
      ...(async ? { async } : {}),
    });

    it("updates the restored row instead of adding a second one", async () => {
      const { hook, deps, getItems } = setup();
      restore(deps, line("old-agent", true));
      act(() =>
        hook.result.current.handleEvent(ev("subagent_state", state("old-agent", "completed"))),
      );
      await flushSubagents();
      expect(getItems()).toMatchObject([
        { kind: "subagent_group", agents: [{ toolCallId: "old-agent", status: "idle" }] },
      ]);

      // A new agent still gets its row after that.
      act(() =>
        hook.result.current.handleEvent(
          ev("tool_call_start", { toolCallId: "t9", name: "subagent" }),
        ),
      );
      expect(getItems()).toMatchObject([
        { agents: [{ toolCallId: "old-agent" }] },
        { agents: [{ toolCallId: "t9", status: "running" }] },
      ]);
    });

    it("finishes a blocking one from its call, and calls workers back when stopped", () => {
      const { hook, deps, getItems } = setup();
      restore(deps, line("t1"), line("worker", true));
      act(() => hook.result.current.handleEvent(ev("tool_call_end", { toolCallId: "t1" })));
      expect(getItems()).toMatchObject([{ agents: [{ status: "done" }, { status: "running" }] }]);
      act(() => hook.result.current.handleEvent(ev("run_end", {})));
      expect(getItems()).toMatchObject([{ agents: [{ status: "done" }, { status: "running" }] }]);
      act(() => hook.result.current.handleEvent(ev("run_end", { cancelled: true })));
      expect(getItems()).toMatchObject([{ aborted: true }]);
    });

    it("keeps how an agent ended when its idle process closes later", async () => {
      const { hook, deps, getItems } = setup();
      restore(deps, { ...line("worker", true), status: "interrupted" });
      act(() => hook.result.current.handleEvent(ev("subagent_state", state("worker", "closed"))));
      await flushSubagents();
      expect(getItems()).toMatchObject([{ agents: [{ status: "interrupted" }] }]);
    });

    it("never carries one session's late update into the next", async () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("subagent_state", state("old-agent", "running")));
        hook.result.current.forgetSession();
      });
      await flushSubagents();
      expect(getItems()).toEqual([]);
    });
  });

  it("keeps late async snapshots attached to their original run group", async () => {
    const { hook, getItems } = setup();
    const snapshot = (agentId: string, state: "starting" | "completed") => ({
      agent_id: agentId,
      task_name: agentId,
      state,
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 10,
      turn_count: 0,
      tool_use_count: 0,
      token_usage: { input: 0, output: 0 },
    });

    act(() => {
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("subagent_state", snapshot("old-agent", "starting")));
      hook.result.current.handleEvent(ev("run_end", { cancelled: false }));
      hook.result.current.handleEvent(ev("run_start"));
      hook.result.current.handleEvent(ev("subagent_state", snapshot("new-agent", "starting")));
      hook.result.current.handleEvent(ev("subagent_state", snapshot("old-agent", "completed")));
    });
    await flushSubagents();

    const groups = getItems().filter((item) => item.kind === "subagent_group");
    expect(groups).toHaveLength(2);
    expect(groups[0]?.kind === "subagent_group" ? groups[0].agents : []).toMatchObject([
      { toolCallId: "old-agent", status: "idle" },
    ]);
    expect(groups[1]?.kind === "subagent_group" ? groups[1].agents : []).toMatchObject([
      { toolCallId: "new-agent", status: "starting" },
    ]);
  });

  describe("tool_call_update", () => {
    function openSubagentGroup() {
      const opened = setup();
      act(() =>
        opened.hook.result.current.handleEvent(
          ev("tool_call_start", {
            toolCallId: "agent-1",
            name: "subagent",
            args: { agent: "owl" },
          }),
        ),
      );
      return opened;
    }

    const update = (hook: ReturnType<typeof setup>["hook"], payload: unknown): void => {
      act(() =>
        hook.result.current.handleEvent(
          ev("tool_call_update", { toolCallId: "agent-1", update: payload }),
        ),
      );
    };

    const owl = (items: Item[]) => {
      const group = items.find((item) => item.kind === "subagent_group");
      return group?.kind === "subagent_group" ? group.agents[0] : undefined;
    };

    it("leaves the transcript as it is for progress from a tool outside the group", () => {
      const { hook, getItems } = openSubagentGroup();
      const before = getItems();
      // A shell command reports every stdout chunk this way, and the last
      // sub-agent group stays the active one for the rest of the run.
      act(() =>
        hook.result.current.handleEvent(
          ev("tool_call_update", {
            toolCallId: "bash-7",
            update: { type: "bash_progress", output: "built in 3s\n", totalBytes: 14 },
          }),
        ),
      );
      expect(getItems()).toBe(before);
    });

    it("ignores a repeated update that changes nothing", () => {
      const { hook, getItems } = openSubagentGroup();
      const progress = {
        toolUseCount: 2,
        currentActivity: "reading auth.ts",
        tokenUsage: { input: 10, output: 3 },
      };
      update(hook, progress);
      expect(owl(getItems())).toMatchObject({
        toolUseCount: 2,
        activities: ["reading auth.ts"],
        tokenUsage: { input: 10, output: 3 },
      });
      const applied = getItems();
      update(hook, progress);
      expect(getItems()).toBe(applied);
    });

    it("applies what is new in an update and keeps the rest of the row", () => {
      const { hook, getItems } = openSubagentGroup();
      update(hook, { toolUseCount: 1, currentActivity: "listing files" });
      update(hook, { toolUseCount: 2, currentActivity: "listing files" });
      update(hook, { toolUseCount: 3, currentActivity: "reading auth.ts" });
      // No activity in this one: the feed stays as it was.
      update(hook, { toolUseCount: 4 });
      expect(owl(getItems())).toMatchObject({
        toolUseCount: 4,
        activities: ["listing files", "reading auth.ts"],
      });
    });
  });
});

describe("goal start to the header's counts", () => {
  it("starts the goal, and counts each spawned worker's work", async () => {
    // The whole chain after "Start the goal now", from the sidecar's events:
    // goal_state starts the goal, and every worker GG Goals spawns is counted
    // in the header while it works and once it's done.
    const goal = { id: "g-1", name: "Ship it", needsKickoff: false, phase: "briefing" as const };
    const { hook, getItems, getState } = setup(() => false, { goal });

    act(() => hook.result.current.handleEvent(ev("goal_state", { id: "g-1", phase: "active" })));
    expect(getState()?.goal?.phase).toBe("active");
    // Another goal's event changes nothing.
    act(() =>
      hook.result.current.handleEvent(ev("goal_state", { id: "other", phase: "briefing" })),
    );
    expect(getState()?.goal?.phase).toBe("active");
    // Pausing and resuming show on the goal.
    act(() =>
      hook.result.current.handleEvent(
        ev("goal_state", { id: "g-1", phase: "active", paused: true }),
      ),
    );
    expect(getState()?.goal?.paused).toBe(true);
    act(() =>
      hook.result.current.handleEvent(
        ev("goal_state", { id: "g-1", phase: "active", paused: false }),
      ),
    );
    expect(getState()?.goal?.paused).toBe(false);

    const worker = (id: string, name: string, activity: string) => ({
      agent_id: id,
      task_name: name,
      state: "running",
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 10,
      turn_count: 1,
      tool_use_count: 1,
      token_usage: { input: 0, output: 0 },
      // The worker's current tool, as SubAgentManager reports it.
      current_activity: activity,
    });
    act(() => {
      hook.result.current.handleEvent(
        ev("subagent_state", worker("w-read", "Map the code", "read: src/auth.ts")),
      );
      hook.result.current.handleEvent(
        ev("subagent_state", worker("w-edit", "Fix login", "edit: src/login.ts")),
      );
      hook.result.current.handleEvent(
        ev("subagent_state", worker("w-run", "Run tests", "bash: pnpm test")),
      );
    });
    await flushSubagents();

    const groups = getItems().filter(
      (item): item is Extract<Item, { kind: "subagent_group" }> & CritterGroup =>
        item.kind === "subagent_group",
    );
    const workers = collectFloorAgents(groups);
    expect(workers.map((w) => w.activity)).toEqual([
      "read: src/auth.ts",
      "edit: src/login.ts",
      "bash: pnpm test",
    ]);

    expect(workers.map((w) => floorPhase(w.status))).toEqual(["working", "working", "working"]);

    // One finishes ("completed": its task is done, kept for a follow-up): the
    // header counts one fewer working, one done.
    act(() => {
      hook.result.current.handleEvent(
        ev("subagent_state", {
          ...worker("w-read", "Map the code", "read: src/auth.ts"),
          state: "completed",
        }),
      );
    });
    await flushSubagents();
    const after = collectFloorAgents(
      getItems().filter(
        (item): item is Extract<Item, { kind: "subagent_group" }> & CritterGroup =>
          item.kind === "subagent_group",
      ),
    );
    const tally = tallyGoal(
      tallyGoal(
        EMPTY_TALLY,
        workers.map((w) => ({ key: w.key, phase: floorPhase(w.status) })),
      ),
      after.map((w) => ({ key: w.key, phase: floorPhase(w.status) })),
    );
    expect([tally.working, tally.done]).toEqual([2, 1]);
    // The finished worker waits for a follow-up (counted done); the others work on.
    expect(after.map((w) => floorPhase(w.status))).toEqual(["done", "working", "working"]);
  });
});

describe("models_change", () => {
  it("refreshes the picker when local-model discovery lands", async () => {
    const discovered = [
      { id: "local/ollama/gemma4:e2b", name: "gemma4:e2b (Ollama)", provider: "local" },
    ];
    vi.mocked(listModels).mockResolvedValue(discovered as never);
    const { hook, getModels } = setup();

    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });

    // Without this the boot scan finds the user's models and nothing ever
    // shows them until the app restarts.
    expect(listModels).toHaveBeenCalled();
    expect(getModels()).toEqual(discovered);
  });

  it("refreshes the picker when a provider is connected", async () => {
    // Connecting a provider unlocks its models; the sidecar fans models_change
    // out to every window because ~/.gg/auth.json is shared, not per-session.
    const unlocked = [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic" },
      { id: "gpt-6", name: "GPT-6", provider: "openai" },
    ];
    vi.mocked(listModels).mockResolvedValue(unlocked as never);
    const { hook, getModels } = setup();

    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });

    expect(getModels()).toEqual(unlocked);
  });

  it("keeps the existing list when the refresh itself fails", async () => {
    const seeded = [{ id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic" }];
    vi.mocked(listModels).mockResolvedValue(seeded as never);
    const { hook, getModels } = setup();
    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });
    expect(getModels()).toEqual(seeded);

    // null = the IPC call failed. Wiping the picker on a transient failure
    // would strand the user with no way to switch models.
    vi.mocked(listModels).mockResolvedValue(null as never);
    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });

    expect(getModels()).toEqual(seeded);
  });

  it("clears the picker when the last provider is disconnected", async () => {
    const seeded = [{ id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic" }];
    vi.mocked(listModels).mockResolvedValue(seeded as never);
    const { hook, getModels } = setup();
    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });
    expect(getModels()).toEqual(seeded);

    // [] is a real answer, not a failure: every provider is now disconnected.
    // Leaving the old list up would offer models that can no longer authenticate.
    vi.mocked(listModels).mockResolvedValue([] as never);
    await act(async () => {
      hook.result.current.handleEvent(ev("models_change"));
      await Promise.resolve();
    });

    expect(getModels()).toEqual([]);
  });

  describe("ask_user band", () => {
    const question = {
      id: "flag",
      question: "Flip the flag for everyone now?",
      kind: "confirm",
      options: [{ label: "Yes" }, { label: "No" }],
    };

    it("renders a question the agent is parked on", () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-1", questions: [question] }));
      });
      expect(getItems()).toEqual([
        expect.objectContaining({ kind: "ask", prompt: { id: "ask-1", questions: [question] } }),
      ]);
    });

    it("drops a malformed frame instead of rendering an unanswerable band", () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-1", questions: [] }));
        hook.result.current.handleEvent(ev("ask_user", { questions: [question] }));
      });
      expect(getItems()).toEqual([]);
    });

    // The sidecar releases parked questions only on a real abort, so only a
    // cancelled run may close a band.
    it("closes an unanswered band when the run is cancelled", () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-1", questions: [question] }));
        hook.result.current.handleEvent(ev("run_end", { cancelled: true }));
      });
      expect(getItems()).toEqual([expect.objectContaining({ kind: "ask", cancelled: true })]);
    });

    // Autopilot emits a run_end per injected round while the tool call is still
    // parked; closing there would kill a question the user can still answer and
    // strand the agent until its ten-minute timeout.
    it("leaves the band live across a normal run_end", () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-1", questions: [question] }));
        hook.result.current.handleEvent(ev("run_end", {}));
        hook.result.current.handleEvent(ev("run_end", {}));
      });
      expect(getItems()).toEqual([expect.not.objectContaining({ cancelled: true })]);
    });

    it("shows Ken's answer and Ken leaving a card to the user", () => {
      const { hook, getItems } = setup();
      act(() => {
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-1", questions: [question] }));
        hook.result.current.handleEvent(ev("ask_user", { id: "ask-2", questions: [question] }));
        hook.result.current.handleEvent(
          ev("ask_user_answered", { id: "ask-1", answers: { flag: "Yes" }, by: "ken" }),
        );
        hook.result.current.handleEvent(ev("ask_user_left", { id: "ask-2", reason: "Your call." }));
      });
      expect(getItems()).toEqual([
        expect.objectContaining({
          prompt: expect.objectContaining({ id: "ask-2" }),
          kenLeft: "Your call.",
        }),
        expect.objectContaining({
          prompt: expect.objectContaining({ id: "ask-1" }),
          answers: { flag: "Yes" },
          sent: true,
          answeredBy: "ken",
        }),
      ]);
    });
  });
});

describe("ready frame after switching back to a session", () => {
  it("restores the context meter, plan steps and queued messages", () => {
    const { hook, deps } = setup();
    const setContextTokens = vi.fn();
    const setPlanTotal = vi.fn();
    deps.setContextTokens = setContextTokens as unknown as AgentEventsDeps["setContextTokens"];
    deps.setPlanTotal = setPlanTotal as unknown as AgentEventsDeps["setPlanTotal"];
    hook.rerender();
    const queued = [{ id: "q1", text: "and the tests" }];
    act(() =>
      hook.result.current.handleEvent(
        ev("ready", {
          provider: "anthropic",
          model: "claude-opus-5-5",
          cwd: "/tmp/proj",
          running: true,
          contextTokens: 42_000,
          planProgress: { total: 3, completed: [1, 9] },
          queued: { count: 1, messages: queued },
        }),
      ),
    );
    expect(setContextTokens).toHaveBeenCalledWith(42_000);
    expect(setPlanTotal).toHaveBeenCalledWith(3);
    expect(deps.planDoneRef.current).toEqual(new Set([1]));
    expect(deps.setQueuedCount).toHaveBeenCalledWith(1);
    expect(deps.setQueuedMessages).toHaveBeenCalledWith(queued);
  });

  it("keeps counting a live run's tokens from its real total, then adds each turn", () => {
    const { hook, deps } = setup();
    const ready = (running: boolean) =>
      ev("ready", {
        provider: "anthropic",
        model: "claude-opus-5-5",
        cwd: "/tmp/proj",
        running,
        runProgress: { startedAt: 1_000, outputTokens: 2_300, step: null },
      });
    act(() => hook.result.current.handleEvent(ready(true)));
    expect(deps.setTokens).toHaveBeenLastCalledWith(2_300);
    act(() => hook.result.current.handleEvent(ev("turn_end", { usage: { outputTokens: 100 } })));
    expect(deps.setTokens).toHaveBeenLastCalledWith(2_400);

    // Not running: nothing to pick up.
    const idle = setup();
    act(() => idle.hook.result.current.handleEvent(ready(false)));
    expect(idle.deps.setTokens).not.toHaveBeenCalled();
  });
});

describe("PR cards", () => {
  const card = (n: number, after?: "ship") => ({
    owner: "acme",
    repo: "app",
    number: n,
    url: `https://github.com/acme/app/pull/${n}`,
    ...(after ? { after } : {}),
  });

  it("adds the sidecar's card after the reply, replacing an older card for the PR", () => {
    const { hook, getItems } = setup();
    const send = (type: string, data: Record<string, unknown>) =>
      act(() => hook.result.current.handleEvent(ev(type, data)));
    send("run_start", {});
    send("tool_call_start", {
      toolCallId: "t1",
      name: "bash",
      args: { command: "gh pr create --fill" },
    });
    send("tool_call_end", {
      toolCallId: "t1",
      isError: false,
      result: "https://github.com/acme/app/pull/9\n",
    });
    // Detection is the sidecar's: a tool result alone adds no card.
    send("run_end", {});
    expect(getItems().some((it) => it.kind === "pr_card")).toBe(false);

    send("pr_card", card(9));
    const cards = getItems().filter((it) => it.kind === "pr_card");
    expect(cards).toEqual([
      expect.objectContaining({
        pr: { owner: "acme", repo: "app", number: 9, url: "https://github.com/acme/app/pull/9" },
      }),
    ]);

    send("pr_card", card(9, "ship"));
    send("pr_card", { url: 3 });
    const after = getItems().filter((it) => it.kind === "pr_card");
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ after: "ship" });
    expect(after[0]?.id).not.toBe(cards[0]?.id);
  });
});

describe("playBubbleOf", () => {
  it("reads who sent a delivered Play message or reply", () => {
    expect(playBubbleOf({ playMessage: { from: "Kapitan", messageId: "m1" } })).toEqual({
      kind: "message",
      from: "Kapitan",
    });
    expect(playBubbleOf({ playReply: { from: "site", messageId: "m1" } })).toEqual({
      kind: "reply",
      from: "site",
    });
    expect(
      playBubbleOf({
        playReply: { from: "site", messageId: "m2", project: "/w/site", sessionPath: "/s/1.jsonl" },
      }),
    ).toEqual({ kind: "reply", from: "site", project: "/w/site", sessionPath: "/s/1.jsonl" });
    expect(
      playBubbleOf({ playMessage: { from: "Kapitan", messageId: "m3", title: "Fix login" } }),
    ).toEqual({ kind: "message", from: "Kapitan", title: "Fix login" });
    // Channel posts are gone: a frame carrying one is no Play bubble.
    expect(playBubbleOf({ playPost: { from: "Fern" } })).toBeNull();
    expect(playBubbleOf({ playMessage: { from: "" } })).toBeNull();
    expect(playBubbleOf({})).toBeNull();
  });
});

describe("parsePlanProgress step titles", () => {
  it("keeps the plan's step titles, one per step", () => {
    const p = parsePlanProgress({ total: 2, completed: [1], steps: ["Engine", "App", "Extra"] });
    expect(p.steps).toEqual(["Engine", "App"]);
    expect([...p.completed]).toEqual([1]);
  });

  it("has no titles from an older sidecar", () => {
    expect(parsePlanProgress({ total: 3, completed: [] }).steps).toEqual([]);
  });
});

describe("model switch line", () => {
  it("adds a line when the model changes mid-chat, and merges back-to-back switches", () => {
    const { hook, deps, getItems, getState, pushUserItem } = setup();
    deps.stateRef.current = getState();
    pushUserItem("hi", false);
    act(() => {
      hook.result.current.handleEvent(ev("model_change", { provider: "openai", model: "gpt-5" }));
    });
    act(() => {
      hook.result.current.handleEvent(ev("model_change", { provider: "openai", model: "gpt-5.5" }));
    });
    expect(getItems().slice(1)).toEqual([
      { kind: "model_switch", id: expect.any(Number), from: "claude-opus-5-5", to: "gpt-5.5" },
    ]);
    expect(getState()?.model).toBe("gpt-5.5");
  });
});
