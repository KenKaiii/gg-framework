import { EventEmitter } from "node:events";
import type http from "node:http";
import { describe, expect, it, vi } from "vitest";
import { getSupportedThinkingLevels } from "@kenkaiiii/gg-core";
import type { SessionRouteContext } from "./route-context.js";
import { handleSessionRoutes, previewProgress, resumeExtras } from "./session-routes.js";

const PROVIDER = "anthropic";
const MODEL = "claude-sonnet-5-6";

function fakeContext(preview = "Fix the login bug") {
  const ctx = {
    mode: "code",
    chatAgent: null,
    goal: null,
    running: false,
    autopilot: false,
    tldr: false,
    autopilotActive: false,
    runLifecycle: { state: "idle" },
    lastRunOutcome: "aborted",
    clientSeq: 0,
    clients: new Set(),
    asks: { openIds: () => [], openPrompts: () => [] },
    planProgressPayload: () => ({ done: 1, total: 3 }),
    runProgress: () => ({ startedAt: 1_000, outputTokens: 2_300, step: { kind: "thinking" } }),
    liveRun: () => ({
      streamingReply: "```html\n<div>",
      kenStreamingReply: "",
      armedHooks: ["ideal"],
      compacting: false,
    }),
    pendingPlanForHuman: () => null,
    kenStatePayload: () => ({}),
    footerExtras: () => ({}),
    session: {
      getState: () => ({ provider: PROVIDER, model: MODEL }),
      getSessionPreview: () => preview,
      getBlockedSkills: () => [],
      getInstalledThreats: () => [],
      getPendingUserShellRunIds: () => ["run-1"],
      getContextUsage: () => ({ used: 42_000 }),
      getQueuedCount: () => 1,
      listQueuedMessages: (media?: boolean) => [
        {
          id: "q1",
          text: "and the tests",
          ...(media ? { images: ["data:image/png;base64,AAAA"] } : {}),
        },
      ],
      getThinkingLevel: () => "medium",
    },
  };
  return ctx as unknown as SessionRouteContext;
}

function fakeResponse() {
  const res = {
    status: 0,
    body: "",
    writeHead(code: number) {
      res.status = code;
      return res;
    },
    write(chunk: string) {
      res.body += chunk;
      return true;
    },
    end(chunk?: string) {
      if (chunk) res.body += chunk;
    },
  };
  return res;
}

function getState(ctx: SessionRouteContext): Record<string, unknown> {
  const res = fakeResponse();
  const handled = handleSessionRoutes(
    ctx,
    {} as http.IncomingMessage,
    res as unknown as http.ServerResponse,
    "/state",
    "GET",
  );
  expect(handled).toBe(true);
  expect(res.status).toBe(200);
  return JSON.parse(res.body) as Record<string, unknown>;
}

const expectedResume = {
  lastRunOutcome: "aborted",
  contextTokens: 42_000,
  planProgress: { done: 1, total: 3 },
  queued: {
    count: 1,
    messages: [{ id: "q1", text: "and the tests", images: ["data:image/png;base64,AAAA"] }],
  },
  // The run in progress: its real start and tokens, not "just started".
  runProgress: { startedAt: 1_000, outputTokens: 2_300, step: { kind: "thinking" } },
  // What history can't rebuild: the unsaved reply, armed hooks, compaction.
  streamingReply: "```html\n<div>",
  kenStreamingReply: "",
  armedHooks: ["ideal"],
  compacting: false,
};

describe("previewProgress", () => {
  it("includes only the active run and plan, never a retained snapshot after the run", () => {
    const ctx = fakeContext();
    expect(previewProgress(ctx)).toBeUndefined();
    ctx.running = true;
    const planProgress = { total: 2, completed: [1], steps: ["Read", "Test"] };
    const runProgress = { ...ctx.runProgress()!, updates: [{ at: 1200, now: "Testing" }] };
    const live = {
      ...ctx,
      planProgressPayload: () => planProgress,
      runProgress: () => runProgress,
    };
    expect(previewProgress(live)).toEqual({ runProgress, planProgress });
    expect(previewProgress({ ...live, mode: "chat" })).toBeUndefined();
    expect(previewProgress({ ...live, pendingPlanPath: "plan.md" })).toBeUndefined();
    expect(previewProgress({ ...live, runProgress: () => null })).toBeUndefined();
  });
});

describe("resumeExtras", () => {
  it("gives a returning window its context size, plan steps, queue and run in progress", () => {
    const ctx = fakeContext();
    expect(resumeExtras(ctx)).toEqual(expectedResume);
    ctx.running = true;
    expect(resumeExtras(ctx).lastRunOutcome).toBeUndefined();
  });
});

describe("GET /state", () => {
  it("restores what a reopened window would otherwise miss", () => {
    const state = getState(fakeContext());
    expect(state).toMatchObject({
      ...expectedResume,
      sessionTitle: "Fix the login bug",
      pendingShellRuns: ["run-1"],
      supportedThinkingLevels: getSupportedThinkingLevels(PROVIDER, MODEL),
      ready: true,
    });
    expect(state).not.toHaveProperty("cacheExpiry");
  });

  it("leaves the title out when there is no first prompt yet", () => {
    expect(getState(fakeContext(""))).not.toHaveProperty("sessionTitle");
  });
});

describe("GET /events", () => {
  it("sends the same resume state in the ready frame and drops the client on close", () => {
    vi.useFakeTimers();
    try {
      const ctx = fakeContext();
      const req = new EventEmitter();
      const res = fakeResponse();
      handleSessionRoutes(
        ctx,
        req as unknown as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        "/events",
        "GET",
      );

      const frame = /data: (.*)\n\n/.exec(res.body)?.[1];
      const ready = JSON.parse(frame ?? "{}") as { type: string; data: Record<string, unknown> };
      expect(ready.type).toBe("ready");
      expect(ready.data.sessionTitle).toBe("Fix the login bug");
      expect(ready.data).toMatchObject({ ...expectedResume, pendingShellRuns: ["run-1"] });
      expect(ctx.clients.size).toBe(1);

      req.emit("close");
      expect(ctx.clients.size).toBe(0);
      vi.advanceTimersByTime(15_000);
      expect(res.body).not.toContain(": ping");
    } finally {
      vi.useRealTimers();
    }
  });
});
