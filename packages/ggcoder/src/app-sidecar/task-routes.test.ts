import { Readable } from "node:stream";
import type http from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RunClaim } from "@kenkaiiii/gg-engine/internal/core/run-claim.js";
import { RunLifecycle } from "@kenkaiiii/gg-engine/internal/core/run-lifecycle.js";
import type { TaskRecord } from "@kenkaiiii/gg-engine/internal/core/tasks-store.js";
import { createAutopilotRunner, type AutopilotRunnerContext } from "./autopilot-runner.js";
import { handlePromptRoutes } from "./prompt-routes.js";
import { handleTaskRoutes } from "./task-routes.js";
import type { SessionRouteContext } from "./route-context.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { configureAppDataDir } from "@kenkaiiii/gg-core";
import { isKnowledgeOff } from "@kenkaiiii/gg-engine/internal/core/knowledge-switch.js";

const getGitHubPage = vi.hoisted(() => vi.fn());
vi.mock("../utils/git-overview.js", () => ({ getGitHubPage }));
vi.mock("@kenkaiiii/gg-engine/internal/utils/github.js", () => ({
  getGitHubRepoSlug: () => "me/shop",
}));

// The real store writes under the user's home directory.
const store = vi.hoisted(() => ({ tasks: [] as TaskRecord[] }));
vi.mock("@kenkaiiii/gg-engine/internal/core/tasks-store.js", () => ({
  loadTasksSync: () => store.tasks,
  saveTasksSync: (_cwd: string, tasks: readonly TaskRecord[]) => {
    store.tasks = [...tasks];
  },
  pruneDoneTasksSync: () => (store.tasks = store.tasks.filter((t) => t.status !== "done")),
  getNextPendingTask: () => store.tasks.find((t) => t.status === "pending") ?? null,
  markTaskInProgress: (_cwd: string, id: string) => {
    store.tasks = store.tasks.map((t) => (t.id === id ? { ...t, status: "in-progress" } : t));
  },
}));

// Attachments are saved under the project; these tests have no real project.
vi.mock("./attachments.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  prepareAttachments: async () => [],
}));

interface Reply {
  status: number;
  body: unknown;
}

type Handler = typeof handleTaskRoutes;

function request(handler: Handler, ctx: object, url: string, body?: unknown): Promise<Reply> {
  let resolve: (reply: Reply) => void = () => {};
  const reply = new Promise<Reply>((r) => (resolve = r));
  let status = 0;
  const res = {
    headersSent: false,
    once: vi.fn(),
    writeHead(code: number) {
      status = code;
      this.headersSent = true;
      return this;
    },
    end(payload: string) {
      resolve({ status, body: JSON.parse(payload) as unknown });
    },
  };
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  const handled = handler(
    // No Fix all run holds these windows' chat unless a test says so.
    { fixAllHolds: async () => null, ...ctx } as SessionRouteContext,
    req as unknown as http.IncomingMessage,
    res as unknown as http.ServerResponse,
    url,
    body === undefined ? "GET" : "POST",
  );
  expect(handled).toBe(true);
  return reply;
}

function post(handler: Handler, ctx: object, url: string, body: unknown): Promise<Reply> {
  return request(handler, ctx, url, body);
}

describe("GET /git/github-page", () => {
  it("validates the list and cursor, and uses this session's origin", async () => {
    const read = (query: string) =>
      request(handleTaskRoutes, { cwd: "/shop" }, `/git/github-page?${query}`);
    expect((await read("kind=changes&after=abc")).status).toBe(400);
    expect((await read("kind=pulls")).status).toBe(400);
    const page = { items: [], pageInfo: { totalCount: 50, nextCursor: null } };
    getGitHubPage.mockResolvedValueOnce(page).mockResolvedValueOnce(null);
    expect(await read("kind=issues&after=abc%2B%2F%3D")).toEqual({ status: 200, body: page });
    expect(getGitHubPage).toHaveBeenCalledWith(
      "issues",
      "me/shop",
      "abc+/=",
      expect.any(AbortSignal),
    );
    expect((await read("kind=pulls&after=abc")).status).toBe(502);
  });
});

function task(id: string, prompt: string): TaskRecord {
  return { id, title: prompt, prompt, status: "pending", createdAt: "2026-01-01T00:00:00.000Z" };
}

function harness(tasks: TaskRecord[]) {
  store.tasks = tasks;
  const queue: Array<{ text: string; attachments: never[]; fromPhone?: boolean }> = [];
  const prompts: string[] = [];
  const stats = { concurrent: 0, maxConcurrent: 0 };
  const session = {
    newSession: vi.fn(async () => {}),
    // The task's reset names the new file (session_reset carries it to the app).
    getState: () => ({ sessionPath: "/sessions/task.jsonl" }),
    persistAppMarker: vi.fn(async () => {}),
    prompt: vi.fn(async (text: string) => {
      prompts.push(text);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }),
    promptWithAttachments: vi.fn(async (text: string) => {
      prompts.push(text);
    }),
    queueMessage: vi.fn((text: string, attachments: never[], options: { fromPhone?: boolean }) =>
      queue.push({ text, attachments, fromPhone: options.fromPhone }),
    ),
    peekNextQueuedMessage: () => queue[0],
    takeNextQueuedMessage: () => queue.shift() ?? null,
    getQueuedCount: () => queue.length,
    listQueuedMessages: () => queue.map((m, i) => ({ id: `q${i}`, text: m.text })),
    getMessages: () => [],
    getPlanMode: () => false,
    loadCustomCommands: async () => [],
    willExpandPromptTemplate: async () => false,
    setUserAway: vi.fn(),
  };
  const ctx = {
    cwd: "/project",
    sessionId: "me",
    session,
    running: false,
    autopilot: false,
    tldr: false,
    autopilotActive: false,
    autopilotCancelled: false,
    taskRunAll: false,
    drainingStrandedQueue: false,
    scheduledRunActive: false,
    awayReason: () => null,
    pendingPlanPath: null,
    injectedAutopilotPrompts: [] as string[],
    runClaim: new RunClaim(),
    runLifecycle: new RunLifecycle(),
    asks: { pendingCount: 0, cancelAll: vi.fn() },
    broadcast: vi.fn(),
    broadcastError: vi.fn(),
    startGoalFromMessage: async () => {},
    loadWorkflowCommandSpecs: async () => [],
    clearPendingPlan: vi.fn(),
    deactivateApprovedPlan: vi.fn(),
    offerPendingPlan: vi.fn(),
    // Mirrors runAgent: `running` is true only while a run is in flight.
    runAgent: async (_label: string, run: () => Promise<void>) => {
      ctx.running = true;
      stats.concurrent += 1;
      stats.maxConcurrent = Math.max(stats.maxConcurrent, stats.concurrent);
      try {
        await run();
      } finally {
        stats.concurrent -= 1;
        ctx.running = false;
      }
    },
  };
  const runner = createAutopilotRunner(ctx as unknown as AutopilotRunnerContext);
  Object.assign(ctx, runner);
  return { ctx, session, prompts, stats, runner };
}

describe("task run-all sweep", () => {
  beforeEach(() => {
    store.tasks = [];
  });

  it("queues a prompt sent between two tasks instead of starting a second run", async () => {
    const { ctx, prompts, stats } = harness([
      task("aaaaaaaa1", "do one"),
      task("bbbbbbbb2", "do two"),
    ]);

    expect(await post(handleTaskRoutes, ctx, "/tasks/run", { all: true })).toMatchObject({
      status: 202,
    });
    // The pause between tasks: the first run has ended, the second has not begun.
    await vi.waitFor(() => {
      expect(prompts).toHaveLength(1);
      expect(ctx.running).toBe(false);
    });

    const reply = await post(handlePromptRoutes, ctx, "/prompt", { text: "follow-up" });
    expect(reply).toEqual({ status: 202, body: { queued: true, count: 1 } });

    await vi.waitFor(() => expect(ctx.runClaim.active).toBe(false), { timeout: 5_000 });
    // Never steered in by these fake runs, so it runs as its own turn afterwards.
    expect(prompts.map((p) => p.split("\n")[0])).toEqual(["do one", "do two", "follow-up"]);
    expect(stats.maxConcurrent).toBe(1);
  });

  it("refuses to start while a prompt holds the run claim", async () => {
    const { ctx, session } = harness([task("aaaaaaaa1", "do one")]);
    ctx.runClaim.claim();

    expect(await post(handleTaskRoutes, ctx, "/tasks/run", { all: true })).toMatchObject({
      status: 409,
    });
    expect(session.newSession).not.toHaveBeenCalled();
  });

  it("lets go of the run when a task's session reset fails", async () => {
    const { ctx, session } = harness([task("aaaaaaaa1", "do one")]);
    session.newSession.mockRejectedValueOnce(new Error("disk full"));

    await post(handleTaskRoutes, ctx, "/tasks/run", { all: true });

    await vi.waitFor(() =>
      expect(ctx.broadcastError).toHaveBeenCalledWith(
        "error",
        "task run failed",
        expect.any(Error),
      ),
    );
    expect(ctx.taskRunAll).toBe(false);
    expect(ctx.runClaim.active).toBe(false);
    expect(ctx.broadcast).toHaveBeenCalledWith("tasks_run_done", {});
  });
});

describe("live preview prompts", () => {
  const livePreview = {
    url: "http://localhost:5173/",
    element: {
      selector: "div.card > h2",
      html: "<h2>Iced latte</h2>",
      tag: "h2",
      text: "Iced latte",
    },
  };

  it("gives the agent the element context and announces only the typed words", async () => {
    const { ctx, prompts } = harness([]);
    const reply = await post(handlePromptRoutes, ctx, "/prompt", {
      text: "Change to Spanish Latte",
      meta: { livePreview },
    });
    expect(reply.status).toBe(202);
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toMatch(
      /^Change to Spanish Latte\n\n<live-preview url="http:\/\/localhost:5173\/"/,
    );
    expect(prompts[0]).toContain("<h2>Iced latte</h2>");
    expect(ctx.broadcast).toHaveBeenCalledWith("live_preview_prompt", {
      text: "Change to Spanish Latte",
      element: "<h2> Iced latte",
      queued: false,
    });
  });

  it("doesn't announce a message picked in the app's own panel: the window shows it itself", async () => {
    const { ctx, prompts } = harness([]);
    const reply = await post(handlePromptRoutes, ctx, "/prompt", {
      text: "Make it bigger",
      meta: { livePreview: { ...livePreview, inApp: true } },
    });
    expect(reply.status).toBe(202);
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toContain("Picked in GG Coder's preview panel");
    expect(ctx.broadcast).not.toHaveBeenCalledWith("live_preview_prompt", expect.anything());
  });

  it("announces a queued message as queued and queues the full context", async () => {
    const { ctx, session } = harness([]);
    ctx.running = true;
    const reply = await post(handlePromptRoutes, ctx, "/prompt", {
      text: "Make it bold",
      meta: { livePreview },
    });
    expect(reply).toEqual({ status: 202, body: { queued: true, count: 1 } });
    expect(session.listQueuedMessages()[0]?.text).toContain("<live-preview");
    expect(ctx.broadcast).toHaveBeenCalledWith("live_preview_prompt", {
      text: "Make it bold",
      element: "<h2> Iced latte",
      queued: true,
    });
  });

  it("announces pasted images as thumbnails and other files by name", async () => {
    const { ctx } = harness([]);
    await post(handlePromptRoutes, ctx, "/prompt", {
      text: "Match this",
      attachments: [
        { kind: "image", name: "shot.png", mediaType: "image/png", data: "iVBORw0K" },
        { kind: "file", name: "spec.pdf", mediaType: "application/pdf", data: "JVBERi0x" },
      ],
      meta: { livePreview },
    });
    await vi.waitFor(() =>
      expect(ctx.broadcast).toHaveBeenCalledWith("live_preview_prompt", {
        text: "Match this",
        element: "<h2> Iced latte",
        queued: false,
        images: ["data:image/png;base64,iVBORw0K"],
        attachments: [{ kind: "file", name: "spec.pdf" }],
      }),
    );
  });

  it("leaves ordinary prompts untouched", async () => {
    const { ctx, prompts } = harness([]);
    await post(handlePromptRoutes, ctx, "/prompt", {
      text: "hello",
      meta: { livePreview: "nope" },
    });
    await vi.waitFor(() => expect(prompts).toEqual(["hello"]));
    expect(ctx.broadcast).not.toHaveBeenCalledWith("live_preview_prompt", expect.anything());
  });
});

describe("phone prompts", () => {
  it("announces a phone's message so the desktop window shows its bubble", async () => {
    const { ctx, prompts } = harness([]);
    await post(handlePromptRoutes, ctx, "/prompt", {
      text: "how's it going?",
      attachments: [
        { kind: "file", name: "spec.pdf", mediaType: "application/pdf", data: "JVBERi0x" },
      ],
      meta: { origin: "phone" },
    });
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(ctx.session.setUserAway).toHaveBeenCalledWith(null);
    expect(ctx.session.promptWithAttachments).toHaveBeenCalledWith(
      "how's it going?",
      expect.any(Array),
      { fromPhone: true },
    );
    expect(ctx.broadcast).toHaveBeenCalledWith("phone_prompt", {
      text: "how's it going?",
      queued: false,
      attachments: [{ kind: "file", name: "spec.pdf" }],
    });
  });

  it("announces a queued phone message and preserves its origin on a fresh turn", async () => {
    const { ctx, runner } = harness([]);
    ctx.running = true;
    await post(handlePromptRoutes, ctx, "/prompt", {
      text: "also this",
      meta: { origin: "phone" },
    });
    expect(ctx.session.queueMessage).toHaveBeenCalledWith(
      "also this",
      [],
      expect.objectContaining({ fromPhone: true }),
    );
    expect(ctx.session.setUserAway).not.toHaveBeenCalled();
    expect(ctx.broadcast).toHaveBeenCalledWith("phone_prompt", { text: "also this", queued: true });
    ctx.running = false;
    await runner.runStrandedQueue();
    expect(ctx.session.prompt).toHaveBeenCalledWith("also this", undefined, { fromPhone: true });
  });

  it("doesn't announce the window's own messages: it shows them itself", async () => {
    const { ctx, prompts } = harness([]);
    await post(handlePromptRoutes, ctx, "/prompt", { text: "hello" });
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    expect(ctx.session.setUserAway).toHaveBeenCalledWith(null);
    expect(ctx.session.prompt).toHaveBeenCalledWith("hello", undefined, { fromPhone: false });
    expect(ctx.broadcast).not.toHaveBeenCalledWith("phone_prompt", expect.anything());
  });
});

describe("POST /knowledge/switch", () => {
  it("turns project knowledge off and on for the session's project", async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "knowledge-route-"));
    configureAppDataDir(dataDir);
    try {
      const ctx = { cwd: path.join(dataDir, "project") };
      expect(await post(handleTaskRoutes, ctx, "/knowledge/switch", { off: true })).toEqual({
        status: 200,
        body: { off: true },
      });
      expect(await isKnowledgeOff(ctx.cwd)).toBe(true);
      await post(handleTaskRoutes, ctx, "/knowledge/switch", { off: false });
      expect(await isKnowledgeOff(ctx.cwd)).toBe(false);
    } finally {
      configureAppDataDir(undefined);
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });

  it("rejects a body without a boolean", async () => {
    const reply = await post(handleTaskRoutes, { cwd: "/nowhere" }, "/knowledge/switch", {
      off: "yes",
    });
    expect(reply.status).toBe(400);
  });
});
