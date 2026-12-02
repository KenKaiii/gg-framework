import { describe, expect, it } from "vitest";
import { createRunProgress } from "./run-progress.js";

describe("run progress", () => {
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
