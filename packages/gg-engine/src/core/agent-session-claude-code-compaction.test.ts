import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@kenkaiiii/gg-ai";
import type * as CompactorModule from "./compaction/compactor.js";
import type * as CompleteModule from "./claude-code/complete.js";
import type * as LiveSessionModule from "./claude-code/live-session.js";
import { useFakeHome } from "../test-support/fake-home.js";

const shouldCompactMock = vi.hoisted(() => vi.fn());
const compactMock = vi.hoisted(() => vi.fn());
const liveRunMock = vi.hoisted(() => vi.fn());
const claudeCodeCompleteMock = vi.hoisted(() => vi.fn());

vi.mock("./compaction/compactor.js", async () => {
  const actual = await vi.importActual<typeof CompactorModule>("./compaction/compactor.js");
  return { ...actual, shouldCompact: shouldCompactMock, compact: compactMock };
});

vi.mock("./claude-code/complete.js", async () => {
  const actual = await vi.importActual<typeof CompleteModule>("./claude-code/complete.js");
  return {
    ...actual,
    claudeCodeComplete: claudeCodeCompleteMock,
    resolveClaudeCodeProcess: vi.fn(async (_auth: unknown, _provider: string, cwd: string) => ({
      executable: "/fake/claude",
      cwd,
      env: {},
    })),
  };
});

vi.mock("./claude-code/live-session.js", async (importOriginal) => {
  const actual = await importOriginal<typeof LiveSessionModule>();
  class FakeLiveSession {
    alive = true;
    busy = false;
    sessionId: string | undefined;
    run(messages: Message[]) {
      return liveRunMock(messages);
    }
    close() {
      this.alive = false;
    }
    async setEffort() {
      return true;
    }
  }
  return { ...actual, ClaudeCodeLiveSession: FakeLiveSession };
});

let restoreHome: (() => void) | undefined;
let tmpHome: string;
let tmpProject: string;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "agent-session-cc-home-"));
  tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), "agent-session-cc-project-"));
  restoreHome = useFakeHome(tmpHome);
  await fs.mkdir(path.join(tmpHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tmpHome, ".gg", "settings.json"),
    JSON.stringify({ autoCompact: true, compactThreshold: 0.1 }),
  );
  liveRunMock.mockImplementation(async function* (messages: Message[]) {
    messages.push({ role: "assistant", content: "done" });
    yield { type: "agent_done" };
  });
});

afterEach(async () => {
  restoreHome?.();
  await fs.rm(tmpHome, { recursive: true, force: true });
  await fs.rm(tmpProject, { recursive: true, force: true });
  vi.clearAllMocks();
});

async function newSession() {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-test",
    cwd: tmpProject,
    systemPrompt: "system prompt",
    transient: true,
  });
  await session.initialize();
  return session;
}

describe("AgentSession compaction on the Claude subscription route", () => {
  it("compacts with GG's policy before Claude Code runs, not Claude Code's own", async () => {
    shouldCompactMock.mockReturnValue(true);
    compactMock.mockImplementation(async () => {
      shouldCompactMock.mockReturnValue(false);
      return {
        messages: [
          { role: "system", content: "system prompt" },
          { role: "user", content: "[compacted]\n\nnext" },
        ],
        result: {
          compacted: true,
          originalCount: 6,
          newCount: 2,
          tokensBeforeEstimate: 500_000,
          tokensAfterEstimate: 2_000,
        },
      };
    });

    const session = await newSession();
    await session.prompt("next");
    await session.dispose();

    expect(compactMock).toHaveBeenCalledTimes(1);
    expect(compactMock).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ provider: "anthropic", complete: expect.any(Function) }),
    );
    expect(liveRunMock).toHaveBeenCalledWith(
      expect.arrayContaining([{ role: "user", content: "[compacted]\n\nnext" }]),
    );
  });

  it("uses the subscription limit on Haiku before and after a turn and on resume", async () => {
    const { AgentSession } = await import("./agent-session.js");
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({ "anthropic-claude-code": { via: "claude-code" } }),
    );
    await fs.writeFile(
      path.join(tmpHome, ".gg", "settings.json"),
      JSON.stringify({ compactAtTokens: 350_000 }),
    );
    const opts = {
      provider: "anthropic",
      model: "claude-haiku-5-5",
      cwd: tmpProject,
      systemPrompt: "sys",
    } as const;
    const session = new AgentSession(opts);
    let sessionId: string;
    try {
      shouldCompactMock.mockReturnValue(false);
      await session.initialize();
      await session.prompt("hello");
      sessionId = session.getState().sessionPath;
      expect(shouldCompactMock.mock.calls.map((call) => call[4])).toEqual([350_000, 350_000]);
    } finally {
      await session.dispose();
    }
    const resumed = new AgentSession({ ...opts, sessionId });
    try {
      shouldCompactMock.mockReturnValue(true);
      compactMock.mockImplementation(async (messages: Message[]) => ({
        messages,
        result: { compacted: false },
      }));
      await resumed.initialize();
      expect(shouldCompactMock.mock.lastCall![4]).toBe(350_000);
      expect(compactMock).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ targetTokens: 350_000, complete: expect.any(Function) }),
      );
    } finally {
      await resumed.dispose();
    }
  });

  it("forwards the summary heartbeat to Claude Code", async () => {
    const onActivity = vi.fn();
    const signal = new AbortController().signal;
    claudeCodeCompleteMock.mockResolvedValue({
      message: { role: "assistant", content: "summary" },
      stopReason: "end_turn",
      usage: { inputTokens: 1, outputTokens: 1 },
      toolOutputs: [],
    });
    compactMock.mockImplementation(
      async (
        messages: Message[],
        options: { complete: (request: Record<string, unknown>) => Promise<unknown> },
      ) => {
        await options.complete({ model: "claude-test", messages: [], signal, onActivity });
        return {
          messages,
          result: {
            compacted: false,
            originalCount: messages.length,
            newCount: messages.length,
            tokensBeforeEstimate: 10,
            tokensAfterEstimate: 10,
          },
        };
      },
    );

    const session = await newSession();
    await session.compact();
    await session.dispose();

    expect(claudeCodeCompleteMock).toHaveBeenCalledWith(
      expect.objectContaining({ executable: "/fake/claude", model: "claude-test", onActivity }),
    );
  });

  it("compacts after the final response once the run crosses the limit", async () => {
    let overLimit = false;
    shouldCompactMock.mockImplementation(() => overLimit);
    liveRunMock.mockImplementation(async function* (messages: Message[]) {
      messages.push({ role: "assistant", content: "big answer" });
      overLimit = true;
      yield { type: "agent_done" };
    });
    compactMock.mockImplementation(async (messages: Message[]) => {
      overLimit = false;
      return {
        messages: [messages[0], { role: "user", content: "[compacted]" }],
        result: {
          compacted: true,
          originalCount: messages.length,
          newCount: 2,
          tokensBeforeEstimate: 500_000,
          tokensAfterEstimate: 2_000,
        },
      };
    });

    const session = await newSession();
    await session.prompt("do it");
    await vi.waitFor(() => expect(compactMock).toHaveBeenCalledTimes(1));
    await session.dispose();
  });

  it("counts the summary before seeding Claude Code as this run's compaction", async () => {
    let overLimit = false;
    shouldCompactMock.mockImplementation(() => overLimit);
    liveRunMock.mockImplementation(async function* (messages: Message[]) {
      messages.push({ role: "assistant", content: "big answer" });
      overLimit = true;
      yield { type: "agent_done" };
    });
    compactMock.mockImplementation(async (messages: Message[]) => ({
      messages: [messages[0], { role: "user", content: "[compacted]" }],
      result: {
        compacted: true,
        originalCount: messages.length,
        newCount: 2,
        tokensBeforeEstimate: 500_000,
        tokensAfterEstimate: 2_000,
      },
    }));

    const session = await newSession();
    // Longer than CLAUDE_CODE_SEED_CHARS with no session to resume: summarized before seeding.
    await session.prompt("x".repeat(400_001));
    await (session as unknown as { postTurnCompaction?: Promise<void> }).postTurnCompaction;
    await session.dispose();

    expect(compactMock).toHaveBeenCalledTimes(1);
  });
});
