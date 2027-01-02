// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

// ./agent reaches for Tauri at module scope; the hook only calls getState (to fill a missed reply start).
vi.mock("./agent", () => ({ getState: vi.fn().mockResolvedValue({}) }));

import { getState } from "./agent";
import { useKenMentor } from "./useKenMentor";
import { createLiveTextStore } from "./live-text";
import type { Item } from "./App";
import type { SidecarEvent } from "./agent";

/**
 * Drive the hook with a real (mutable) items array + monotonic id minter, mirroring
 * how App wires it. setItems runs synchronously here, so transcript appends are
 * observable immediately; the hook's own React state (kenRunning, kenTokens, …) is
 * read off result.current after an act() flush.
 */
function setup() {
  let items: Item[] = [];
  let id = 0;
  const setItems = (u: Item[] | ((prev: Item[]) => Item[])): void => {
    items = typeof u === "function" ? u(items) : u;
  };
  const nextId = (): number => ++id;
  const liveText = createLiveTextStore();
  const hook = renderHook(() => useKenMentor({ setItems, nextId, liveText }));
  return { hook, getItems: () => items, liveText };
}

const ev = (type: string, data: Record<string, unknown> = {}): SidecarEvent =>
  ({ type, data }) as SidecarEvent;

describe("useKenMentor", () => {
  it("puts back the start of Ken's reply when the window joined it midway", async () => {
    vi.mocked(getState).mockResolvedValueOnce({ kenStreamingReply: "Short answer: yes." } as never);
    const { hook, getItems } = setup();
    await act(async () => {
      hook.result.current.handleKenEvent(ev("ken_text_delta", { text: "yes", offset: 14 }));
      await Promise.resolve();
    });
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_text_delta", { text: ".", offset: 17 }));
      hook.result.current.handleKenEvent(ev("ken_run_end"));
    });
    expect(getItems()).toMatchObject([{ kind: "ken", text: "Short answer: yes." }]);
  });

  it("ken_text_delta streams into a single kind:'ken' item", () => {
    const { hook, getItems, liveText } = setup();
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_text_delta", { text: "hello" }));
    });
    const items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "ken", text: "hello" });
    const id = items[0]?.id ?? -1;

    // A second delta grows the SAME bubble through the live-text store (only
    // that row re-renders), not a new item and not a whole-transcript update.
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_text_delta", { text: " world" }));
    });
    expect(getItems()).toHaveLength(1);
    expect(liveText.get(id)).toBe("hello world");

    // When Ken's run ends, the final text lands in the transcript once.
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_run_end"));
    });
    const after = getItems();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ kind: "ken", text: "hello world" });
    expect(liveText.get(id)).toBeUndefined();
  });

  it("ken_run_start flips kenRunning true and resets tokens", () => {
    const { hook } = setup();
    // Seed some tokens first so the reset is observable.
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_turn_end", { usage: { outputTokens: 42 } }));
    });
    expect(hook.result.current.kenTokens).toBe(42);

    act(() => {
      hook.result.current.handleKenEvent(ev("ken_run_start"));
    });
    expect(hook.result.current.kenRunning).toBe(true);
    expect(hook.result.current.kenTokens).toBe(0);
    expect(hook.result.current.kenRunStartTs).toBeTypeOf("number");
  });

  it("ken_turn_end accumulates outputTokens across turns", () => {
    const { hook } = setup();
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_run_start"));
    });
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_turn_end", { usage: { outputTokens: 10 } }));
    });
    expect(hook.result.current.kenTokens).toBe(10);
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_turn_end", { usage: { outputTokens: 5 } }));
    });
    expect(hook.result.current.kenTokens).toBe(15);
  });

  it("ken_error with only a message (legacy shape) falls back to a flat text item", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_run_start"));
    });
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_error", { message: "boom" }));
    });
    const items = getItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "error" });
    expect((items[0] as { text: string }).text).toContain("boom");
    expect(hook.result.current.kenRunning).toBe(false);
  });

  it("ken_error with a structured payload (headline/message/guidance) prefixes the headline with Ken", () => {
    const { hook, getItems } = setup();
    act(() => {
      hook.result.current.handleKenEvent(ev("ken_run_start"));
    });
    act(() => {
      hook.result.current.handleKenEvent(
        ev("ken_error", {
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
      headline: "Ken: Anthropic usage limit reached.",
      message: "Your Anthropic usage is finished. It resets at 12:50 PM.",
      guidance: "Try again once it's back. Your conversation is preserved.",
      reason: "usage_limit",
      resetsAt: 1_800_000_000,
      occurredAt: 1_799_000_000_000,
      provider: "anthropic",
    });
    expect(hook.result.current.kenRunning).toBe(false);
  });

  it("returns true for ken events and false for a non-ken event", () => {
    const { hook, getItems } = setup();
    let kenHandled = false;
    let buildHandled = true;
    act(() => {
      kenHandled = hook.result.current.handleKenEvent(ev("ken_run_start"));
      buildHandled = hook.result.current.handleKenEvent(ev("text_delta", { text: "build" }));
    });
    expect(kenHandled).toBe(true);
    expect(buildHandled).toBe(false);
    // A non-ken event must NOT have touched the transcript.
    expect(getItems()).toHaveLength(0);
  });
});

it("keeps Ken anchored after another build completes and through reconnect", () => {
  const { hook, getItems } = setup();
  const source = { conversationId: "c", runId: "first" };
  act(() => {
    const handle = hook.result.current.handleKenEvent;
    handle(ev("ken_run_start", { source, text: "Why?" }));
    handle(ev("run_end", { completedReply: { ...source, runId: "second" } }));
    handle(ev("ready", { kenRunning: true, kenThread: { source, text: "Why?" } }));
    handle(ev("ken_text_delta", { text: "Because" }));
    handle(ev("ken_run_end"));
  });
  expect(getItems()).toMatchObject([
    { kind: "user", kenSource: source },
    { kind: "ken", kenSource: source, text: "Because" },
  ]);
});
