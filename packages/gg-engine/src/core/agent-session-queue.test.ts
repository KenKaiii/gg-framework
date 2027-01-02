/**
 * Queue semantics the sidecar's stranded-queue drain depends on: a message
 * queued while autopilot reviews (no run in flight) must come back OUT of the
 * queue intact — text AND attachments — in FIFO order, exactly once.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as GgAgentModule from "@kenkaiiii/gg-agent";
import type * as McpModule from "./mcp/index.js";
import { createUpdateProgressTool } from "../tools/update-progress.js";
import { useFakeHome } from "../test-support/fake-home.js";

const agentLoopMock = vi.hoisted(() => vi.fn());

vi.mock("@kenkaiiii/gg-agent", async () => {
  const actual = await vi.importActual<typeof GgAgentModule>("@kenkaiiii/gg-agent");
  return {
    ...actual,
    agentLoop: agentLoopMock,
  };
});

vi.mock("./mcp/index.js", async () => {
  const actual = await vi.importActual<typeof McpModule>("./mcp/index.js");
  return {
    ...actual,
    MCPClientManager: vi.fn(function MCPClientManagerMock() {
      return {
        connectAll: vi.fn(async () => []),
        dispose: vi.fn(async () => {}),
      };
    }),
  };
});

let restoreHome: (() => void) | undefined;
let tmpHome: string;
let tmpProject: string;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "agent-session-queue-home-"));
  tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), "agent-session-queue-project-"));
  restoreHome = useFakeHome(tmpHome);
  agentLoopMock.mockReset();
  await fs.mkdir(path.join(tmpHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tmpHome, ".gg", "auth.json"),
    JSON.stringify({
      anthropic: {
        accessToken: "test-access-token",
        refreshToken: "test-refresh-token",
        expiresAt: Date.now() + 3_600_000,
      },
    }),
    "utf-8",
  );
});

afterEach(async () => {
  restoreHome?.();
  await fs.rm(tmpHome, { recursive: true, force: true });
  await fs.rm(tmpProject, { recursive: true, force: true });
  vi.clearAllMocks();
});

async function makeSession(progress = false) {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-test",
    cwd: tmpProject,
    systemPrompt: "test system prompt",
    additionalTools: progress ? [createUpdateProgressTool(() => {})] : [],
    transient: true,
  });
  await session.initialize();
  return session;
}

it.each([true, false])(
  "nudges only a live progress tool at a continuing boundary (enabled: %s)",
  async (enabled) => {
    const session = await makeSession(enabled);
    session.setTldr(true);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    agentLoopMock.mockImplementation(async function* (
      _messages: unknown[],
      opts: GgAgentModule.AgentOptions,
    ) {
      const poll = async (atStop = false) => (await opts.getSteeringMessages?.({ atStop })) ?? [];
      const start = Date.now();
      yield { type: "tool_call_start", name: "read", toolCallId: "a", args: {} };
      clock.mockReturnValue(start + 29_999);
      expect(await poll()).toEqual([]);
      clock.mockReturnValue(start + 30_000);
      expect(await poll(true)).toEqual([]);
      const reminder = await poll();
      expect(reminder).toHaveLength(enabled ? 1 : 0);
      if (enabled) {
        expect(reminder[0]).toMatchObject({
          content: expect.stringMatching(/update_progress.*TLDR mode is on/),
          provenance: { visibility: "hidden" },
        });
        expect(await poll()).toEqual([]);
        clock.mockReturnValue(start + 60_000);
        yield {
          type: "tool_call_start",
          name: "update_progress",
          toolCallId: "b",
          args: { now: "Checking" },
        };
        yield {
          type: "tool_call_end",
          toolCallId: "b",
          isError: false,
          result: "Status updated.",
          durationMs: 1,
        };
        clock.mockReturnValue(start + 119_999);
        expect(await poll()).toEqual([]);
        clock.mockReturnValue(start + 120_000);
        expect(await poll()).toHaveLength(1);
      }
      yield { type: "agent_done" };
    });
    try {
      await session.prompt("start");
    } finally {
      clock.mockRestore();
      await session.dispose();
    }
  },
);

describe("AgentSession queue — takeNextQueuedMessage", () => {
  it("carries media through queue and delivery snapshots, without sending bytes on every update", async () => {
    const session = await makeSession();
    const image = {
      kind: "image" as const,
      name: "x.png",
      mediaType: "image/png",
      data: "AAAA",
      path: "/x.png",
    };
    const file = {
      kind: "file" as const,
      name: "notes.txt",
      mediaType: "text/plain",
      data: "YQ==",
      path: "/notes.txt",
    };
    agentLoopMock.mockImplementation(async function* (
      messages: unknown[],
      opts: { getSteeringMessages: () => Array<{ content: unknown }> | null },
    ) {
      session.queueMessage("reference", [image, file]);
      const [entry] = session.listQueuedMessages();
      expect(entry).toEqual({ id: expect.any(String), text: "reference" });
      const row = {
        ...entry,
        images: ["data:image/png;base64,AAAA"],
        attachments: [{ kind: "file", name: "notes.txt" }],
      };
      expect(session.listQueuedMessages(true)).toEqual([row]);
      const [taken] = opts.getSteeringMessages()!;
      expect(session.listQueuedMessages(true)).toEqual([{ ...row, delivering: true }]);
      messages.push(taken);
      yield { type: "steering_message", content: taken!.content };
      expect(session.listQueuedMessages(true)).toEqual([]);
      yield { type: "agent_done" };
    });
    try {
      await session.prompt("start");
    } finally {
      await session.dispose();
    }
  });

  it("returns queued messages FIFO with attachments preserved, then null", async () => {
    const session = await makeSession();
    try {
      const att = {
        kind: "image" as const,
        name: "x.png",
        mediaType: "image/png",
        data: "AAAA",
        path: "/x.png",
      };
      expect(session.queueMessage("first")).toBe(1);
      expect(session.queueMessage("second", [att])).toBe(2);
      expect(session.getQueuedCount()).toBe(2);

      const a = session.takeNextQueuedMessage();
      expect(a).toEqual({ text: "first", attachments: [] });
      const b = session.takeNextQueuedMessage();
      expect(b?.text).toBe("second");
      expect(b?.attachments).toEqual([att]);

      expect(session.getQueuedCount()).toBe(0);
      expect(session.takeNextQueuedMessage()).toBeNull();
    } finally {
      await session.dispose();
    }
  }, 15_000);

  it("take and drain never double-deliver the same message", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("only one");
      expect(session.takeNextQueuedMessage()?.text).toBe("only one");
      // Already taken — a subsequent cancel-path drain finds nothing.
      expect(session.drainQueue()).toBe("");
      expect(session.getQueuedCount()).toBe(0);
    } finally {
      await session.dispose();
    }
  });

  it("hands Stop the attachments and ids of both held and image-only messages once", async () => {
    const session = await makeSession();
    const image = {
      kind: "image" as const,
      name: "look.png",
      mediaType: "image/png",
      data: "AAAA",
    };
    try {
      session.queueMessage("later", [image], { next: true });
      session.queueMessage("", [image]);
      const [a, b] = session.listQueuedMessages();
      const collect = vi.fn();
      expect(session.drainQueue(collect)).toBe("later");
      expect(session.drainQueue(collect)).toBe("");
      expect(collect.mock.calls).toEqual([
        [a!.id, [image]],
        [b!.id, [image]],
      ]);
    } finally {
      await session.dispose();
    }
  });

  it("drainQueue still returns merged text for the cancel path", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("alpha");
      session.queueMessage("beta");
      expect(session.drainQueue()).toBe("alpha\n\nbeta");
      expect(session.takeNextQueuedMessage()).toBeNull();
    } finally {
      await session.dispose();
    }
  });
});

describe("AgentSession queue — per-message cancellation", () => {
  it("lists pending messages with stable ids", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("first");
      session.queueMessage("second");
      const listed = session.listQueuedMessages();
      expect(listed.map((m) => m.text)).toEqual(["first", "second"]);
      // Ids must be distinct and stable across reads, since the client holds
      // them between rendering a cancel affordance and the click arriving.
      expect(new Set(listed.map((m) => m.id)).size).toBe(2);
      expect(session.listQueuedMessages().map((m) => m.id)).toEqual(listed.map((m) => m.id));
    } finally {
      await session.dispose();
    }
  });

  it("cancels one message by id and leaves the rest in order", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("first");
      session.queueMessage("second");
      session.queueMessage("third");
      const [, middle] = session.listQueuedMessages();

      expect(session.cancelQueuedMessage(middle!.id)).toBe(true);
      expect(session.listQueuedMessages().map((m) => m.text)).toEqual(["first", "third"]);
      expect(session.getQueuedCount()).toBe(2);
    } finally {
      await session.dispose();
    }
  });

  it("reports false for an id that already drained, rather than throwing", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("first");
      const [only] = session.listQueuedMessages();
      session.takeNextQueuedMessage();

      // The normal race: the agent consumed it between render and click.
      expect(session.cancelQueuedMessage(only!.id)).toBe(false);
      expect(session.getQueuedCount()).toBe(0);
    } finally {
      await session.dispose();
    }
  });

  it("does not reuse ids after a cancel, so a stale click cannot hit a new message", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("first");
      const [first] = session.listQueuedMessages();
      session.cancelQueuedMessage(first!.id);
      session.queueMessage("second");

      const [second] = session.listQueuedMessages();
      expect(second!.id).not.toBe(first!.id);
      // A late click carrying the old id must be a no-op, not a cancel of the
      // message that happens to occupy the same position now.
      expect(session.cancelQueuedMessage(first!.id)).toBe(false);
      expect(session.listQueuedMessages().map((m) => m.text)).toEqual(["second"]);
    } finally {
      await session.dispose();
    }
  });
});

describe("AgentSession queue — delivery", () => {
  it("keeps a taken message listed as queued until it lands in the transcript", async () => {
    // Regression: Claude Code takes queued messages at once but reads them at
    // its next turn. Announcing the drain on take made the "queued" look vanish
    // the instant a message was sent.
    const { AgentSession } = await import("./agent-session.js");
    const session = new AgentSession({
      provider: "anthropic",
      model: "claude-test",
      cwd: tmpProject,
      systemPrompt: "test system prompt",
      transient: true,
    });
    await session.initialize();
    const drains: number[] = [];
    session.eventBus.on("queue_drained", (d) => drains.push(d.count));
    const seen: Array<{ list: unknown; cancelled: boolean; drains: number }> = [];
    agentLoopMock.mockImplementation(async function* (
      messages: unknown[],
      opts: { getSteeringMessages: () => Array<{ content: unknown }> | null },
    ) {
      session.queueMessage("also check the logs");
      const [taken] = opts.getSteeringMessages() ?? [];
      const id = session.listQueuedMessages()[0]?.id ?? "";
      seen.push({
        list: session.listQueuedMessages(),
        cancelled: session.cancelQueuedMessage(id),
        drains: drains.length,
      });
      messages.push(taken);
      yield { type: "steering_message", content: taken!.content };
      seen.push({ list: session.listQueuedMessages(), cancelled: false, drains: drains.length });
      messages.push({ role: "assistant", content: "done" });
      yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
    });
    try {
      await session.prompt("start");
      expect(seen[0]).toEqual({
        list: [{ id: expect.any(String), text: "also check the logs", delivering: true }],
        cancelled: false,
        drains: 0,
      });
      expect(seen[1]).toEqual({ list: [], cancelled: false, drains: 1 });
      expect(drains).toEqual([0]);
    } finally {
      await session.dispose();
    }
  }, 15_000);
});

describe("AgentSession queue — next-turn mode", () => {
  it("steers only steer entries mid-run and keeps held ones queued", async () => {
    const session = await makeSession();
    const seen: { steered: unknown[]; list: unknown; wakes: number }[] = [];
    agentLoopMock.mockImplementation(async function* (
      messages: unknown[],
      opts: {
        getSteeringMessages: () => Array<{ content: unknown }> | null;
        onSteeringAvailable: (listener: () => void) => () => void;
      },
    ) {
      let wakes = 0;
      const off = opts.onSteeringAvailable(() => (wakes += 1));
      session.queueMessage("later please", [], { next: true });
      session.queueMessage("now please");
      const steered = opts.getSteeringMessages() ?? [];
      seen.push({ steered, list: session.listQueuedMessages(), wakes });
      off();
      messages.push({ role: "assistant", content: "done" });
      yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
    });
    try {
      await session.prompt("start");
      expect(seen[0]!.steered).toHaveLength(1);
      expect(JSON.stringify(seen[0]!.steered)).toContain("now please");
      expect(seen[0]!.wakes).toBe(1);
      expect(seen[0]!.list).toEqual([
        { id: expect.any(String), text: "now please", delivering: true },
        { id: expect.any(String), text: "later please", next: true },
      ]);
      expect(session.takeNextQueuedMessage()?.text).toBe("later please");
    } finally {
      await session.dispose();
    }
  }, 15_000);

  it("switches modes, moves to the front, and refuses gone entries", async () => {
    const session = await makeSession();
    try {
      session.queueMessage("one");
      session.queueMessage("two");
      const [a, b] = session.listQueuedMessages();
      expect(session.setQueuedMessageMode(b!.id, "next", { front: true })).toBe(true);
      expect(session.listQueuedMessages()).toEqual([
        { id: b!.id, text: "two", next: true },
        { id: a!.id, text: "one" },
      ]);
      expect(session.setQueuedMessageMode(b!.id, "steer")).toBe(true);
      expect(session.listQueuedMessages()[0]).toEqual({ id: b!.id, text: "two" });
      session.cancelQueuedMessage(a!.id);
      expect(session.setQueuedMessageMode(a!.id, "next")).toBe(false);
      // A normal Stop still drains held messages back to the draft.
      session.setQueuedMessageMode(b!.id, "next");
      expect(session.drainQueue()).toBe("two");
    } finally {
      await session.dispose();
    }
  }, 15_000);
});

describe("PR answers in the queue", () => {
  const prAnswer = { url: "https://github.com/acme/app/pull/9", answer: "ship" as const };
  const text = "Ship it: merge acme/app#9.";

  it("anchors the hint to delivered steering, not an identical typed message or hidden context", async () => {
    const session = await makeSession();
    const onDispatch = vi.fn();
    agentLoopMock.mockImplementation(async function* (
      messages: unknown[],
      opts: GgAgentModule.AgentOptions,
    ) {
      session.queueMessage(text);
      session.queueMessage(text, [], { prAnswer, onDispatch });
      expect(session.listQueuedMessages()[1]?.prAnswer).toEqual(prAnswer);
      session.addUserShellContext("one", "output");
      const batch = (await opts.getSteeringMessages?.()) ?? [];
      expect(session.listQueuedMessages()[1]?.prAnswer).toEqual(prAnswer);
      for (const message of batch) {
        yield { type: "steering_message", content: message.content };
        messages.push(message);
      }
      yield { type: "checkpoint" };
      messages.push({ role: "assistant", content: "done" });
      yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
    });
    try {
      await session.prompt("start");
      expect(onDispatch).toHaveBeenCalledOnce();
      const transcript = session.getMessages().filter((m) => m.role !== "system");
      expect(transcript.at(-2)?.content).toContain(text);
      expect(transcript.at(-3)?.content).toContain(text);
      expect(session.getAppMarkers().filter((m) => m.kind === "user_hint")).toEqual([
        expect.objectContaining({ afterMessageCount: transcript.length - 1, data: { prAnswer } }),
      ]);
    } finally {
      await session.dispose();
    }
  });

  it("doesn't act on cancelled answers and keeps held answers for their own turn", async () => {
    const session = await makeSession();
    const onDispatch = vi.fn();
    agentLoopMock.mockImplementation(async function* () {
      yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
    });
    try {
      session.queueMessage(text, [], { prAnswer, onDispatch });
      session.cancelQueuedMessage(session.listQueuedMessages()[0]!.id);
      session.queueMessage(text, [], { prAnswer, onDispatch, next: true });
      expect(onDispatch).not.toHaveBeenCalled();
      const next = session.takeNextQueuedMessage()!;
      expect(next.prAnswer).toEqual(prAnswer);
      expect(onDispatch).toHaveBeenCalledOnce();
      session.addUserShellContext("one", "output");
      await session.prompt(next.text, undefined, { userHint: { prAnswer: next.prAnswer } });
      const transcript = session.getMessages().filter((m) => m.role !== "system");
      expect(transcript.at(-1)?.content).toBe(text);
      expect(session.getAppMarkers().filter((m) => m.kind === "user_hint")).toEqual([
        expect.objectContaining({ afterMessageCount: transcript.length, data: { prAnswer } }),
      ]);
    } finally {
      await session.dispose();
    }
  });
});

it("never preempts for a model-bound Send next and rejects stale dequeue after an edit", async () => {
  const session = await makeSession();
  const model = "claude-fable-5-2-fast";
  const wake = vi.fn();
  agentLoopMock.mockImplementation(async function* (
    messages: unknown[],
    opts: {
      getSteeringMessages: () => unknown[] | null;
      onSteeringAvailable: (listener: () => void) => () => void;
    },
  ) {
    const off = opts.onSteeringAvailable(wake);
    expect(() => session.queueMessage("bad", [], { model })).toThrow();
    expect(() => session.queueMessage("bad", [], { model, next: true })).toThrow();
    session.queueMessage("later", [], { next: true, model, confirmPaid: true });
    const head = session.peekNextQueuedMessage()!;
    expect(session.setQueuedMessageMode(head.id, "steer")).toBe(false);
    expect(session.setQueuedMessageMode(head.id, "next", { front: true })).toBe(false);
    expect(session.takeNextQueuedMessage()).toBeNull();
    expect(session.setQueuedMessageMode(head.id, "next", { edit: { text: "edited" } })).toBe(true);
    expect(session.takeNextQueuedMessage(head)).toBeNull();
    expect(session.pauseQueuedMessage(head, "stale")).toBe(false);
    expect(opts.getSteeringMessages() ?? []).toEqual([]);
    off();
    messages.push({ role: "assistant", content: "done" });
    yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
  });
  try {
    await session.prompt("start");
    expect(wake).not.toHaveBeenCalled();
    expect(session.listQueuedMessages()).toEqual([{ id: "q1", text: "edited", model, next: true }]);
    expect(session.drainQueue()).toBe("edited");
  } finally {
    await session.dispose();
  }
}, 15_000);
