import fs from "node:fs/promises";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { previewConversation } from "./conversation-references.js";
import { RunClaim } from "@kenkaiiii/gg-engine/internal/core/run-claim.js";
import { useFakeHome } from "@kenkaiiii/gg-engine/internal/test-support/fake-home.js";
import type { AgentSession } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { createAutopilotRunner, type AutopilotRunnerContext } from "./autopilot-runner.js";
import { handlePromptRoutes } from "./prompt-routes.js";
import { hasPendingInput } from "./session-types.js";
import { handleRunControlRoutes, stopActiveRun } from "./run-control-routes.js";
import { resumeExtras } from "./session-routes.js";
import type { SessionRouteContext } from "./route-context.js";

const original = "claude-sonnet-5-6";
const other = "claude-opus-5-6";
const paid = "claude-fable-5-2-fast";
let home: string;
let restore: () => void;
let session: AgentSession;

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-next-"));
  restore = useFakeHome(home);
  const { AgentSession } = await import("@kenkaiiii/gg-engine/internal/core/agent-session.js");
  session = new AgentSession({
    provider: "anthropic",
    model: original,
    cwd: home,
    systemPrompt: "test",
    transient: true,
    projectCustomization: false,
    loadExtensions: false,
    orchestrationPrompt: false,
    selfCorrectionHooks: false,
    preconnect: false,
  });
  await session.initialize();
});

afterEach(async () => {
  await session?.dispose();
  restore();
  await fs.rm(home, { recursive: true, force: true });
});

function harness() {
  const turns: string[][] = [];
  vi.spyOn(session, "prompt").mockImplementation(async (text) => {
    turns.push([text, session.getState().model]);
  });
  const media = vi.spyOn(session, "promptWithAttachments").mockImplementation(async (text) => {
    turns.push([text, session.getState().model]);
  });
  const ctx = {
    cwd: home,
    session,
    running: true,
    autopilot: false,
    autopilotActive: false,
    pendingPlanPath: null,
    runClaim: new RunClaim(),
    fixAllHolds: async () => false,
    asks: { pendingCount: 1, cancelAll: vi.fn() },
    runLifecycle: { running: true, generation: 1, isCancellationRequested: () => false },
    broadcast: vi.fn(),
    broadcastError: vi.fn(),
    clearPendingPlan: vi.fn(),
    offerPendingPlan: vi.fn(),
    queuedModelAvailable: vi.fn(async () => true),
    planProgressPayload: () => ({}),
    runProgress: () => null,
    liveRun: () => ({}),
    loadWorkflowCommandSpecs: async () => [],
    runAgent: async (_: string, run: () => Promise<void>) => run(),
    drainingStrandedQueue: false,
  };
  const runner = createAutopilotRunner(ctx as unknown as AutopilotRunnerContext);
  const routes = Object.assign(ctx, runner) as unknown as SessionRouteContext;
  const post = (url: string, body: unknown) =>
    new Promise<{ status: number; data: unknown }>((resolve) => {
      let status = 0;
      const res = {
        writeHead(code: number) {
          status = code;
        },
        end(raw: string) {
          resolve({ status, data: JSON.parse(raw) });
        },
      };
      const handle = url === "/prompt" ? handlePromptRoutes : handleRunControlRoutes;
      handle(
        routes,
        Readable.from([Buffer.from(JSON.stringify(body))]) as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        url,
        "POST",
      );
    });
  const edit = (id: string, options: unknown) =>
    post("/queued/mode", { id, mode: "next", edit: options });
  return { ctx, routes, post, edit, turns, media, drain: runner.runStrandedQueue };
}

it("requires an explicit paid yes, never answers a question or steers, and never exposes approval", async () => {
  const { ctx, post, edit, drain, turns } = harness();
  const send = (confirmPaid?: unknown) =>
    post("/prompt", { text: "later", meta: { sendNext: { model: paid, confirmPaid } } });
  expect(await send()).toMatchObject({
    status: 409,
    data: { requiresPaidConfirmation: true, billing: { paid: true } },
  });
  expect((await send("true")).status).toBe(400);
  expect((await send(true)).status).toBe(202);
  expect(ctx.asks.cancelAll).not.toHaveBeenCalled();
  expect(session.listQueuedMessages()).toEqual([
    { id: "q1", text: "later", next: true, model: paid },
  ]);
  expect((await edit("q1", { model: paid })).status).toBe(409);
  expect((await post("/queued/mode", { id: "q1", mode: "steer" })).data).toMatchObject({
    changed: false,
  });
  await drain();
  expect(ctx.queuedModelAvailable).not.toHaveBeenCalled();
  expect(session.getState().model).toBe(original);
  ctx.running = false;
  await drain();
  expect(ctx.queuedModelAvailable).toHaveBeenCalledWith(paid, true);
  expect(turns).toEqual([["later", paid]]);
  expect(session.getState().model).toBe(original);
  expect((await send(true)).status).toBe(409);
});

it("keeps FIFO and attachment identity on pause, reconnect, text edit and retry", async () => {
  const { ctx, routes, post, edit, turns, media, drain } = harness();
  const file = { kind: "file", name: "note.txt", mediaType: "text/plain", data: "YWJj" };
  const meta = { sendNext: { model: other } };
  await Promise.all([
    post("/prompt", { text: "first", attachments: [file], meta }),
    post("/prompt", { text: "second", meta }),
  ]);
  session.queueMessage("third", [], { next: true });
  const attachment = session.peekNextQueuedMessage()?.attachments[0];
  expect(attachment).toMatchObject(file);
  expect((await edit("q1", { text: "edited" })).status).toBe(200);
  ctx.running = false;
  ctx.queuedModelAvailable.mockResolvedValueOnce(false);
  await drain();
  await drain();
  expect(turns).toEqual([]);
  expect(ctx.queuedModelAvailable).toHaveBeenCalledTimes(1);
  expect(hasPendingInput(session)).toBe(true);
  expect(resumeExtras(routes).queued.messages).toEqual([
    {
      id: "q1",
      text: "edited",
      model: other,
      next: true,
      modelError: expect.any(String),
      attachments: [{ kind: "file", name: file.name }],
    },
    { id: "q2", text: "second", model: other, next: true },
    { id: "q3", text: "third", next: true },
  ]);
  expect((await post("/prompt", { text: "skip ahead" })).status).toBe(409);
  await edit("q1", {});
  await vi.waitFor(() => expect(ctx.drainingStrandedQueue).toBe(false));
  expect(ctx.broadcastError).not.toHaveBeenCalled();
  expect(turns).toEqual([
    ["edited", other],
    ["second", other],
    ["third", original],
  ]);
  expect(media.mock.calls[0]?.[1][0]).toBe(attachment);
  expect(session.getQueuedCount()).toBe(0);
});

it("discards stale validation after cancellation, then revalidates a reselected head", async () => {
  const { ctx, post, edit, turns, drain } = harness();
  session.queueMessage("drop", [], { next: true, model: other });
  session.queueMessage("keep", [], { next: true, model: other });
  ctx.running = false;
  let release!: (ok: boolean) => void;
  ctx.queuedModelAvailable
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    )
    .mockRejectedValueOnce(new Error("private"));
  const pending = drain();
  await post("/queued/cancel", { id: "q1" });
  release(true);
  await pending;
  expect(turns).toEqual([]);
  expect(session.listQueuedMessages()[0]?.modelError).not.toContain("private");
  await edit("q2", { model: original });
  await vi.waitFor(() => expect(turns).toEqual([["keep", original]]));
  expect(ctx.queuedModelAvailable).toHaveBeenCalledTimes(3);
});

it("leaves a failed switch queued and resumes the following turn on cancellation", async () => {
  const { ctx, post, turns, drain } = harness();
  session.queueMessage("hold", [], { next: true, model: other });
  session.queueMessage("following", [], { next: true });
  ctx.running = false;
  vi.spyOn(session, "switchModel").mockRejectedValueOnce(new Error("private"));
  await drain();
  expect(turns).toEqual([]);
  expect(session.listQueuedMessages()[0]).toMatchObject({
    id: "q1",
    model: other,
    modelError: expect.stringContaining("Retry"),
  });
  await post("/queued/cancel", { id: "q1" });
  await vi.waitFor(() => expect(turns).toEqual([["following", original]]));
  expect(session.getQueuedCount()).toBe(0);
  expect(hasPendingInput(session)).toBe(false);
});

it("binds one turn to this project and rejects stale submissions before steering or Send next", async () => {
  const { routes, ctx, post, edit, turns, drain } = harness();
  const sessionsDir = path.join(home, "sessions");
  Object.assign(routes, {
    mode: "code",
    allowConversationReferences: true,
    paths: { sessionsDir },
    startGoalFromMessage: async () => {},
    awayReason: () => null,
  });
  const manager = new SessionManager(sessionsDir);
  const saved = await manager.create(home, "anthropic", original);
  const append = (id: string, parentId: string | null, content: string) =>
    manager.appendEntry(saved.path, {
      id,
      parentId,
      type: "message",
      timestamp: new Date().toISOString(),
      message: { role: "user", content },
    });
  await append("first", null, "Other details");
  await append("second", "first", "Selected decision");
  const list = await previewConversation(routes);
  if (!list || !("conversations" in list)) throw new Error("missing list");
  const source = list.conversations[0]!.source;
  const page = await previewConversation(routes, source);
  if (!page || !("selection" in page)) throw new Error("missing preview");
  expect(page.selection.text).toBe("Selected decision");
  expect(JSON.stringify(page)).not.toContain("Other details");
  expect(await previewConversation(routes, source, page.previous!)).toMatchObject({
    selection: { text: "Other details" },
  });
  const conversationReference = { source, turn: page.selection.turn };
  expect(
    await previewConversation({ ...routes, cwd: path.join(home, "elsewhere") }, source),
  ).toBeNull();
  expect(
    await previewConversation({ ...routes, allowConversationReferences: false }, source),
  ).toBeNull();
  expect(await previewConversation(routes, saved.path)).toBeNull();
  const send = (next: boolean) =>
    post("/prompt", {
      text: "question",
      meta: {
        conversationReference,
        ...(next ? { sendNext: { model: other } } : {}),
      },
    });
  await append("third", "second", "Newer details");
  expect((await send(true)).status).toBe(202);
  expect(session.listQueuedMessages()[0]?.text).toBe("question");
  await edit("q1", { text: "edited" });
  ctx.running = false;
  await drain();
  expect(turns[0]?.[0]).toContain("Selected decision");
  expect(turns[0]?.[0]).not.toMatch(/Other details|Newer details/);
  ctx.running = true;
  expect((await send(true)).status).toBe(202);
  expect(resumeExtras(routes).queued.messages[0]?.attachments).toEqual([
    { kind: "file", name: "Conversation: Selected decision" },
  ]);
  Object.assign(routes, { stopFixAll: vi.fn() });
  Object.assign(ctx.runLifecycle, { cancel: async () => ({ status: "idle" }) });
  const stopped = await stopActiveRun(routes, "button");
  expect(stopped.drained).toBe("question");
  expect(stopped.draft?.conversationTurns).toEqual([page.selection]);
  ctx.running = false;
  const before = await fs.readFile(saved.path, "utf8");
  await fs.writeFile(saved.path, before.replace("Selected decision", "Replaced decision"));
  expect((await send(false)).status).toBe(409);
  ctx.running = true;
  expect((await send(true)).status).toBe(409);
  expect((await send(false)).status).toBe(409);
  expect(session.getQueuedCount()).toBe(0);
  expect(ctx.asks.cancelAll).not.toHaveBeenCalled();
});
