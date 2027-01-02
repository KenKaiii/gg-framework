import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { AgentOptions } from "@kenkaiiii/gg-agent";
import type { ProviderConnection } from "@kenkaiiii/gg-ai";
import { useFakeHome } from "../test-support/fake-home.js";

const agentLoop = vi.hoisted(() => vi.fn());
vi.mock("@kenkaiiii/gg-agent", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  agentLoop,
}));
vi.mock("./mcp/index.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  MCPClientManager: class {
    async connectAll() {
      return [];
    }
    async dispose() {}
  },
}));

it("keeps the recovered pool for the chat, releasing it on new chat and dispose", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-connection-"));
  const restore = useFakeHome(home);
  const connections: ProviderConnection[] = [];
  agentLoop.mockImplementation(async function* (messages: unknown[], options: AgentOptions) {
    const connection = options.providerConnection!;
    connections.push(connection);
    messages.push({ role: "assistant", content: "done" });
    yield { type: "agent_done", totalTurns: 1, totalUsage: { inputTokens: 0, outputTokens: 0 } };
  });
  try {
    await fs.mkdir(path.join(home, ".gg"));
    await fs.writeFile(
      path.join(home, ".gg", "auth.json"),
      JSON.stringify({
        openai: { accessToken: "test", refreshToken: "", expiresAt: Date.now() + 3_600_000 },
      }),
    );
    const { AgentSession } = await import("./agent-session.js");
    const session = new AgentSession({
      provider: "openai",
      model: "gpt-6.3-astra",
      cwd: home,
      transient: true,
      projectCustomization: false,
      loadExtensions: false,
      orchestrationPrompt: false,
      selfCorrectionHooks: false,
    });
    let poolDuringCompaction: typeof globalThis.fetch | undefined;
    try {
      await session.initialize();
      await session.prompt("first");
      connections[0]!.renew();
      const recovered = connections[0]!.fetch;
      expect(recovered).toBeTypeOf("function");
      await session.prompt("continue");
      expect(connections[1]!.fetch).toBe(recovered);
      await session.newSession();
      expect(connections[0]!.fetch).toBeUndefined();
      await session.prompt("fresh");
      expect(connections[2]).not.toBe(connections[0]);
      expect(connections[2]!.fetch).toBeUndefined();
      connections[2]!.renew();
      expect(connections[2]!.fetch).toBeTypeOf("function");
      const internals = session as unknown as { postTurnCompaction: Promise<void> };
      internals.postTurnCompaction = Promise.resolve().then(() => {
        poolDuringCompaction = connections[2]!.fetch;
      });
    } finally {
      await session.dispose();
    }
    expect(poolDuringCompaction).toBeTypeOf("function");
    expect(connections[2]!.fetch).toBeUndefined();
  } finally {
    restore();
    await fs.rm(home, { recursive: true, force: true });
  }
}, 20_000);
