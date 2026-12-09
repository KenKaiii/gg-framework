// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Item } from "./App";
import { playSound } from "./sounds";
import { useAutopilot } from "./useAutopilot";

// playSound builds an <audio> element, which jsdom can't play.
vi.mock("./sounds", () => ({ playSound: vi.fn() }));
import { driveAutopilotCycle } from "@kenkaiiii/gg-engine/internal/core/autopilot-cycle.js";
import {
  CORPUS_UNVERIFIED_REASON,
  parseAutopilotVerdict,
} from "@kenkaiiii/gg-engine/internal/core/autopilot-verdict.js";

describe("Autopilot evidence limitation delivery", () => {
  it("carries a parsed warning through the cycle event into the live transcript", async () => {
    let items: Item[] = [];
    let id = 0;
    const { result } = renderHook(() =>
      useAutopilot({
        setItems: (update) => {
          items = typeof update === "function" ? update(items) : update;
        },
        nextId: () => ++id,
      }),
    );
    const unexpected = async () => {
      throw new Error("A limitation must not trigger another run");
    };
    await act(async () =>
      driveAutopilotCycle({
        maxRounds: 1,
        isCancelled: () => false,
        verificationProblem: () => null,
        isPlanMode: () => false,
        planPending: () => false,
        resetReviewer: async () => {},
        review: async () =>
          parseAutopilotVerdict('{"verdict":"ALL_CLEAR","evidenceLimitation":"corpus_unverified"}'),
        reviewPlan: unexpected,
        acceptPlan: unexpected,
        runImplement: unexpected,
        runPrompt: unexpected,
        onInjected: () => {
          throw new Error("Unexpected repair");
        },
        emit: (event) => {
          result.current.handleAutopilotEvent(event);
        },
      }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "autopilot",
        phase: "done",
        reason: CORPUS_UNVERIFIED_REASON,
      }),
    ]);
    expect(result.current.autopilotReviewing).toBe(false);
  });
});

describe("Autopilot errors", () => {
  it("adds the error row and plays the error sound when the cycle stops", () => {
    let items: Item[] = [];
    const { result } = renderHook(() =>
      useAutopilot({
        setItems: (update) => {
          items = typeof update === "function" ? update(items) : update;
        },
        nextId: () => 1,
      }),
    );
    act(() => {
      result.current.handleAutopilotEvent({
        type: "autopilot_error",
        data: { headline: "Review failed" },
      });
    });
    expect(items.map((it) => it.kind)).toEqual(["error"]);
    expect(vi.mocked(playSound)).toHaveBeenCalledWith("error");
  });
});
