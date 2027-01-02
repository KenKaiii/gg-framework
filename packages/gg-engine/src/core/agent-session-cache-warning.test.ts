/**
 * Session wiring for the in-app cache warning: real agent loop, a fake provider
 * whose prompt cache keeps missing, and the `cache_warning` bus event.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CacheWarning } from "@kenkaiiii/gg-protocol";
import type * as McpModule from "./mcp/index.js";
import { useFakeHome } from "../test-support/fake-home.js";
import { stream, StreamResult, type StreamEvent, type StreamResponse } from "@kenkaiiii/gg-ai";

vi.mock("@kenkaiiii/gg-ai", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  stream: vi.fn(),
}));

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

/** Every request: a 60K-token prompt with `cacheRead` of it read from cache. */
function replyWith(cacheRead: number): void {
  vi.mocked(stream).mockImplementation(
    (options) =>
      new StreamResult(
        (async function* (): AsyncGenerator<StreamEvent, StreamResponse> {
          options.onContextPrepared?.({
            messages: options.messages,
            tools: [],
            imagesBefore: 0,
            imagesAfter: 0,
            firstImageDropMessage: null,
          });
          yield* [];
          return {
            message: { role: "assistant", content: "done" },
            stopReason: "end_turn",
            usage: { inputTokens: 60_000 - cacheRead, outputTokens: 1, cacheRead },
          };
        })(),
      ),
  );
}

beforeEach(async () => {
  tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "agent-cache-warning-home-"));
  restoreHome = useFakeHome(tempHome);
  vi.mocked(stream).mockReset();
  await fs.mkdir(path.join(tempHome, ".gg"), { recursive: true });
  await fs.writeFile(
    path.join(tempHome, ".gg", "auth.json"),
    JSON.stringify({
      anthropic: { accessToken: "t", refreshToken: "t", expiresAt: Date.now() + 3_600_000 },
    }),
  );
});

afterEach(async () => {
  restoreHome?.();
  await fs.rm(tempHome, { recursive: true, force: true });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function runPrompts(cacheRead: number, prompts: number): Promise<CacheWarning[][]> {
  replyWith(cacheRead);
  const { AgentSession } = await import("./agent-session.js");
  const session = new AgentSession({
    provider: "anthropic",
    model: "claude-sonnet-5-6",
    cwd: tempHome,
    systemPrompt: "stable role prompt",
    transient: true,
    projectCustomization: false,
    loadExtensions: false,
    orchestrationPrompt: false,
    selfCorrectionHooks: false,
  });
  await session.initialize();
  const warnings: CacheWarning[] = [];
  session.eventBus.on("cache_warning", (warning) => warnings.push(warning));
  const afterEachPrompt: CacheWarning[][] = [];
  try {
    for (let i = 0; i < prompts; i++) {
      await session.prompt(`step ${i}`);
      afterEachPrompt.push([...warnings]);
    }
  } finally {
    await session.dispose();
  }
  return afterEachPrompt;
}

describe("AgentSession cache warning", () => {
  it("warns once after three comparable requests in a row miss the cache", async () => {
    const seen = await runPrompts(1_200, 5);
    // The first request has no baseline; the next three are comparable misses.
    expect(seen.slice(0, 3).map((w) => w.length)).toEqual([0, 0, 0]);
    expect(seen[3]).toEqual([
      {
        provider: "anthropic",
        model: "claude-sonnet-5-6",
        modelName: "Claude Sonnet 5.6",
        reusePercent: 2,
        turns: 3,
        promptTokens: 60_000,
      },
    ]);
    expect(seen[4]).toHaveLength(1);
  }, 30_000);

  it("stays quiet while the cache is read", async () => {
    const seen = await runPrompts(55_000, 5);
    expect(seen.at(-1)).toEqual([]);
  }, 30_000);
});
