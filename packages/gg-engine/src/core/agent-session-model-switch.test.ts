/**
 * A mid-session model switch must be replayable state, not a silent mutation:
 * recorded as a durable marker, injected as its own trailing message, and — the
 * expensive part — kept OFF the cached system prefix so the next turn still
 * reads from cache.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as GgAgentModule from "@kenkaiiii/gg-agent";
import type * as McpModule from "./mcp/index.js";
import type { AgentSessionOptions } from "./agent-session.js";
import { useFakeHome } from "../test-support/fake-home.js";
import { stream, StreamResult, type StreamEvent, type StreamResponse } from "@kenkaiiii/gg-ai";
import {
  AuthStorage,
  clearRuntimeModels,
  getModel,
  registerRuntimeModels,
  toModelInfo,
} from "@kenkaiiii/gg-core";
import { outputCapForRequest } from "./compaction/policy.js";
import { getAllMcpServers } from "./mcp/index.js";

vi.mock("@kenkaiiii/gg-ai", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  stream: vi.fn(),
}));

const agentLoopMock = vi.hoisted(() => vi.fn());

vi.mock("@kenkaiiii/gg-agent", async () => {
  const actual = await vi.importActual<typeof GgAgentModule>("@kenkaiiii/gg-agent");
  return { ...actual, agentLoop: agentLoopMock };
});

vi.mock("./mcp/index.js", async () => {
  const actual = await vi.importActual<typeof McpModule>("./mcp/index.js");
  return {
    ...actual,
    getAllMcpServers: vi.fn(actual.getAllMcpServers),
    MCPClientManager: vi.fn(function MCPClientManagerMock() {
      return {
        connectAll: vi.fn(async () => []),
        connectAllDetailed: vi.fn(async () => []),
        dispose: vi.fn(async () => {}),
      };
    }),
  };
});

let restoreHome: (() => void) | undefined;
let tempHome: string;
let tempProject: string;

const CACHE_MARKER = "<!-- uncached -->";

beforeEach(async () => {
  tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "agent-switch-home-"));
  tempProject = await fs.mkdtemp(path.join(os.tmpdir(), "agent-switch-project-"));
  restoreHome = useFakeHome(tempHome);
  agentLoopMock.mockReset();
  vi.mocked(stream)
    .mockReset()
    .mockImplementation(
      () =>
        new StreamResult(
          (async function* (): AsyncGenerator<StreamEvent, StreamResponse> {
            yield { type: "text_delta", text: "Fix the bug." };
            return {
              message: { role: "assistant", content: "Fix the bug." },
              stopReason: "end_turn",
              usage: { inputTokens: 1, outputTokens: 1 },
            };
          })(),
        ),
    );
  await fs.mkdir(path.join(tempHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tempHome, ".gg", "auth.json"),
    JSON.stringify({
      "gemini-api": {
        accessToken: "test-gemini-key",
        refreshToken: "",
        expiresAt: Date.now() + 3_600_000,
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      },
      anthropic: { accessToken: "t", refreshToken: "", expiresAt: Date.now() + 3_600_000 },
      "openai-chatgpt": {
        accessToken: "t",
        refreshToken: "t",
        expiresAt: Date.now() + 3_600_000,
        accountId: "user-sub",
        clientId: "oaiapp_test",
        baseUrl: "https://api.openai.com/v1",
      },
      deepseek: { accessToken: "t", refreshToken: "", expiresAt: Date.now() + 3_600_000 },
      moonshot: { accessToken: "t", refreshToken: "", expiresAt: Date.now() + 3_600_000 },
      "glm-coding": {
        accessToken: "glm-plan-key",
        refreshToken: "",
        expiresAt: Date.now() + 3_600_000,
        baseUrl: "https://api.z.ai/api/coding/paas/v4",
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
  vi.restoreAllMocks();
});

async function createSession(extra: Partial<AgentSessionOptions> = {}) {
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "openai",
    model: "gpt-6.2-sol",
    // Repo cwd so the bundled agent definitions register spawn_agent — the
    // Sol/Ultra orchestration block only renders when that tool exists, and it
    // is the model-dependent prompt content this test is about.
    cwd: process.cwd(),
    systemPrompt: "stable role prompt",
    thinkingLevel: "ultra",
    transient: true,
    selfCorrectionHooks: false,
    ...extra,
  });
  await session.initialize();
  // A conversation must already exist for the switch note to have a job.
  session
    .getMessages()
    .push({ role: "user", content: "start the work" }, { role: "assistant", content: "on it" });
  return session;
}

/**
 * System-prompt bytes that carry cache_control. Mirrors the provider split in
 * gg-ai `transform.ts`: everything before the marker, trimmed at the end.
 */
function cachedPrefix(content: string): string {
  const index = content.indexOf(CACHE_MARKER);
  return (index === -1 ? content : content.slice(0, index)).trimEnd();
}

describe("AgentSession model switch", () => {
  it("shows the plan window before the first request and across switches", async () => {
    const session = await createSession();
    try {
      expect(session.getContextUsage().size).toBe(500_000);
      session.setThinkingLevel(undefined);
      await session.switchModel("anthropic", "claude-sonnet-5-6");
      expect(session.getThinkingLevel()).toBe("medium");
      expect(session.getState().accountId).toBeUndefined();
      await session.switchModel("openai", "gpt-6.3-astra");
      expect(session.getContextUsage().size).toBe(272_000);
    } finally {
      await session.dispose();
    }
  });

  it("connects Z.AI's MCP servers for GLM-5.3 only, never for GLM-5.4", async () => {
    const { AgentSession } = await import("./agent-session.js");
    const session = new AgentSession({
      provider: "glm",
      model: "glm-5.3",
      cwd: process.cwd(),
      systemPrompt: "stable role prompt",
      transient: true,
      selfCorrectionHooks: false,
    });
    const zaiNames = async () => {
      await vi.waitFor(() => expect(vi.mocked(getAllMcpServers)).toHaveBeenCalled());
      const servers = await vi.mocked(getAllMcpServers).mock.results.at(-1)!.value;
      return (servers as { name: string }[])
        .map((s) => s.name)
        .filter((name) => name.startsWith("zai_"));
    };
    try {
      await session.initialize();
      expect(vi.mocked(getAllMcpServers).mock.lastCall?.[1]).toBe("glm-plan-key");
      expect(await zaiNames()).toContain("zai_vision");

      vi.mocked(getAllMcpServers).mockClear();
      await session.switchModel("glm", "glm-5.4");
      expect(vi.mocked(getAllMcpServers).mock.lastCall?.[1]).toBeUndefined();
      expect(await zaiNames()).toEqual([]);

      // Another model that sees images keeps the same (empty) Z.AI set: no reconnect.
      vi.mocked(getAllMcpServers).mockClear();
      await session.switchModel("glm", "glm-5.3-flash");
      expect(vi.mocked(getAllMcpServers)).not.toHaveBeenCalled();
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("enhances with the active model and its settings after switching providers", async () => {
    const session = await createSession();
    try {
      for (const [provider, model] of [
        ["openai", "gpt-6.2-sol"],
        ["anthropic", "claude-fable-5-2"],
        ["gemini", "gemini-3.1-pro-preview"],
        ["openai", "custom-future-model"],
      ]) {
        await session.switchModel(provider, model);
        session.setThinkingLevel("high");
        const messages = [...session.getMessages()];
        expect((await session.enhancePrompt("fix bug")).enhanced).toBe("Fix the bug.");
        expect(session.getMessages()).toEqual(messages);
        const request = vi.mocked(stream).mock.lastCall![0];
        expect(request).toMatchObject({
          provider,
          model,
          thinking: "high",
          maxTokens: getModel(model)?.maxOutputTokens ?? 16384,
        });
        expect(request).not.toHaveProperty("userAgent");
        expect(request).not.toHaveProperty("projectId");
      }
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("never asks for more output than the window leaves above the compaction trigger", async () => {
    // Kimi K2.7 Code's output ceiling equals its whole 262,144 window, so
    // sending it as max_tokens left no room for any prompt.
    const session = await createSession();
    try {
      await session.switchModel("moonshot", "kimi-k2.7-code");
      await session.enhancePrompt("fix bug");
      const request = vi.mocked(stream).mock.lastCall![0];
      expect(getModel("kimi-k2.7-code")?.maxOutputTokens).toBe(262_144);
      // 262,144 window − 222,823 trigger (0.85 × 262,144).
      expect(request.maxTokens).toBe(39_321);
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("does not start a turn stopped during model preparation", async () => {
    const controller = new AbortController();
    const session = await createSession({
      signal: controller.signal,
      prepareModel: async () => controller.abort(),
    });
    try {
      await session.prompt("go");
      expect(controller.signal.aborted).toBe(true);
      expect(agentLoopMock).not.toHaveBeenCalled();
    } finally {
      await session.dispose();
    }
  });

  it("sizes a run by the context learned just before it, not the cold guess (#206)", async () => {
    const register = (contextWindow: number, contextWindowKnown: boolean): void =>
      registerRuntimeModels([
        toModelInfo(
          {
            rawId: "qwen4",
            endpointId: "ollama",
            contextWindow,
            contextWindowKnown,
            supportsTools: true,
            supportsImages: false,
            supportsThinking: true,
          },
          { id: "ollama", label: "Ollama", baseUrl: "http://127.0.0.1:9/v1", kind: "ollama" },
        ),
      ]);
    register(4096, false);
    await new AuthStorage().setCredentials("local:ollama", {
      accessToken: "local",
      refreshToken: "",
      expiresAt: Date.now() + 1_000_000,
      baseUrl: "http://127.0.0.1:9/v1",
    });
    const prepareModel = vi.fn(async () => register(131_072, true));
    const session = await createSession({ prepareModel });
    try {
      await session.switchModel("local", "local/ollama/qwen4");
      agentLoopMock.mockImplementation(async function* () {
        yield { type: "agent_done" };
      });
      await session.prompt("go");
      expect(prepareModel).toHaveBeenCalledWith("local/ollama/qwen4", undefined);
      expect(agentLoopMock.mock.lastCall![1].maxTokens).toBe(16_384);
    } finally {
      await session.dispose();
      clearRuntimeModels((m) => m.provider === "local");
    }
  }, 30_000);

  it("reserves the configured trigger on the live model after switching", async () => {
    await fs.writeFile(
      path.join(tempHome, ".gg", "settings.json"),
      JSON.stringify({ compactAtTokens: 800_000 }),
    );
    const session = await createSession();
    try {
      await session.switchModel("deepseek", "deepseek-v4-pro");
      agentLoopMock.mockImplementation(async function* () {
        yield { type: "agent_done" };
      });
      await session.prompt("go");
      expect(agentLoopMock.mock.lastCall![1].maxTokens).toBe(200_000);
      await session.enhancePrompt("test");
      expect(vi.mocked(stream).mock.lastCall![0].maxTokens).toBe(200_000);
      const request = {
        provider: "deepseek",
        model: "deepseek-v4-pro",
        maxTokens: 500_000,
      } as const;
      expect(outputCapForRequest(request)).toBe(384_000);
      expect(outputCapForRequest({ ...request, compactAtTokens: 800_000, maxTokens: 500 })).toBe(
        500,
      );
    } finally {
      await session.dispose();
    }
  });

  it("caps output against the model's total window, not the Codex route's input budget", () => {
    const threshold = 0.85;
    // Kimi K2.7 Code: its 262,144 ceiling would fill the whole window.
    expect(
      outputCapForRequest({
        provider: "moonshot",
        model: "kimi-k2.7-code",
        maxTokens: 262_144,
        threshold,
      }),
    ).toBe(39_321);
    // Sol on the ChatGPT plan: 500K is an input budget, so the 128K
    // output stays (the total window is 1.05M).
    expect(
      outputCapForRequest({
        provider: "openai",
        model: "gpt-6.2-sol",
        maxTokens: 128_000,
        threshold,
        accountId: "acct",
      }),
    ).toBe(128_000);
    // Claude: 128K output fits beside an 850K trigger in a 1M window.
    expect(
      outputCapForRequest({
        provider: "anthropic",
        model: "claude-opus-5-6",
        maxTokens: 128_000,
        threshold,
      }),
    ).toBe(128_000);
  });

  it("keeps the click-time model paired with its credentials during a switch", async () => {
    const session = await createSession();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const resolveCredentials = AuthStorage.prototype.resolveCredentials;
    vi.spyOn(AuthStorage.prototype, "resolveCredentials").mockImplementationOnce(async function (
      this: AuthStorage,
      provider,
      options,
    ) {
      const credentials = await resolveCredentials.call(this, provider, options);
      await pending;
      return credentials;
    });
    try {
      session.setThinkingLevel("high");
      const enhancement = session.enhancePrompt("fix bug");
      await session.switchModel("anthropic", "claude-fable-5-2");
      session.setThinkingLevel("low");
      release();
      await enhancement;
      expect(vi.mocked(stream).mock.lastCall![0]).toMatchObject({
        provider: "openai",
        model: "gpt-6.2-sol",
        thinking: "high",
      });
    } finally {
      release();
      await session.dispose();
    }
  }, 30_000);

  it("keeps the cached system prefix byte-identical across a switch", async () => {
    const session = await createSession();
    try {
      const before = String(session.getMessages()[0]!.content);
      // Sol/Ultra guidance is live, so the switch really does change the prompt.
      expect(before).toContain(CACHE_MARKER);
      expect(before).toContain("Proactively use spawn_agent");

      await session.switchModel("openai", "gpt-5.5-codex");

      const after = String(session.getMessages()[0]!.content);
      expect(cachedPrefix(after)).toBe(cachedPrefix(before));
      // Model-dependent guidance followed the model, out of the cached region.
      expect(after).not.toContain("Proactively use spawn_agent");
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("appends the switch as its own trailing message", async () => {
    const session = await createSession();
    try {
      await session.switchModel("openai", "gpt-5.5-codex");

      const messages = session.getMessages();
      const last = messages[messages.length - 1]!;
      expect(last.role).toBe("user");
      expect(String(last.content)).toContain("gpt-6.2-sol");
      expect(String(last.content)).toContain("gpt-5.5-codex");
      // Cross-provider switches name the provider on both sides.
      await session.switchModel("anthropic", "claude-test");
      expect(String(session.getMessages().at(-1)!.content)).toContain("anthropic/claude-test");
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("records a replayable model_switch marker", async () => {
    const session = await createSession();
    try {
      await session.switchModel("openai", "gpt-5.5-codex");

      const markers = session.getAppMarkers().filter((m) => m.kind === "model_switch");
      expect(markers).toHaveLength(1);
      expect(markers[0]!.data).toMatchObject({
        from: "gpt-6.2-sol",
        to: "gpt-5.5-codex",
        provider: "openai",
        fromProvider: "openai",
      });
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("refuses a model that spends real money without the user's explicit yes", async () => {
    const session = await createSession();
    try {
      const before = [...session.getMessages()];
      await expect(session.switchModel("anthropic", "claude-fable-5-2-fast")).rejects.toMatchObject(
        {
          name: "PaidModelConfirmationError",
          modelName: "Claude Fable 5.2 Fast",
        },
      );
      // Nothing changed: same model, no switch note, no marker.
      expect(session.getState().model).toBe("gpt-6.2-sol");
      expect(session.getMessages()).toHaveLength(before.length);
      expect(session.getAppMarkers().filter((m) => m.kind === "model_switch")).toHaveLength(0);

      await session.switchModel("anthropic", "claude-fable-5-2-fast", { confirmPaid: true });
      expect(session.getState().model).toBe("claude-fable-5-2-fast");
      // A plan-usage fast tier (Codex) needs no confirmation.
      await session.switchModel("openai", "gpt-6-luna-fast");
      expect(session.getState().model).toBe("gpt-6-luna-fast");
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("does nothing when the model did not actually change", async () => {
    const session = await createSession();
    try {
      const before = [...session.getMessages()];

      await session.switchModel("openai", "gpt-6.2-sol");

      expect(session.getMessages()).toHaveLength(before.length);
      expect(session.getAppMarkers().filter((m) => m.kind === "model_switch")).toHaveLength(0);
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("does not break tool pairing when a switch lands mid tool call", async () => {
    const session = await createSession();
    try {
      session.getMessages().push({
        role: "assistant",
        content: [{ type: "tool_call", id: "t1", name: "read", args: {} }],
      });
      const count = session.getMessages().length;

      await session.switchModel("openai", "gpt-5.5-codex");

      // No user message may sit between tool_use and its tool_result.
      expect(session.getMessages()).toHaveLength(count);
      // The switch is still recorded durably.
      expect(session.getAppMarkers().filter((m) => m.kind === "model_switch")).toHaveLength(1);
    } finally {
      await session.dispose();
    }
  }, 30_000);
});
