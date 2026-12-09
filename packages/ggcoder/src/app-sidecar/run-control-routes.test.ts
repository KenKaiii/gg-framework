import type http from "node:http";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { RunClaim } from "@kenkaiiii/gg-engine/internal/core/run-claim.js";
import { createGoal, readGoal } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import type { SessionRouteContext } from "./route-context.js";
import { Readable } from "node:stream";
import {
  handleRunControlRoutes,
  resolveThinkingRequest,
  stopSource,
} from "./run-control-routes.js";

const request = (body = ""): http.IncomingMessage =>
  Readable.from(body ? [Buffer.from(body)] : []) as unknown as http.IncomingMessage;

// Claude Sonnet 5.5 cycles low → medium → high → xhigh → off.
const PROVIDER = "anthropic";
const MODEL = "claude-sonnet-5-5";

describe("resolveThinkingRequest", () => {
  it("cycles to the next level when the body is empty", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "medium", "")).toEqual({
      ok: true,
      level: "high",
    });
  });

  it("jumps straight to a requested level", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "low", '{"level":"xhigh"}')).toEqual({
      ok: true,
      level: "xhigh",
    });
  });

  it("turns thinking off for a null level", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "high", '{"level":null}')).toEqual({
      ok: true,
      level: undefined,
    });
  });

  it("refuses a level the model doesn't support", () => {
    const result = resolveThinkingRequest(PROVIDER, "claude-sonnet-5", "low", '{"level":"xhigh"}');
    expect(result.ok).toBe(false);
  });

  it("refuses malformed JSON", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "low", "{nope").ok).toBe(false);
  });
});

describe("POST /new-session", () => {
  it("refuses while a run is starting, not only once it is running", () => {
    const newSession = vi.fn(async () => {});
    const runClaim = new RunClaim();
    runClaim.claim();
    const ctx = { running: false, autopilotActive: false, runClaim, session: { newSession } };
    let status = 0;
    const res = {
      writeHead(code: number) {
        status = code;
        return this;
      },
      end: vi.fn(),
    };

    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      {} as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      "/new-session",
      "POST",
    );

    expect(status).toBe(409);
    expect(newSession).not.toHaveBeenCalled();
  });
});

describe("POST /cancel", () => {
  // Regression: Esc on a goal's briefing question read as a crash, so the
  // goal reran its turn every time it was reopened.
  it("marks a goal the user stopped, so reopening it doesn't rerun the turn", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gg-cancel-goal-"));
    try {
      const created = await createGoal(root, { name: "Esc", goal: "g" }, new Date());
      if (!created.ok) throw new Error(created.error);
      const ctx = {
        taskRunAll: false,
        autopilotCancelled: false,
        stopFixAll: vi.fn(),
        runLifecycle: {
          running: true,
          generation: 1,
          state: "idle",
          cancel: vi.fn(async () => ({ status: "cancelled" })),
        },
        pendingCancelDrain: null,
        session: { drainQueue: () => "", persistAppMarker: vi.fn(async () => {}) },
        broadcast: vi.fn(),
        CANCEL_TIMEOUT_MS: 1000,
        trophies: { count: vi.fn(async () => {}) },
        sessionId: "s",
        goal: { dir: created.value.dir, record: created.value.record },
      };
      const res = { writeHead: vi.fn(() => res), end: vi.fn(), headersSent: false };
      handleRunControlRoutes(
        ctx as unknown as SessionRouteContext,
        request(),
        res as unknown as http.ServerResponse,
        "/cancel",
        "POST",
      );
      await vi.waitFor(async () =>
        expect((await readGoal(created.value.dir))?.stoppedAt).toBeTruthy(),
      );
      await vi.waitFor(() => expect(ctx.goal.record.stoppedAt).toBeTruthy());
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe("stopping a run", () => {
  // Regression: a stopped run left no trace in the chat, so it looked like the
  // agent just quit, and nothing said what had stopped it.
  it("keeps a 'stopped' row in the transcript saying what stopped it", async () => {
    const persistAppMarker = vi.fn(async () => {});
    const ctx = {
      taskRunAll: false,
      autopilotCancelled: false,
      stopFixAll: vi.fn(),
      runLifecycle: {
        running: true,
        generation: 1,
        state: "idle",
        cancel: vi.fn(async () => ({ status: "cancelled" })),
      },
      pendingCancelDrain: null,
      session: { drainQueue: () => "", persistAppMarker },
      broadcast: vi.fn(),
      CANCEL_TIMEOUT_MS: 1000,
      trophies: { count: vi.fn(async () => {}) },
      sessionId: "s",
      goal: null,
    };
    const res = { writeHead: vi.fn(() => res), end: vi.fn(), headersSent: false };
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"source":"esc"}'),
      res as unknown as http.ServerResponse,
      "/cancel",
      "POST",
    );
    await vi.waitFor(() =>
      expect(persistAppMarker).toHaveBeenCalledWith("run_stopped", { source: "esc" }),
    );
    expect(ctx.broadcast).toHaveBeenCalledWith("run_stopped", { source: "esc" });
  });

  it("leaves no row when there was nothing to stop", async () => {
    const persistAppMarker = vi.fn(async () => {});
    const ctx = {
      taskRunAll: false,
      autopilotCancelled: false,
      stopFixAll: vi.fn(),
      runLifecycle: {
        running: false,
        generation: 1,
        state: "idle",
        cancel: vi.fn(async () => ({ status: "idle" })),
      },
      kenAutoAbort: new AbortController(),
      kenAutoSession: null,
      pendingCancelDrain: null,
      session: { drainQueue: () => "", persistAppMarker },
      broadcast: vi.fn(),
      CANCEL_TIMEOUT_MS: 1000,
      trophies: { count: vi.fn(async () => {}) },
      sessionId: "s",
      goal: null,
    };
    const res = { writeHead: vi.fn(() => res), end: vi.fn(), headersSent: false };
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"source":"button"}'),
      res as unknown as http.ServerResponse,
      "/cancel",
      "POST",
    );
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());
    expect(persistAppMarker).not.toHaveBeenCalled();
  });

  it("only takes the sources it knows", () => {
    expect(stopSource('{"source":"goal_pause"}')).toBe("goal_pause");
    expect(stopSource('{"source":"phone"}')).toBe("phone");
    expect(stopSource('{"source":"<script>"}')).toBeNull();
    expect(stopSource("")).toBeNull();
    expect(stopSource("{nope")).toBeNull();
  });
});
