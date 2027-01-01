import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as GgAgentModule from "@kenkaiiii/gg-agent";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import type { ProcessManager } from "./process-manager.js";
import type * as McpModule from "./mcp/index.js";
import { useFakeHome } from "../test-support/fake-home.js";
import { DEFERRED_TOOL_NAMES } from "../tools/tool-tiers.js";

vi.mock("@kenkaiiii/gg-agent", async () => {
  const actual = await vi.importActual<typeof GgAgentModule>("@kenkaiiii/gg-agent");
  return { ...actual, agentLoop: vi.fn(() => (async function* emptyLoop() {})()) };
});

vi.mock("./mcp/index.js", async () => {
  const actual = await vi.importActual<typeof McpModule>("./mcp/index.js");
  return {
    ...actual,
    MCPClientManager: vi.fn(function MCPClientManagerMock() {
      return { connectAll: vi.fn(async () => []), dispose: vi.fn(async () => {}) };
    }),
  };
});

let restoreHome: (() => void) | undefined;
let tempHome: string;
let tempProject: string;

beforeEach(async () => {
  tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "tiers-home-"));
  tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "tiers-project-"));
  restoreHome = useFakeHome(tempHome);
  await fs.mkdir(path.join(tempHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tempHome, ".gg", "auth.json"),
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
  await Promise.all([
    fs.rm(tempHome, { recursive: true, force: true }),
    fs.rm(tempProject, { recursive: true, force: true }),
  ]);
  vi.clearAllMocks();
});

async function writeSettings(settings: Record<string, unknown>): Promise<void> {
  await fs.writeFile(
    path.join(tempHome, ".gg", "settings.json"),
    JSON.stringify(settings),
    "utf-8",
  );
}

async function createSession(extra: Record<string, unknown> = {}) {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-test",
    cwd: tempProject,
    transient: true,
    projectCustomization: false,
    loadExtensions: false,
    orchestrationPrompt: false,
    selfCorrectionHooks: false,
    ...extra,
  });
  await session.initialize();
  return session;
}

/** The live tool array is private; tiering is precisely a claim about it. */
function liveToolNames(session: unknown): string[] {
  return (session as { tools: { name: string }[] }).tools.map((t) => t.name);
}

describe("AgentSession built-in tool tiering", () => {
  it("keeps deferred schemas out of the live set but names them in the prompt", async () => {
    const session = await createSession();
    try {
      const live = liveToolNames(session);
      const prompt = String(session.getMessages()[0]?.content ?? "");

      expect(live).toContain("tool_search");
      expect(prompt).toContain("On demand (call by name;");

      const deferredHere = DEFERRED_TOOL_NAMES.filter((name) => prompt.includes(`- **${name}**:`));
      expect(deferredHere.length).toBeGreaterThan(0);
      for (const name of deferredHere) {
        expect(live, `${name} should not carry a schema`).not.toContain(name);
      }
      // Core tools are unaffected.
      for (const name of ["read", "edit", "bash", "grep"]) {
        expect(live).toContain(name);
      }
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("keeps a session's chosen built-ins in the core set, in their original order", async () => {
    // GG Goals orchestrates: tools it relies on must not need a tool_search turn.
    const plain = await createSession();
    const kept = await createSession({ coreTools: ["web_fetch", "find"] });
    try {
      const before = liveToolNames(plain);
      const after = liveToolNames(kept);
      expect(before).not.toContain("web_fetch");
      expect(before).not.toContain("find");
      expect(after).toContain("web_fetch");
      expect(after).toContain("find");
      // Everything else is unchanged and keeps its relative order.
      expect(after.filter((name) => name !== "web_fetch" && name !== "find")).toEqual(before);
      // Offered once, not also as a deferred catalog entry.
      const prompt = String(kept.getMessages()[0]?.content ?? "");
      expect(prompt).not.toContain("- **web_fetch**:");
      expect(prompt).not.toContain("- **find**:");
    } finally {
      await plain.dispose();
      await kept.dispose();
    }
  }, 20_000);

  it("never creates .gg folders in a sub-agent worker's folder", async () => {
    // Regression: GG Goals' workers left empty .gg/agents, commands and
    // skills folders in the user's attached folders.
    const worker = await createSession({ projectCustomization: true, subagentWorker: true });
    try {
      await expect(fs.stat(path.join(tempProject, ".gg"))).rejects.toThrow();
    } finally {
      await worker.dispose();
    }
    const owner = await createSession({ projectCustomization: true });
    try {
      expect((await fs.stat(path.join(tempProject, ".gg", "skills"))).isDirectory()).toBe(true);
    } finally {
      await owner.dispose();
    }
  }, 20_000);

  it("offers only a fixed sub-agent team when one is given, instead of discovering agents", async () => {
    // GG Goals' workers are its own team, never GG Coder's or the user's.
    const team = [
      {
        name: "goal-builder",
        description: "Makes changes.",
        tools: ["read", "write"],
        model: "inherit",
        systemPrompt: "Build.",
        source: "bundled" as const,
      },
    ];
    const plain = await createSession({ coreTools: ["spawn_agent"], globalSubagents: true });
    const goals = await createSession({ coreTools: ["spawn_agent"], subAgents: team });
    const spawnDescription = (session: unknown): string =>
      (session as { tools: { name: string; description: string }[] }).tools.find(
        (t) => t.name === "spawn_agent",
      )?.description ?? "";
    try {
      expect(spawnDescription(goals)).toContain("- goal-builder: Makes changes.");
      expect(spawnDescription(goals)).not.toContain("- bee:");
      expect(spawnDescription(plain)).toContain("- bee:");
      expect(spawnDescription(plain)).not.toContain("goal-builder");
    } finally {
      await plain.dispose();
      await goals.dispose();
    }
  }, 20_000);

  it("leaves out a session's withheld tools entirely, keeping the rest and their tiering", async () => {
    // GG Goals never edits or runs anything: it never has those tools, so it
    // can't reach for a shell to look around.
    const plain = await createSession();
    const without = ["edit", "write", "bash", "ui_adopt"];
    const goals = await createSession({ withoutTools: without });
    try {
      const before = liveToolNames(plain);
      const after = liveToolNames(goals);
      for (const name of without) expect(after).not.toContain(name);
      expect(after).toEqual(before.filter((name) => !without.includes(name)));
      expect(after).toContain("tool_search");
      // Not offered on demand either.
      const prompt = String(goals.getMessages()[0]?.content ?? "");
      expect(prompt).not.toContain("- **ui_adopt**:");
      expect(String(plain.getMessages()[0]?.content ?? "")).toContain("- **ui_adopt**:");
    } finally {
      await plain.dispose();
      await goals.dispose();
    }
  }, 20_000);

  it("withholds built-ins only, so a host tool may take a withheld name", async () => {
    const own: AgentTool = {
      name: "send_message",
      description: "Play's own send_message",
      parameters: { type: "object", properties: {} } as never,
      execute: async () => "sent",
    };
    const session = await createSession({
      withoutTools: ["send_message"],
      additionalTools: [own],
      coreTools: ["send_message"],
    });
    try {
      const tools = (session as unknown as { tools: AgentTool[] }).tools;
      const named = tools.filter((t) => t.name === "send_message");
      expect(named).toHaveLength(1);
      expect(named[0]?.description).toBe("Play's own send_message");
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("discovers UI libraries in a normal session and executes the promoted tool offline", async () => {
    const session = await createSession();
    try {
      const prompt = String(session.getMessages()[0]?.content ?? "");
      expect(prompt).toContain("**ui_registry**");
      expect(prompt).toContain("**ui_adopt**");
      const tools = (session as unknown as { tools: AgentTool[] }).tools;
      const originalNames = tools.map((tool) => tool.name);
      const context = { signal: new AbortController().signal, toolCallId: "ui-discovery-test" };
      await tools
        .find((tool) => tool.name === "tool_search")!
        .execute({ query: "ui_registry ui_adopt Bklit Kokonut Motion" }, context);
      expect(tools.slice(0, originalNames.length).map((tool) => tool.name)).toEqual(originalNames);
      expect(tools.map((tool) => tool.name)).toContain("ui_registry");
      expect(tools.map((tool) => tool.name)).toContain("ui_adopt");
      const result = await tools
        .find((tool) => tool.name === "ui_registry")!
        .execute({ action: "motion" }, context);
      expect(JSON.parse(String(result)).kind).toBe("animation-api");
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("loads wait_agent as soon as spawn_agent succeeds, skipping the tool_search turn", async () => {
    // spawn_agent only exists when an agent is defined.
    await fs.mkdir(path.join(tempHome, ".gg", "agents"), { recursive: true });
    await fs.writeFile(
      path.join(tempHome, ".gg", "agents", "owl.md"),
      "---\nname: owl\ndescription: Read-only helper\ntools: read\n---\nYou read code.\n",
    );
    const session = await createSession({ globalSubagents: true });
    try {
      const tools = (session as unknown as { tools: AgentTool[] }).tools;
      expect(liveToolNames(session)).not.toContain("wait_agent");
      // spawn_agent is deferred too; the agent loop loads it on first call.
      expect(liveToolNames(session)).not.toContain("spawn_agent");
      const resolve = (
        session as unknown as { promoteDeferredBuiltin(name: string): AgentTool | undefined }
      ).promoteDeferredBuiltin.bind(session);
      const spawn = resolve("spawn_agent")!;
      expect(liveToolNames(session).at(-1)).toBe("spawn_agent");
      expect(tools.at(-1)).toBe(spawn);
      const context = { signal: new AbortController().signal, toolCallId: "spawn-promote-test" };
      const subAgents = (
        session as unknown as { subAgentManager: { spawn: (...a: unknown[]) => Promise<unknown> } }
      ).subAgentManager;
      const spawnSpy = vi.spyOn(subAgents, "spawn");

      // A spawn that starts nothing fails and must not change the tool list.
      spawnSpy.mockRejectedValueOnce(new Error("At most 8 agents may run at once"));
      await expect(
        spawn.execute({ tasks: [{ task_name: "x", task: "y" }] }, context),
      ).rejects.toThrow(/No agent started/);
      expect(liveToolNames(session)).not.toContain("wait_agent");

      const before = liveToolNames(session);
      spawnSpy.mockResolvedValue({ agent_id: "abcd1234", task_name: "scan", state: "running" });
      await spawn.execute({ tasks: [{ task_name: "scan", task: "look" }] }, context);

      const after = liveToolNames(session);
      // Appended once, after every existing tool, so the cached prefix holds.
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after.filter((name) => name === "wait_agent")).toEqual(["wait_agent"]);
      await spawn.execute({ tasks: [{ task_name: "scan2", task: "look" }] }, context);
      expect(liveToolNames(session)).toEqual(after);
      // The prompt index stops advertising it once it carries its own schema.
      const index = (
        session as unknown as { deferredToolNamesForPrompt(live: string[]): string[] }
      ).deferredToolNamesForPrompt(after);
      expect(index).not.toContain("wait_agent");
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("keeps a deferred built-in's full description, unlike capped MCP descriptions", async () => {
    // Regression: the browser tool's API list was cut at the MCP 1 KB cap, so the model probed for it.
    const session = await createSession();
    try {
      const resolve = (
        session as unknown as { promoteDeferredBuiltin(name: string): AgentTool | undefined }
      ).promoteDeferredBuiltin.bind(session);
      const browser = resolve("browser");
      expect(Buffer.byteLength(browser?.description ?? "")).toBeGreaterThan(1024);
      expect(browser?.description).toContain("problems()");
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("keeps proof on demand and appends it when promoted", async () => {
    const session = await createSession();
    try {
      const resolve = (
        session as unknown as { promoteDeferredBuiltin(name: string): AgentTool | undefined }
      ).promoteDeferredBuiltin.bind(session);
      const before = liveToolNames(session);
      expect(before).not.toContain("proof");
      expect(resolve("proof")?.name).toBe("proof");
      expect(liveToolNames(session)).toEqual([...before, "proof"]);
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("loads the task tools when a CI watch backgrounds without an explicit flag", async () => {
    const session = await createSession();
    try {
      const { tools, processManager } = session as unknown as {
        tools: AgentTool[];
        processManager: ProcessManager;
      };
      vi.spyOn(processManager, "start").mockResolvedValue({
        id: "ci",
        pid: 1,
        logFile: "ci.log",
        wakeArmed: false,
      });
      expect(liveToolNames(session)).not.toContain("task_output");
      const res = await tools
        .find((t) => t.name === "bash")!
        .execute(
          { command: "gh run watch 1 --exit-status" },
          { signal: new AbortController().signal, toolCallId: "ci-watch" },
        );
      expect(res).toMatchObject({ loadedTools: ["task_output", "task_send", "task_stop"] });
      expect(liveToolNames(session).slice(-3)).toEqual(["task_output", "task_send", "task_stop"]);
    } finally {
      await session.dispose();
    }
  });

  it("loads a deferred built-in called by name, and the task tools once bash backgrounds", async () => {
    const session = await createSession();
    try {
      const resolve = (
        session as unknown as { promoteDeferredBuiltin(name: string): AgentTool | undefined }
      ).promoteDeferredBuiltin.bind(session);
      const before = liveToolNames(session);
      expect(before).not.toContain("find");
      expect(before).not.toContain("task_output");

      expect(resolve("find")?.name).toBe("find");
      expect(resolve("not_a_tool")).toBeUndefined();
      expect(liveToolNames(session)).toEqual([...before, "find"]);

      const tools = (session as unknown as { tools: AgentTool[] }).tools;
      const bash = tools.find((tool) => tool.name === "bash");
      const context = { signal: new AbortController().signal, toolCallId: "bg-promote-test" };
      await bash?.execute({ command: "true" }, context);
      expect(liveToolNames(session)).not.toContain("task_output");
      const bg = await bash?.execute({ command: "true", run_in_background: true }, context);
      const id = /id="([^"]+)"/.exec(String(bg))?.[1];
      expect(liveToolNames(session).slice(-3)).toEqual(["task_output", "task_send", "task_stop"]);
      if (id) {
        const output = tools.find((tool) => tool.name === "task_output");
        await output?.execute({ id, wait_ms: 5_000 }, context);
      }
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("promotes web_search as a client tool on Anthropic, never the native server tool", async () => {
    // Native search put 11–20k tokens of result pages into the main context
    // per search (agent-race 2026-11-04); the client tool runs it as a side request.
    const session = await createSession();
    try {
      const s = session as unknown as {
        nativeWebSearchOn(): boolean;
        promoteDeferredBuiltin(name: string): AgentTool | undefined;
      };
      const prompt = String(session.getMessages()[0]?.content ?? "");
      expect(prompt).toContain("- **web_search**:");
      expect(liveToolNames(session)).not.toContain("web_search");
      expect(s.nativeWebSearchOn()).toBe(false);

      const before = liveToolNames(session);
      expect(s.promoteDeferredBuiltin("web_search")?.name).toBe("web_search");
      expect(liveToolNames(session)).toEqual([...before, "web_search"]);
      expect(s.nativeWebSearchOn()).toBe(false);
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("uses the selected ChatGPT model for an already promoted search after a switch", async () => {
    await fs.writeFile(
      path.join(tempHome, ".gg", "auth.json"),
      JSON.stringify({
        "openai-chatgpt": {
          accessToken: "plan-token",
          refreshToken: "test-refresh",
          expiresAt: Date.now() + 3_600_000,
          accountId: "user-sub",
          clientId: "oaiapp_test",
          baseUrl: "https://api.openai.com/v1",
        },
      }),
    );
    const session = await createSession({ provider: "openai", model: "gpt-6.2-sol" });
    try {
      const s = session as unknown as { promoteDeferredBuiltin(name: string): AgentTool };
      const search = s.promoteDeferredBuiltin("web_search");
      await session.switchModel("openai", "gpt-6.3-astra-fast");
      const event = {
        type: "response.completed",
        response: {
          output: [
            {
              type: "web_search_call",
              status: "completed",
              id: "ws_1",
              action: {
                type: "search",
                sources: [
                  { url: "https://example.com/docs" },
                  { url: "https://example.com/extra" },
                ],
              },
            },
          ],
          usage: { input_tokens: 20, output_tokens: 8 },
        },
      };
      const fetch = vi.fn(
        async (_url: string, _init?: RequestInit) =>
          new Response(`data: ${JSON.stringify(event)}\n\n`),
      );
      vi.stubGlobal("fetch", fetch);
      const result = await search.execute(
        {
          query: "example documentation",
          include_domains: ["Example.com"],
          time_range: "week",
          max_results: 1,
        },
        { signal: new AbortController().signal, toolCallId: "test" },
      );
      expect(fetch).toHaveBeenCalledOnce();
      const [url, init] = fetch.mock.calls[0]!;
      expect(url).toBe("https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        model: "gpt-6.3-astra",
        service_tier: "priority",
        store: false,
        stream: true,
        tools: [{ type: "web_search", filters: { allowed_domains: ["example.com"] } }],
      });
      expect(body.input).toHaveLength(1);
      expect(JSON.stringify(body.input)).toContain("past week");
      expect(result).toMatchObject({
        content: expect.stringContaining("https://example.com/docs"),
        details: { engine: "openai", model: "gpt-6.3-astra-fast", usage: { inputTokens: 20 } },
      });
      expect(JSON.stringify(result)).not.toContain("example.com/extra");
    } finally {
      vi.unstubAllGlobals();
      await session.dispose();
    }
  }, 20_000);

  it("keeps native web search on when the restored history already used it", async () => {
    // Regression: a resumed/compacted session whose history holds native
    // web_search blocks, but whose live tool list was rebuilt without the
    // promoted tool, was rejected by Anthropic (400 "server_tool_use block
    // references web_search, but web_search is not defined in tools").
    const session = await createSession();
    try {
      const s = session as unknown as { nativeWebSearchOn(): boolean; messages: unknown[] };
      expect(s.nativeWebSearchOn()).toBe(false);
      s.messages.push(
        { role: "user", content: "Does Outlook need IT approval?" },
        {
          role: "assistant",
          content: [
            {
              type: "server_tool_call",
              id: "srvtoolu_1",
              name: "web_search",
              input: { query: "entra admin consent" },
            },
            {
              type: "server_tool_result",
              toolUseId: "srvtoolu_1",
              resultType: "web_search_tool_result",
              data: { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
            },
            { type: "text", text: "Personal accounts never need IT." },
          ],
        },
      );
      expect(s.nativeWebSearchOn()).toBe(true);
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("detects native web search in raw server_tool_use history blocks", async () => {
    const { historyUsesNativeWebSearch } = await import("./agent-session.js");
    expect(
      historyUsesNativeWebSearch([
        { role: "assistant", content: [{ type: "text", text: "no search" }] },
      ] as never),
    ).toBe(false);
    expect(
      historyUsesNativeWebSearch([
        {
          role: "assistant",
          content: [{ type: "raw", data: { type: "server_tool_use", name: "web_search" } }],
        },
      ] as never),
    ).toBe(true);
  });

  it("attaches web_search up front when the human prompt asks for the web", async () => {
    const session = await createSession();
    try {
      const s = session as unknown as {
        nativeWebSearchOn(): boolean;
        attachWebSearchIfAsked(content: unknown): void;
      };
      s.attachWebSearchIfAsked("Rename circleArea and search for its callers.");
      expect(liveToolNames(session)).not.toContain("web_search");
      s.attachWebSearchIfAsked([
        { type: "text", text: "Search the web for the Node release page" },
      ]);
      s.attachWebSearchIfAsked("Search the web again");
      expect(s.nativeWebSearchOn()).toBe(false);
      expect(liveToolNames(session).filter((n) => n === "web_search")).toHaveLength(1);
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("gives untiered Anthropic sessions the client web_search, not the native tool", async () => {
    await writeSettings({ deferredBuiltinTools: false });
    const eager = await createSession();
    const allowed = await createSession({ allowedTools: ["read", "grep"] });
    try {
      for (const session of [eager, allowed]) {
        expect((session as unknown as { nativeWebSearchOn(): boolean }).nativeWebSearchOn()).toBe(
          false,
        );
      }
      expect(liveToolNames(eager)).toContain("web_search");
    } finally {
      await eager.dispose();
      await allowed.dispose();
    }
  }, 20_000);

  it("registers tool_search even with no MCP server connected", async () => {
    const session = await createSession();
    try {
      expect(liveToolNames(session).filter((n) => n === "tool_search")).toHaveLength(1);
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("appends tool_search after the core tools, never reordering them", async () => {
    const session = await createSession();
    try {
      const live = liveToolNames(session);
      expect(live.indexOf("tool_search")).toBe(live.length - 1);
      expect(live.indexOf("read")).toBeLessThan(live.indexOf("edit"));
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("gives allowedTools sessions every requested tool eagerly", async () => {
    const requested = ["read", "grep", "source_path", "browser"];
    const session = await createSession({ allowedTools: requested });
    try {
      const live = liveToolNames(session);
      for (const name of requested) expect(live, `${name} missing`).toContain(name);
      // No deferral means no catalog and no discovery tool to promote from.
      expect(live).not.toContain("tool_search");
      expect(String(session.getMessages()[0]?.content ?? "")).not.toContain("Available on demand");
    } finally {
      await session.dispose();
    }
  }, 20_000);

  it("ships every built-in eagerly when deferredBuiltinTools is off", async () => {
    await writeSettings({ deferredBuiltinTools: false });
    const session = await createSession();
    try {
      const live = liveToolNames(session);
      expect(live).toContain("source_path");
      expect(live).toContain("browser");
      expect(String(session.getMessages()[0]?.content ?? "")).not.toContain("Available on demand");
    } finally {
      await session.dispose();
    }
  }, 20_000);
});

describe("AgentSession skill refresh", () => {
  it("offers a skill added after start once a new chat begins", async () => {
    // Regression: the app reuses a window's session for each new chat, so a
    // skill added to ~/.gg/skills stayed "not found" until the app restarted.
    const session = await createSession({ projectCustomization: true });
    const skillTool = () =>
      (session as unknown as { tools: AgentTool[] }).tools.find((t) => t.name === "skill");
    try {
      expect(skillTool()?.description ?? "").not.toContain("late-skill");
      const dir = path.join(tempHome, ".gg", "skills", "late-skill");
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, "SKILL.md"),
        "---\nname: late-skill\ndescription: Use when testing refresh.\n---\nDo the thing.\n",
      );
      await session.newSession();
      expect(skillTool()?.description).toContain("late-skill");
      const loaded = await skillTool()!.execute({ skill: "late-skill" }, {} as never);
      expect(String(loaded)).toContain("Do the thing.");
    } finally {
      await session.dispose();
    }
  }, 20_000);
});

describe("AgentSession caller-supplied skill reload", () => {
  it("rereads a fixed skill set (Chat, Motion) when a new chat begins", async () => {
    const skill = (name: string) => ({
      name,
      description: `Use when testing ${name}.`,
      content: `${name} body.`,
      source: "project",
    });
    let current = [skill("first-skill")];
    const session = await createSession({
      skills: current,
      reloadSkills: async () => ({ skills: current, blocked: [] }),
    });
    const skillTool = () =>
      (session as unknown as { tools: AgentTool[] }).tools.find((t) => t.name === "skill");
    try {
      expect(skillTool()?.description).not.toContain("chat-late-skill");
      current = [skill("first-skill"), skill("chat-late-skill")];
      await session.newSession();
      expect(skillTool()?.description).toContain("chat-late-skill");
    } finally {
      await session.dispose();
    }
  }, 20_000);
});

describe("AgentSession.getSkills", () => {
  it("lists the skills a user can ask for, without hidden ones", async () => {
    const skill = (name: string, hidden?: boolean) => ({
      name,
      description: `Use when testing ${name}.`,
      content: `${name} body.`,
      source: "project",
      ...(hidden ? { hidden } : {}),
    });
    const session = await createSession({ skills: [skill("shown"), skill("secret", true)] });
    try {
      expect(session.getSkills()).toEqual([
        { name: "shown", description: "Use when testing shown." },
      ]);
    } finally {
      await session.dispose();
    }
  }, 20_000);
});

describe("ChatGPT web search promotion", () => {
  const plan = { provider: "openai", model: "gpt-6.2-sol" };
  beforeEach(async () => {
    await fs.writeFile(
      path.join(tempHome, ".gg", "auth.json"),
      JSON.stringify({
        "openai-chatgpt": {
          accessToken: "test",
          refreshToken: "refresh",
          expiresAt: Date.now() + 3_600_000,
          accountId: "acct",
          clientId: "oaiapp_test",
          baseUrl: "https://api.openai.com/v1",
        },
      }),
    );
  });
  it("doesn't promote search for a tools-disabled prompt", async () => {
    const session = await createSession(plan);
    try {
      await session.prompt("Search the web for Node documentation", undefined, {
        disableTools: true,
      });
      expect(liveToolNames(session)).not.toContain("web_search");
      const { agentLoop } = await import("@kenkaiiii/gg-agent");
      expect(vi.mocked(agentLoop).mock.lastCall?.[1]).toMatchObject({
        webSearch: false,
        tools: [],
      });
    } finally {
      await session.dispose();
    }
  });
  it.each(["prompt", "promotion"])("enables only live tools via %s", async (mode) => {
    const session = await createSession(plan);
    try {
      const s = session as unknown as {
        attachWebSearchIfAsked(text: string): void;
        nativeWebSearchOn(): boolean;
        promoteDeferredBuiltin(name: string): void;
      };
      s.attachWebSearchIfAsked("search my project for callers");
      expect(s.nativeWebSearchOn()).toBe(false);
      if (mode === "prompt") s.attachWebSearchIfAsked("Search the web for Node release notes");
      else s.promoteDeferredBuiltin("web_search");
      expect(s.nativeWebSearchOn()).toBe(true);
      expect(liveToolNames(session).filter((n) => n === "web_search")).toHaveLength(1);
      expect(await session.prewarm()).toEqual({ ok: false, reason: "provider" });
    } finally {
      await session.dispose();
    }
  });
  it.each([{ allowedTools: ["read"] }, { withoutTools: ["web_search"] }])(
    "does not restore excluded tools on switch: %o",
    async (opts) => {
      const session = await createSession(opts);
      try {
        await session.switchModel("openai", plan.model);
        const s = session as unknown as {
          attachWebSearchIfAsked(text: string): void;
          nativeWebSearchOn(): boolean;
        };
        s.attachWebSearchIfAsked("search the web");
        expect(s.nativeWebSearchOn()).toBe(false);
        expect(liveToolNames(session)).not.toContain("web_search");
      } finally {
        await session.dispose();
      }
    },
  );
  it("keeps the client route under network restrictions", async () => {
    await writeSettings({ networkMode: "allowlist", networkAllow: ["api.openai.com"] });
    const session = await createSession({ ...plan, coreTools: ["web_search"] });
    try {
      expect((session as unknown as { nativeWebSearchOn(): boolean }).nativeWebSearchOn()).toBe(
        false,
      );
    } finally {
      await session.dispose();
    }
  });
});
