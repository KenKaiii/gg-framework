import { describe, expect, it } from "vitest";
import {
  clearRuntimeModels,
  DEFAULT_LOCAL_ENDPOINTS,
  registerRuntimeModels,
  toModelInfo,
} from "@kenkaiiii/gg-core";
import {
  resolveSessionToolResultCharLimit,
  resolveSessionTurnToolResultCharLimit,
} from "./agent-session.js";

describe("AgentSession tool-result policy", () => {
  it("passes the Codex 10k-token approximation for OpenAI OAuth sessions", () => {
    expect(resolveSessionToolResultCharLimit("gpt-6.2-sol", "openai", "acct_123")).toBe(40_000);
  });

  it("retains the generic context-relative allowance for other transports", () => {
    expect(resolveSessionToolResultCharLimit("claude-sonnet-5-5", "anthropic", "acct_123")).toBe(
      1_050_000,
    );
    expect(resolveSessionToolResultCharLimit("gpt-6.2-sol", "openai")).toBe(1_102_500);
  });
});

describe("AgentSession per-turn tool-result budget", () => {
  it("scales with the context window at 15% of context chars", () => {
    // claude-sonnet-5-5: 1M-token window → ceiling applies.
    expect(
      resolveSessionTurnToolResultCharLimit("claude-sonnet-5-5", "anthropic", "acct_123"),
    ).toBe(240_000);
    // OpenAI public API gpt-6.2-sol: 15% of ctx*3.5, within ceiling.
    const publicApi = resolveSessionTurnToolResultCharLimit("gpt-6.2-sol", "openai");
    expect(publicApi).toBeGreaterThanOrEqual(100_000);
    expect(publicApi).toBeLessThanOrEqual(240_000);
  });

  it.each([4096, 8192])("bounds a whole turn on a %i-token local model", (contextWindow) => {
    const endpoint = DEFAULT_LOCAL_ENDPOINTS[0]!;
    const model = toModelInfo(
      {
        rawId: "small-tools",
        endpointId: endpoint.id,
        contextWindow,
        contextWindowKnown: true,
        supportsTools: true,
        supportsImages: false,
        supportsThinking: false,
      },
      endpoint,
    );
    registerRuntimeModels([model]);
    try {
      expect(resolveSessionTurnToolResultCharLimit(model.id, "local")).toBe(
        Math.floor(contextWindow * 3.5 * 0.15),
      );
    } finally {
      clearRuntimeModels((entry) => entry.id === model.id);
    }
  });

  it("still allows two full-size reads on the fallback window", () => {
    expect(
      resolveSessionTurnToolResultCharLimit("unknown-model", "openai", "acct_123"),
    ).toBeGreaterThanOrEqual(100_000);
  });
});
