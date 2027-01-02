import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { useFakeHome } from "../test-support/fake-home.js";
import type * as Agent from "@kenkaiiii/gg-agent";
import type { AgentOptions } from "@kenkaiiii/gg-agent";
const loop = vi.hoisted(() => vi.fn());
vi.mock("@kenkaiiii/gg-agent", async (importOriginal) => ({
  ...(await importOriginal<typeof Agent>()),
  agentLoop: loop,
}));
it("enforces the same reader tools on a fresh and reopened conversation", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-issue-"));
  const restore = useFakeHome(home);
  try {
    const { AgentSession } = await import("./agent-session.js");
    const cwd = path.join(home, "project");
    await fs.mkdir(cwd);
    await fs.mkdir(path.join(home, ".gg"), { recursive: true });
    await fs.writeFile(
      path.join(home, ".gg", "auth.json"),
      JSON.stringify({
        anthropic: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3600000 },
      }),
    );
    const options = {
      provider: "anthropic" as const,
      model: "claude-test",
      systemPrompt: "test",
      cwd,
      investigationId: "github-issue-test",
    };
    loop.mockImplementation(async function* (_messages: unknown[], opts: AgentOptions) {
      expect(opts.tools?.map((tool) => tool.name).sort()).toEqual(["find", "grep", "ls", "read"]);
      yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
    });
    let sessionId: string | undefined;
    for (let i = 0; i < 2; i++) {
      const session = new AgentSession({ ...options, sessionId });
      try {
        await session.initialize();
        expect(session.getState().conversationId).toBe(options.investigationId);
        sessionId = session.getState().sessionPath;
        expect(() => session.queueMessage("do work")).toThrow(/Read-only/);
        await expect(session.prompt("/clear")).rejects.toThrow(/Read-only/);
        await session.prompt("inspect web_search");
        expect(session.listSubAgents()).toEqual([]);
      } finally {
        await session.dispose();
      }
    }
    expect(loop).toHaveBeenCalledTimes(2);
    const unsafe = new AgentSession({
      ...options,
      sessionId,
      investigationId: undefined,
      projectCustomization: false,
      loadExtensions: false,
      allowedTools: [],
    });
    try {
      await expect(unsafe.initialize()).rejects.toThrow(/read-only investigation/);
    } finally {
      await unsafe.dispose();
    }
  } finally {
    restore();
  }
});
