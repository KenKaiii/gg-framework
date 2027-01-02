import { describe, expect, it } from "vitest";
import { createRunProgress } from "./run-progress.js";

describe("run progress", () => {
  it("separates only time blocked on answers, without double-counting concurrent work", () => {
    let t = 0;
    const p = createRunProgress(() => t);
    p.note("run_start", {});
    p.note("tool_call_start", { name: "ask_user", toolCallId: "a" });
    t = 1000;
    p.note("tool_call_start", { name: "ask_user", toolCallId: "b" });
    t = 2000;
    p.note("tool_call_start", { name: "bash", toolCallId: "c" });
    t = 4000;
    p.note("tool_call_end", { toolCallId: "a" });
    p.note("tool_call_end", { toolCallId: "c" });
    t = 5000;
    expect(p.questionWaitMs()).toBe(3000);
    p.note("tool_call_end", { toolCallId: "b" });
    t = 8000;
    expect(p.questionWaitMs()).toBe(3000);
    p.note("run_end", {});
    p.note("run_start", {});
    expect(p.questionWaitMs()).toBe(0);
  });
  it("keeps the run's start, tokens and step from its events", () => {
    let t = 1_000;
    const p = createRunProgress(() => t);
    expect(p.snapshot()).toBeNull();
    p.note("run_start", { text: "fix it" });
    t = 5_000;
    p.note("thinking_delta", { text: "hm" });
    expect(p.snapshot()).toEqual({ startedAt: 1_000, outputTokens: 0, step: { kind: "thinking" } });
    p.note("turn_end", { usage: { outputTokens: 120 } });
    p.note("tool_call_start", { name: "bash", args: { command: "pnpm test", timeout: 5 } });
    p.note("turn_end", { usage: { outputTokens: 30 } });
    expect(p.snapshot()).toEqual({
      startedAt: 1_000,
      outputTokens: 150,
      step: { kind: "tool", name: "bash", command: "pnpm test" },
    });
    p.note("tool_call_start", { name: "write", args: { content: "x".repeat(10_000) } });
    expect(p.snapshot()?.step).toEqual({ kind: "tool", name: "write" });
    p.note("text_delta", { text: "Done." });
    p.note("agent_done", { totalUsage: { outputTokens: 400 } });
    expect(p.snapshot()).toMatchObject({ outputTokens: 400, step: { kind: "writing" } });
    p.note("run_end", {});
    expect(p.snapshot()).toBeNull();
  });

  it("keeps a review's follow-up on its run, and starts a new run afresh", () => {
    let t = 1_000;
    const p = createRunProgress(() => t);
    p.note("run_start", {});
    p.note("turn_end", { usage: { outputTokens: 50 } });
    t = 9_000;
    p.note("run_start", { continued: true });
    expect(p.snapshot()).toMatchObject({ startedAt: 1_000, outputTokens: 50 });
    p.note("run_end", {});
    p.note("run_start", { continued: true });
    expect(p.snapshot()).toEqual({ startedAt: 9_000, outputTokens: 0, step: null });
  });

  it.each(["done", "ignored", "human", "capped", "error"])(
    "retains updates across a review and correction until autopilot_%s",
    (verdict) => {
      const p = createRunProgress(() => 99_000);
      const update = { at: 2_000, now: "Checking" };
      p.note("run_start", { startedAt: 1_000 });
      p.note("work_update", update);
      p.note("run_end", { reviewPending: true });
      p.note("autopilot_review_start", {});
      expect(p.snapshot()?.startedAt).toBe(1_000);
      p.note("autopilot_prompted", {});
      p.note("run_start", { continued: true });
      expect(p.snapshot()).toMatchObject({ startedAt: 1_000, updates: [update] });
      p.note("run_end", { reviewPending: true });
      p.note(`autopilot_${verdict}`, {});
      expect(p.snapshot()).toBeNull();
    },
  );

  it("retains bounded status history across reconnects, never between runs", () => {
    const p = createRunProgress(() => 100);
    p.note("run_start", {});
    p.note("work_update", { at: 120, now: "Checking" });
    const first = p.snapshot();
    for (let i = 0; i < 101; i++) p.note("work_update", { at: 130 + i, now: `Task ${i}` });
    expect(first?.updates).toEqual([{ at: 120, now: "Checking" }]);
    expect(p.snapshot()?.updates).toHaveLength(100);
    expect(p.snapshot()?.updates?.at(-1)?.now).toBe("Task 100");
    p.note("run_end", {});
    p.note("work_update", { at: 300, now: "Late" });
    p.note("run_start", {});
    expect(p.snapshot()?.updates).toBeUndefined();
    p.note("session_reset", {});
    expect(p.snapshot()).toBeNull();
  });

  it("ignores events outside a run and malformed usage", () => {
    const p = createRunProgress(() => 1);
    p.note("turn_end", { usage: { outputTokens: 5 } });
    p.note("tool_call_start", { name: "read" });
    expect(p.snapshot()).toBeNull();
    p.note("run_start", {});
    p.note("turn_end", { usage: { outputTokens: "5" } });
    p.note("turn_end", null);
    p.note("tool_call_start", {});
    expect(p.snapshot()).toEqual({ startedAt: 1, outputTokens: 0, step: null });
  });
});

describe("streaming reply", () => {
  it("keeps the unsaved reply and each chunk's offset, cut where the app starts a new bubble", () => {
    const p = createRunProgress();
    p.note("run_start", {});
    expect(p.replyOffset()).toBe(0);
    p.note("text_delta", { text: "```html\n<div>" });
    expect(p.replyOffset()).toBe(13);
    p.note("text_delta", { text: "</div>\n```" });
    expect(p.streamingReply()).toBe("```html\n<div></div>\n```");
    // Saved at turn end: the next text starts a new bubble. The text stays for a window asking late.
    p.note("turn_end", { usage: { outputTokens: 5 } });
    expect(p.streamingReply()).toBe("```html\n<div></div>\n```");
    expect(p.replyOffset()).toBe(0);
    p.note("text_delta", { text: "Next" });
    expect(p.streamingReply()).toBe("Next");
    // A reply cut off at the output limit carries on in the same bubble.
    p.note("turn_end", {});
    p.note("truncated", { continued: true });
    p.note("text_delta", { text: " part" });
    expect(p.streamingReply()).toBe("Next part");
    p.note("tool_call_start", { name: "bash", args: {} });
    expect(p.replyOffset()).toBe(0);
    p.note("text_delta", { text: "After" });
    expect(p.streamingReply()).toBe("After");
    p.note("session_reset", {});
    expect(p.streamingReply()).toBe("");
  });
});

describe("live run state", () => {
  it("keeps Ken's reply, armed pre-final hooks and compaction for a window joining mid-run", () => {
    const p = createRunProgress();
    p.note("ken_run_start", { text: "why?" });
    p.note("ken_text_delta", { text: "Because" });
    expect(p.kenReplyOffset()).toBe(7);
    p.note("ken_tool_call_start", { name: "read" });
    expect(p.kenReplyOffset()).toBe(0);
    p.note("ken_text_delta", { text: "So" });
    expect(p.kenStreamingReply()).toBe("So");
    p.note("ken_run_end", {});
    expect(p.kenReplyOffset()).toBe(0);

    p.note("run_start", {});
    p.note("hook_armed", { kind: "ideal" });
    p.note("hook_armed", { kind: "checks" });
    p.note("hook_armed", { kind: "verification", armed: true });
    p.note("hook_armed", { kind: "verification", armed: false });
    expect(p.armedHooks()).toEqual(["ideal"]);
    p.note("compaction_start", {});
    expect(p.compacting()).toBe(true);
    p.note("compaction_end", { compacted: true });
    expect(p.compacting()).toBe(false);
    p.note("run_end", {});
    expect(p.armedHooks()).toEqual([]);
  });
});
