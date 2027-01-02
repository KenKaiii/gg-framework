import type http from "node:http";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { prepareAttachments } from "./attachments.js";
import { useFakeHome } from "@kenkaiiii/gg-engine/internal/test-support/fake-home.js";
import { loadProjectModelPrefs } from "./app-settings.js";
import { RunClaim } from "@kenkaiiii/gg-engine/internal/core/run-claim.js";
import { createGoal, readGoal } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import type { SessionRouteContext } from "./route-context.js";
import { Readable } from "node:stream";
import {
  handleRunControlRoutes,
  resolveThinkingRequest,
  stopActiveRun,
  stopSource,
} from "./run-control-routes.js";

const request = (body = ""): http.IncomingMessage =>
  Readable.from(body ? [Buffer.from(body)] : []) as unknown as http.IncomingMessage;

// Claude Sonnet 5.6 cycles low → medium → high → xhigh → max → low.
const PROVIDER = "anthropic";
const MODEL = "claude-sonnet-5-6";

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
    expect(resolveThinkingRequest(PROVIDER, "claude-haiku-5-5", "high", '{"level":null}')).toEqual({
      ok: true,
      level: undefined,
    });
  });

  it("refuses Off and cycles Max to Low on always-on models", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "high", '{"level":null}').ok).toBe(false);
    expect(resolveThinkingRequest(PROVIDER, MODEL, "max", "")).toEqual({ ok: true, level: "low" });
  });

  it("refuses a level the model doesn't support", () => {
    const result = resolveThinkingRequest(PROVIDER, "claude-sonnet-5", "low", '{"level":"xhigh"}');
    expect(result.ok).toBe(false);
  });

  it("refuses malformed JSON", () => {
    expect(resolveThinkingRequest(PROVIDER, MODEL, "low", "{nope").ok).toBe(false);
  });
});

describe("POST /thinking", () => {
  it("finishes a slow save before applying and broadcasting the next level", async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-thinking-"));
    const restore = useFakeHome(home);
    let release!: () => void;
    const first = new Promise<void>((resolve) => (release = resolve));
    let level: string | undefined;
    const record = vi.fn(async () => {}).mockImplementationOnce(() => first);
    const broadcast = vi.fn();
    const ctx = {
      selectionQueue: Promise.resolve(),
      cwd: home,
      paths: { settingsFile: path.join(home, ".gg", "settings.json") },
      session: {
        getState: () => ({ provider: PROVIDER, model: MODEL }),
        getThinkingLevel: () => level,
        setThinkingLevel: (next: string) => (level = next),
        recordThinkingLevel: record,
      },
      broadcast,
    } as unknown as SessionRouteContext;
    const send = (value: string) => {
      const res = { writeHead: vi.fn(), end: vi.fn() };
      handleRunControlRoutes(
        ctx,
        request(JSON.stringify({ level: value })),
        res as unknown as http.ServerResponse,
        "/thinking",
        "POST",
      );
      return res;
    };
    try {
      const low = send("low");
      await vi.waitFor(() => expect(record).toHaveBeenCalledOnce());
      const high = send("high");
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(level).toBe("low");
      release();
      await ctx.selectionQueue;
      for (const res of [low, high])
        expect(res.writeHead).toHaveBeenCalledWith(200, expect.anything());
      expect(broadcast.mock.calls.map(([, data]) => data.thinkingLevel)).toEqual(["low", "high"]);
      expect((await loadProjectModelPrefs(home))?.thinkingLevel).toBe("high");
    } finally {
      release();
      await ctx.selectionQueue;
      restore();
      await fs.rm(home, { recursive: true, force: true });
    }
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
  it("returns the original queued image rather than the resized model input", async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gg-stop-image-"));
    try {
      const original = await sharp({
        create: { width: 3200, height: 20, channels: 3, background: "blue" },
      })
        .png()
        .toBuffer();
      const data = original.toString("base64");
      const prepared = await prepareAttachments(cwd, [
        { kind: "image", name: "wide.png", mediaType: "image/png", data },
      ]);
      expect(prepared[0]?.data).not.toBe(data);
      await fs.writeFile(prepared[0]!.path!, "changed after upload");
      const ctx = {
        session: {
          drainQueue: (collect: (id: string, files: unknown[]) => void) => {
            collect("q1", prepared);
            return "";
          },
          persistAppMarker: vi.fn(async () => {}),
        },
        runLifecycle: {
          running: true,
          generation: 1,
          cancel: async () => ({ status: "cancelled" }),
        },
        stopFixAll: vi.fn(),
        broadcast: vi.fn(),
      };
      const { draft } = await stopActiveRun(ctx as unknown as SessionRouteContext, "button");
      expect(draft?.attachments[0]?.chunks.join("")).toBe(data);
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });

  it("returns queued files to the stopping caller even when run teardown clears the pending drain", async () => {
    const data = "YWJj".repeat(260000);
    const ctx = {
      session: {
        drainQueue: (collect: (id: string, files: unknown[]) => void) => {
          collect("q1", [{ kind: "file", name: "notes.txt", mediaType: "text/plain", data }]);
          return "notes";
        },
        persistAppMarker: vi.fn(async () => {}),
      },
      runLifecycle: {
        running: true,
        generation: 1,
        cancel: async () => {
          ctx.pendingCancelDrain = null;
          return { status: "cancelled" };
        },
      },
      pendingCancelDrain: null,
      stopFixAll: vi.fn(),
      broadcast: vi.fn(),
    };
    const { drained, draft } = await stopActiveRun(ctx as unknown as SessionRouteContext, "button");
    expect(drained).toBe("notes");
    expect(draft?.ids).toEqual(["q1"]);
    expect(draft?.attachments[0]?.chunks.join("")).toBe(data);
    expect(ctx.broadcast).toHaveBeenCalledWith("queued", {
      count: 0,
      messages: [],
      returnedIds: ["q1"],
    });
  });

  it("can stop a Play job without taking the user's pending turn", async () => {
    const session = {
      drainQueue: vi.fn(() => "follow up"),
      persistAppMarker: vi.fn(async () => {}),
    };
    const ctx = {
      session,
      runLifecycle: { running: true, cancel: async () => ({ status: "cancelled" }) },
      stopFixAll: vi.fn(),
      broadcast: vi.fn(),
    };
    await stopActiveRun(ctx as unknown as SessionRouteContext, "captain", { keepQueue: true });
    expect(session.drainQueue).not.toHaveBeenCalled();
    expect(ctx.broadcast).toHaveBeenCalledWith("run_stopped", { source: "captain" });
  });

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

describe("queued message choices", () => {
  const response = () => {
    const out = { status: 0, body: "" };
    const res = {
      headersSent: false,
      writeHead: vi.fn((code: number) => {
        out.status = code;
        return res;
      }),
      end: vi.fn((body: string) => {
        out.body = body;
      }),
    };
    return { res, out };
  };

  it("switches a queued message to the next turn and tells every client", async () => {
    const setQueuedMessageMode = vi.fn(() => true);
    const queued = [{ id: "q1", text: "later", next: true }];
    const ctx = {
      session: { setQueuedMessageMode, listQueuedMessages: () => queued },
      broadcast: vi.fn(),
    };
    const { res, out } = response();
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"id":"q1","mode":"next"}'),
      res as unknown as http.ServerResponse,
      "/queued/mode",
      "POST",
    );
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());
    expect(setQueuedMessageMode).toHaveBeenCalledWith("q1", "next");
    expect(JSON.parse(out.body)).toEqual({ changed: true, queued });
    expect(ctx.broadcast).toHaveBeenCalledWith("queued", { count: 1, messages: queued });
  });

  it("refuses an unknown mode", async () => {
    const ctx = { session: { setQueuedMessageMode: vi.fn() }, broadcast: vi.fn() };
    const { res, out } = response();
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"id":"q1","mode":"later"}'),
      res as unknown as http.ServerResponse,
      "/queued/mode",
      "POST",
    );
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());
    expect(out.status).toBe(400);
    expect(ctx.session.setQueuedMessageMode).not.toHaveBeenCalled();
  });

  it("send now stops the run without draining the queue and runs it next", async () => {
    const persistAppMarker = vi.fn(async () => {});
    const drainQueue = vi.fn(() => "");
    const setQueuedMessageMode = vi.fn(() => true);
    const ctx = {
      running: true,
      autopilotActive: false,
      taskRunAll: false,
      autopilotCancelled: false,
      stopFixAll: vi.fn(),
      runLifecycle: {
        running: true,
        generation: 1,
        state: "idle",
        cancel: vi.fn(async () => {
          ctx.running = false;
          return { status: "cancelled" };
        }),
      },
      pendingCancelDrain: null,
      session: {
        drainQueue,
        persistAppMarker,
        setQueuedMessageMode,
        listQueuedMessages: () => [{ id: "q2", text: "now", next: true }],
      },
      broadcast: vi.fn(),
      runStrandedQueue: vi.fn(async () => {}),
      CANCEL_TIMEOUT_MS: 1000,
      sessionId: "s",
      goal: null,
    };
    const { res, out } = response();
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"id":"q2"}'),
      res as unknown as http.ServerResponse,
      "/queued/send-now",
      "POST",
    );
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());
    expect(JSON.parse(out.body)).toEqual({ sent: true });
    expect(setQueuedMessageMode).toHaveBeenCalledWith("q2", "next", { front: true });
    expect(drainQueue).not.toHaveBeenCalled();
    expect(persistAppMarker).toHaveBeenCalledWith("run_stopped", { source: "send_now" });
    expect(ctx.runStrandedQueue).toHaveBeenCalled();
  });

  it("send now does nothing for a message that already went in", async () => {
    const ctx = {
      running: true,
      runLifecycle: { cancel: vi.fn() },
      session: { setQueuedMessageMode: () => false, listQueuedMessages: () => [] },
      broadcast: vi.fn(),
      runStrandedQueue: vi.fn(),
    };
    const { res, out } = response();
    handleRunControlRoutes(
      ctx as unknown as SessionRouteContext,
      request('{"id":"q9"}'),
      res as unknown as http.ServerResponse,
      "/queued/send-now",
      "POST",
    );
    await vi.waitFor(() => expect(res.end).toHaveBeenCalled());
    expect(JSON.parse(out.body)).toEqual({ sent: false, queued: [] });
    expect(ctx.runLifecycle.cancel).not.toHaveBeenCalled();
  });
});
