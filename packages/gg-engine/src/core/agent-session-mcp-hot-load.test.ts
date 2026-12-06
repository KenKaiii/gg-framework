/**
 * Adding or removing an MCP server mid-session takes effect without a
 * restart: tools land in the tool_search catalog, the model is told by an
 * appended note, and the cached system prompt and tool prefix stay untouched.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as GgAgentModule from "@kenkaiiii/gg-agent";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import { useFakeHome } from "../test-support/fake-home.js";
import { removeWhenReleased } from "./lsp/test-support.js";
import type { MCPServerConfig } from "./mcp/types.js";

vi.mock("@kenkaiiii/gg-agent", async () => {
  const actual = await vi.importActual<typeof GgAgentModule>("@kenkaiiii/gg-agent");
  return { ...actual, agentLoop: vi.fn(() => (async function* emptyLoop() {})()) };
});

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "mcp",
  "__fixtures__",
  "lifecycle-mcp-server.mjs",
);

let restoreHome: (() => void) | undefined;
let tmpHome: string;
let tmpProject: string;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-hot-home-"));
  tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-hot-project-"));
  restoreHome = useFakeHome(tmpHome);
  await fs.mkdir(path.join(tmpHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tmpHome, ".gg", "auth.json"),
    JSON.stringify({
      anthropic: {
        accessToken: "test-token",
        refreshToken: "test-refresh",
        expiresAt: Date.now() + 3_600_000,
      },
    }),
  );
});

afterEach(async () => {
  restoreHome?.();
  // Windows keeps the dirs locked briefly after a disposed MCP child exits.
  await removeWhenReleased(tmpHome, { attempts: 200 });
  await removeWhenReleased(tmpProject, { attempts: 200 });
  vi.clearAllMocks();
});

interface Internals {
  getHookSteeringMessages: () => Array<{ role: string; content: unknown }> | null;
  tools: AgentTool[];
}

const life: MCPServerConfig = {
  name: "life",
  command: process.execPath,
  args: [FIXTURE],
  timeout: 10_000,
  shared: false,
};

async function makeSession(extra: Record<string, unknown> = {}) {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-test",
    cwd: tmpProject,
    transient: true,
    projectCustomization: false,
    loadExtensions: false,
    orchestrationPrompt: false,
    selfCorrectionHooks: false,
    ...extra,
  });
  await session.initialize();
  return { session, internals: session as unknown as Internals };
}

function tool(internals: Internals, name: string): AgentTool {
  const found = internals.tools.find((t) => t.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

const ctx = () => ({ signal: new AbortController().signal, toolCallId: "t" });

describe("AgentSession MCP hot-load", () => {
  it("adds a server's tools to tool_search and tells the model, append-only", async () => {
    const { session, internals } = await makeSession();
    try {
      const systemBefore = String(session.getMessages()[0]?.content ?? "");
      const toolsBefore = internals.tools.map((t) => t.name);

      const change = await session.applyMcpServerChange("life", life);
      expect(change).toMatchObject({ name: "life", connected: true, removed: false });
      expect(change!.toolCount).toBeGreaterThan(0);

      // Cached prefix untouched: same system prompt, existing tools in the same order.
      expect(String(session.getMessages()[0]?.content ?? "")).toBe(systemBefore);
      expect(internals.tools.map((t) => t.name).slice(0, toolsBefore.length)).toEqual(toolsBefore);

      const steering = internals.getHookSteeringMessages();
      expect(steering).toHaveLength(1);
      expect(String(steering![0]!.content)).toContain('MCP server "life"');
      expect(String(steering![0]!.content)).toContain("mcp__life__echo");
      expect(internals.getHookSteeringMessages()).toBeNull();

      // The agent can find and call it.
      const found = await tool(internals, "tool_search").execute({ query: "echo text" }, ctx());
      expect(JSON.stringify(found)).toContain("mcp__life__echo");
      const echoed = await tool(internals, "mcp__life__echo").execute({ text: "hello" }, ctx());
      expect(JSON.stringify(echoed)).toContain("hello");

      // Same config again: nothing to do.
      expect(await session.applyMcpServerChange("life", life)).toBeNull();
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("removes a server: promoted tools refuse calls and the model is told", async () => {
    const { session, internals } = await makeSession();
    try {
      await session.applyMcpServerChange("life", life);
      internals.getHookSteeringMessages();
      await tool(internals, "tool_search").execute({ query: "echo text" }, ctx());
      const echo = tool(internals, "mcp__life__echo");

      const change = await session.applyMcpServerChange("life", undefined);
      expect(change).toMatchObject({ name: "life", removed: true });
      await expect(echo.execute({ text: "x" }, ctx())).rejects.toThrow(/was removed/);
      const steering = internals.getHookSteeringMessages();
      expect(String(steering![0]!.content)).toContain('"life" was removed');

      const search = await tool(internals, "tool_search").execute({ query: "pid" }, ctx());
      expect(JSON.stringify(search)).not.toContain("mcp__life__pid");
      expect(await session.applyMcpServerChange("life", undefined)).toBeNull();
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("delivers the note with the next prompt when idle", async () => {
    const { session } = await makeSession();
    try {
      await session.applyMcpServerChange("life", life);
      await session.prompt("hi");
      const texts = session.getMessages().map((m) => String(m.content));
      const note = texts.findIndex((t) => t.includes("MCP update"));
      expect(note).toBeGreaterThan(0);
      expect(texts[note + 1]).toBe("hi");
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("picks up hand-edited global and project mcp.json at the next message", async () => {
    // Regression: servers written straight into mcp.json (by the user or the
    // agent) only appeared in a new window; even a new chat missed them.
    const { session, internals } = await makeSession();
    const entry = { command: process.execPath, args: [FIXTURE], timeout: 10_000 };
    const writeMcp = (file: string, servers: Record<string, unknown>) =>
      fs
        .mkdir(path.dirname(file), { recursive: true })
        .then(() => fs.writeFile(file, JSON.stringify({ mcpServers: servers })));
    const globalFile = path.join(tmpHome, ".gg", "mcp.json");
    try {
      await fs.writeFile(
        path.join(tmpHome, ".gg", "settings.json"),
        JSON.stringify({ trustedProjects: [path.resolve(tmpProject)] }),
      );
      await writeMcp(globalFile, { handg: entry });
      await writeMcp(path.join(tmpProject, ".gg", "mcp.json"), { handp: entry });
      await session.prompt("hi");

      const found = JSON.stringify(
        await tool(internals, "tool_search").execute({ query: "echo text" }, ctx()),
      );
      expect(found).toContain("mcp__handg__echo");
      expect(found).toContain("mcp__handp__echo");
      const texts = session.getMessages().map((m) => String(m.content));
      expect(texts.some((t) => t.includes('MCP server "handg"'))).toBe(true);

      await writeMcp(globalFile, {});
      await session.prompt("again");
      const removed = session.getMessages().map((m) => String(m.content));
      expect(removed.some((t) => t.includes('"handg" was removed'))).toBe(true);
      expect(removed.some((t) => t.includes('"handp" was removed'))).toBe(false);
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("never holds a message for a slow server still connecting in the background", async () => {
    // Review catch: the resync once awaited the startup connect, so the first
    // message waited out every slow server's connect timeout.
    await fs.writeFile(
      path.join(tmpHome, ".gg", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          silent: {
            command: process.execPath,
            args: ["-e", "setInterval(() => {}, 1000)"],
            timeout: 15_000,
          },
        },
      }),
    );
    const { session } = await makeSession({ backgroundMcpConnect: true });
    try {
      const started = Date.now();
      await session.prompt("hi");
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("leaves no MCP child running when disposed while its background connect is starting", async () => {
    const pidFile = path.join(tmpProject, "silent.pid");
    const script = `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`;
    await fs.writeFile(
      path.join(tmpHome, ".gg", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          silent: { command: process.execPath, args: ["-e", script], timeout: 15_000 },
        },
      }),
    );
    const { session } = await makeSession({ backgroundMcpConnect: true });
    await session.dispose();
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const pid = Number(await fs.readFile(pidFile, "utf8").catch(() => "0"));
    const alive = (): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    if (pid) expect(alive()).toBe(false);
  }, 30_000);
});
