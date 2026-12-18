import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type * as GgAgentModule from "@kenkaiiii/gg-agent";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import { useFakeHome } from "../test-support/fake-home.js";
import { MCPClientManager, type MCPConnectResult } from "./mcp/index.js";

vi.mock("@kenkaiiii/gg-agent", async (importActual) => ({
  ...(await importActual<typeof GgAgentModule>()),
  agentLoop: vi.fn(() => (async function* emptyLoop() {})()),
}));

const config = { name: "blockbench", url: "http://localhost:1234/mcp" };
const offline: MCPConnectResult = { name: config.name, ok: false, tools: [], toolCount: 0 };
const echo = {
  name: "mcp__blockbench__echo",
  description: "Echo text",
  parameters: z.object({}),
  execute: async () => "online",
};
const online = { name: config.name, ok: true, tools: [echo], toolCount: 1 };
let home: string;
let restoreHome: () => void;

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-retry-"));
  restoreHome = useFakeHome(home);
  await fs.mkdir(path.join(home, ".gg"));
  await fs.mkdir(path.join(home, "project"));
  await fs.writeFile(
    path.join(home, ".gg", "auth.json"),
    JSON.stringify({
      anthropic: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3_600_000 },
    }),
  );
  await fs.writeFile(
    path.join(home, ".gg", "mcp.json"),
    JSON.stringify({ mcpServers: { blockbench: { url: config.url } } }),
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  restoreHome();
  await fs.rm(home, { recursive: true, force: true });
});

async function makeSession() {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-test",
    cwd: path.join(home, "project"),
    transient: true,
    projectCustomization: false,
    loadExtensions: false,
    orchestrationPrompt: false,
    selfCorrectionHooks: false,
  });
  await session.initialize();
  return session;
}

describe("MCP reconnect in an open session", () => {
  it("recovers on the next prompt without config edits, then leaves the healthy connection alone", async () => {
    const connect = vi
      .spyOn(MCPClientManager.prototype, "connectAllDetailed")
      .mockResolvedValueOnce([offline])
      .mockResolvedValue([online]);
    const session = await makeSession();
    try {
      const prefix = session.getMessages()[0]?.content;
      await session.prompt("try blockbench again");
      expect(session.getMessages()[0]?.content).toEqual(prefix);
      expect(
        session.getMessages().some((m) => String(m.content).includes('"blockbench" reconnected')),
      ).toBe(true);
      const { tools } = session as unknown as { tools: AgentTool[] };
      const ctx = { signal: new AbortController().signal, toolCallId: "t" };
      await tools.find((t) => t.name === "tool_search")!.execute({ query: "blockbench" }, ctx);
      expect(await tools.find((t) => t.name === echo.name)!.execute({}, ctx)).toBe("online");
      await session.prompt("still here");
      expect(await session.retryMcpServer(config)).toBeNull();
      expect(connect).toHaveBeenCalledTimes(2);

      vi.spyOn(MCPClientManager.prototype, "hasLostConnection").mockReturnValue(true);
      await session.prompt("after a disconnect");
      expect(connect).toHaveBeenCalledTimes(3);
      await tools.find((t) => t.name === "tool_search")!.execute({ query: "blockbench" }, ctx);
      expect(tools.filter((t) => t.name === echo.name)).toHaveLength(1);
    } finally {
      await session.dispose();
    }
  });

  it("throttles repeated failures but shares one immediate retry on a successful Settings probe", async () => {
    const connect = vi
      .spyOn(MCPClientManager.prototype, "connectAllDetailed")
      .mockResolvedValue([offline]);
    const session = await makeSession();
    try {
      await session.prompt("still down");
      await session.prompt("not yet");
      expect(connect).toHaveBeenCalledTimes(2);
      connect.mockResolvedValue([online]);
      expect(await session.retryMcpServer({ ...config, url: "http://localhost:4321" })).toBeNull();
      const changes = await Promise.all([
        session.retryMcpServer(config),
        session.retryMcpServer(config),
      ]);
      expect(changes.every((change) => change?.connected)).toBe(true);
      expect(connect).toHaveBeenCalledTimes(3);
    } finally {
      await session.dispose();
    }
  });

  it("lets a prompt proceed while a slow retry finishes in the background", async () => {
    let finish!: (value: MCPConnectResult[]) => void;
    const pending = new Promise<MCPConnectResult[]>((resolve) => {
      finish = resolve;
    });
    const connect = vi
      .spyOn(MCPClientManager.prototype, "connectAllDetailed")
      .mockResolvedValueOnce([offline])
      .mockReturnValue(pending);
    const session = await makeSession();
    try {
      await session.prompt("keep working");
      expect(connect).toHaveBeenCalledTimes(2);
      const refresh = session.retryMcpServer(config);
      finish([online]);
      expect(await refresh).toMatchObject({ connected: true });
      expect(connect).toHaveBeenCalledTimes(2);
    } finally {
      finish([]);
      await session.dispose();
    }
  });

  it("joins an in-progress reconnect and retires stale tools even when it fails", async () => {
    let finish!: (value: MCPConnectResult[]) => void;
    const pending = new Promise<MCPConnectResult[]>((resolve) => {
      finish = resolve;
    });
    const connect = vi
      .spyOn(MCPClientManager.prototype, "connectAllDetailed")
      .mockResolvedValueOnce([online])
      .mockReturnValue(pending);
    const session = await makeSession();
    try {
      const lost = vi.spyOn(MCPClientManager.prototype, "hasLostConnection").mockReturnValue(true);
      await session.prompt("reconnect");
      lost.mockReturnValue(false);
      expect(session.needsMcpRetry(config.name)).toBe(true);
      const refresh = session.retryMcpServer(config);
      finish([offline]);
      expect(await refresh).toMatchObject({ connected: false });
      expect(connect).toHaveBeenCalledTimes(2);
      const { tools } = session as unknown as { tools: AgentTool[] };
      const ctx = { signal: new AbortController().signal, toolCallId: "t" };
      const found = await tools
        .find((t) => t.name === "tool_search")!
        .execute({ query: "blockbench" }, ctx);
      expect(JSON.stringify(found)).not.toContain(echo.name);
      expect(tools.some((t) => t.name === echo.name)).toBe(false);
    } finally {
      finish([]);
      await session.dispose();
    }
  });

  it("does not retry a login prompt automatically or revive a removed server", async () => {
    const connect = vi
      .spyOn(MCPClientManager.prototype, "connectAllDetailed")
      .mockResolvedValue([{ ...offline, requiresAuth: true }]);
    const session = await makeSession();
    try {
      await session.prompt("hi");
      await fs.writeFile(path.join(home, ".gg", "mcp.json"), "{}");
      await session.prompt("removed");
      expect(await session.retryMcpServer(config)).toBeNull();
      expect(connect).toHaveBeenCalledTimes(1);
    } finally {
      await session.dispose();
    }
  });
});
