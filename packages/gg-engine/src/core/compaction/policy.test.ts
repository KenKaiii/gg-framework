import { describe, expect, it } from "vitest";
import {
  clearRuntimeModels,
  DEFAULT_LOCAL_ENDPOINTS,
  getContextWindow,
  getProviderCatalog,
  MODELS,
  parseOpenCodeCatalog,
  parseOpenRouterCatalog,
  registerRuntimeModels,
  setProviderCatalog,
  toModelInfo,
  type ModelInfo,
} from "@kenkaiiii/gg-core";
import {
  DEFAULT_COMPACTION_THRESHOLD,
  outputCapForRequest,
  resolveCompactionPolicy,
  resolveLatencyWindowCap,
} from "./policy.js";
import { shouldCompact } from "./compactor.js";

describe("resolveCompactionPolicy", () => {
  it("uses the shared 0.85 default and exact whole-token trigger", () => {
    const policy = resolveCompactionPolicy({
      provider: "anthropic",
      model: "claude-test",
      contextWindow: 200_000,
    });

    expect(policy.threshold).toBe(DEFAULT_COMPACTION_THRESHOLD);
    expect(policy.targetTokens).toBe(170_000);
  });

  it.each([
    ["gpt-6.3-astra", 244_800],
    ["gpt-6.2-sol", 450_000],
    ["gpt-6.1-terra", 450_000],
    ["gpt-6-luna", 244_800],
  ] as const)("matches the Codex limit for %s, including Fast", (id, limit) => {
    const route = { provider: "openai" as const, accountId: "acct" };
    for (const model of [id, `${id}-fast`]) {
      const contextWindow = getContextWindow(model, route);
      const options = { ...route, model, contextWindow };
      const policy = resolveCompactionPolicy({ ...options, threshold: 0.85 });
      expect(resolveCompactionPolicy(options)).toEqual(policy);
      expect(policy.threshold).toBe(0.9);
      expect(policy.targetTokens).toBe(limit);
      expect(
        shouldCompact([], contextWindow, policy.threshold, limit - 1, policy.targetTokens),
      ).toBe(false);
      expect(shouldCompact([], contextWindow, policy.threshold, limit, policy.targetTokens)).toBe(
        true,
      );
    }
  });

  it("floors the Codex budget and honors only lower configured limits", () => {
    const options = {
      provider: "openai" as const,
      model: "gpt-6.2-sol",
      accountId: "acct",
      contextWindow: 500_001,
    };
    expect(
      resolveCompactionPolicy({ ...options, threshold: 0.99, compactAtTokens: 600_000 })
        .targetTokens,
    ).toBe(450_000);
    expect(resolveCompactionPolicy({ ...options, compactAtTokens: 410_000 }).targetTokens).toBe(
      410_000,
    );
    expect(resolveCompactionPolicy({ ...options, threshold: 0.7 }).targetTokens).toBe(350_001);
    expect(resolveCompactionPolicy({ ...options, accountId: undefined }).targetTokens).toBe(
      231_200,
    );
  });

  it("keys retries by transport, model, threshold, and approved plan", () => {
    const api = resolveCompactionPolicy({
      provider: "openai",
      model: "gpt-5.5",
      contextWindow: 1_050_000,
      threshold: 0.8,
    });
    const codex = resolveCompactionPolicy({
      provider: "openai",
      model: "gpt-5.5",
      contextWindow: 272_000,
      threshold: 0.8,
      accountId: "account",
      approvedPlanPath: "/tmp/plan.md",
    });

    // Both routes land on 0.8 × 272K: the API key's 1.05M window is capped at
    // OpenAI's 272K price line, the Codex route already passes 272K.
    expect(api.targetTokens).toBe(217_600);
    expect(codex.targetTokens).toBe(217_600);
    expect(codex.policyKey).not.toBe(api.policyKey);
    expect(codex.policyKey).toContain("codex_oauth");
    expect(codex.policyKey).toContain("/tmp/plan.md");
  });

  it("caps GLM's trigger window on a latency budget despite the 1M advertised window", () => {
    // Regression shape of the 2026-09-22 incident: a GLM session at 213K
    // tokens (21% of a 1M window) paid 44-68s TTFT on every turn and never
    // triggered the 85% compaction (limit: 850K). The latency cap must pull
    // the trigger down to ~150K so long-looping sessions summarize long
    // before every turn costs a minute of prefill.
    expect(resolveLatencyWindowCap("glm")).toBe(176_000);

    const policy = resolveCompactionPolicy({
      provider: "glm",
      model: "glm-5.3",
      contextWindow: 1_000_000,
    });
    expect(policy.targetTokens).toBe(149_600); // 0.85 × 176K latency cap
    expect(policy.policyKey).toContain('"contextWindow":176000');
  });

  it("keeps a smaller advertised window authoritative over the latency cap", () => {
    const policy = resolveCompactionPolicy({
      provider: "glm",
      model: "glm-future-lite",
      contextWindow: 120_000,
    });
    expect(policy.targetTokens).toBe(102_000); // 0.85 × 120K — cap is a max, not a floor
  });

  it("applies the latency cap through the user-configured threshold", () => {
    const policy = resolveCompactionPolicy({
      provider: "glm",
      model: "glm-5.3",
      contextWindow: 1_000_000,
      threshold: 0.5,
    });
    expect(policy.targetTokens).toBe(88_000); // 0.5 × 176K
  });

  it("leaves providers with evidence of healthy caching on the advertised window", () => {
    for (const provider of ["anthropic", "deepseek", "moonshot"] as const) {
      expect(resolveLatencyWindowCap(provider), provider).toBeUndefined();
    }
    const policy = resolveCompactionPolicy({
      provider: "anthropic",
      model: "claude-test",
      contextWindow: 200_000,
      threshold: 0.8,
    });
    expect(policy.targetTokens).toBe(160_000);
  });

  it("applies the conservative default cap only to providers with no evidence", () => {
    for (const provider of [
      "sakana",
      "huggingface",
      "opencode-go",
      "opencode",
      "openrouter",
      "local",
    ] as const) {
      expect(resolveLatencyWindowCap(provider), provider).toBe(400_000);
    }
    const policy = resolveCompactionPolicy({
      provider: "sakana",
      model: "fugu",
      contextWindow: 1_000_000,
    });
    expect(policy.targetTokens).toBe(340_000); // 0.85 × 400K default cap
  });

  it("keeps the default below higher price lines and guards lower tiers", () => {
    // MiniMax-M3 doubles its price past 512K input.
    expect(
      resolveCompactionPolicy({
        provider: "minimax",
        model: "MiniMax-M3",
        contextWindow: 1_000_000,
      }).targetTokens,
    ).toBe(400_000); // price-line cap 435.2K, then the 400K default trigger
    // AI Studio Flash uses the standard default.
    expect(
      resolveCompactionPolicy({
        provider: "gemini",
        model: "gemini-3.8-flash",
        contextWindow: 1_048_576,
      }).targetTokens,
    ).toBe(400_000);
    // Price lines that reprice the whole request: Grok at 200K, GPT-6 at 272K.
    expect(
      resolveCompactionPolicy({ provider: "xai", model: "grok-4.7", contextWindow: 500_000 })
        .targetTokens,
    ).toBe(170_000);
    expect(
      resolveCompactionPolicy({
        provider: "openai",
        model: "gpt-6.2-sol",
        contextWindow: 1_050_000,
      }).targetTokens,
    ).toBe(231_200);
    // Gemini 3.1 Pro has its own 200K price line.
    expect(
      resolveCompactionPolicy({
        provider: "gemini",
        model: "gemini-3.1-pro-preview",
        contextWindow: 1_048_576,
      }).targetTokens,
    ).toBe(170_000);
    // MiMo: measured TTFT cliff past 200K (12.5s vs 7.3s at 150–200K).
    expect(
      resolveCompactionPolicy({
        provider: "xiaomi",
        model: "mimo-v2.6-pro",
        contextWindow: 1_000_000,
      }).targetTokens,
    ).toBe(170_000);
  });

  it("never raises a trigger the provider's real window keeps lower", () => {
    // A typical 256K window under the 400K default: min() keeps it authoritative.
    const policy = resolveCompactionPolicy({
      provider: "moonshot",
      model: "kimi-k2.7-code",
      contextWindow: 262_144,
      threshold: 0.8,
    });
    expect(policy.targetTokens).toBe(209_716); // 0.8 × 262,144 — unchanged
  });

  function boundary(
    { provider, id: model }: ModelInfo,
    limit: number,
    overrides: { claudeCode?: boolean; compactAtTokens?: number; threshold?: number } = {},
  ) {
    const contextWindow = getContextWindow(model, { provider });
    const policy = resolveCompactionPolicy({ provider, model, contextWindow, ...overrides });
    expect(policy.targetTokens, model).toBe(limit);
    expect(limit).toBeLessThan(contextWindow);
    const maxTokens = 1_000_000;
    const output = outputCapForRequest({ provider, model, maxTokens, ...overrides });
    expect(output).toBeGreaterThan(0);
    expect(output + limit).toBeLessThanOrEqual(contextWindow);
    for (const tokens of [limit - 1, limit]) {
      expect(
        shouldCompact([], contextWindow, policy.threshold, tokens, policy.targetTokens),
        model,
      ).toBe(tokens === limit);
    }
    return policy;
  }

  it.each(MODELS)("checks both sides of the $provider/$id trigger", (model) => {
    const defaults = {
      anthropic: 400_000,
      openai: 231_200,
      sakana: 340_000,
      palsu: 340_000,
      xai: 170_000,
      gemini: 400_000,
      moonshot: 400_000,
      glm: 149_600,
      minimax: 400_000,
      xiaomi: 170_000,
      deepseek: 400_000,
      openrouter: 400_000,
      "opencode-go": 340_000,
      opencode: 340_000,
      huggingface: 340_000,
      local: 340_000,
    };
    const special: Record<string, number> = {
      "claude-haiku-5-5": 85_000,
      "gemini-3.1-pro-preview": 170_000,
    };
    const limit = Math.min(
      special[model.id] ?? defaults[model.provider],
      Math.ceil(model.contextWindow * 0.85),
    );
    const api = boundary(model, limit);
    if (model.provider === "anthropic") {
      const subscription = boundary(model, 400_000, { claudeCode: true });
      expect(subscription.policyKey).not.toBe(api.policyKey);
      expect(subscription.policyKey).toContain("claude_code");
    }
  });

  it.each([
    ["MiniMax-M3", 435_200],
    ["MiniMax-M3.1-Flash", 800_000],
    ["gemini-3.8-flash", 800_000],
    ["gemini-3.1-pro-preview", 170_000],
    ["deepseek-v4-pro", 800_000],
    ["qwen/qwen3.8-max-0902", 800_000],
    ["claude-haiku-5-5", 85_000],
  ] as const)("uses only matching model caps above 400K: %s", (id, limit) => {
    boundary(
      MODELS.find((m) => m.id === id)!,
      limit,
      { compactAtTokens: 800_000 },
    );
  });

  it("scopes direct prices and Qwen evidence to the matching routes", () => {
    expect(resolveLatencyWindowCap("anthropic", "claude-haiku-5-5")).toBe(100_000);
    expect(resolveLatencyWindowCap("anthropic", "claude-haiku-5-5", true)).toBeUndefined();
    expect(resolveLatencyWindowCap("openrouter", "gemini-3.1-pro-preview")).toBe(400_000);
    expect(resolveLatencyWindowCap("openrouter", "qwen/qwen3.8-max-0902")).toBeUndefined();
    const haiku = MODELS.find((m) => m.id === "claude-haiku-5-5")!;
    boundary(haiku, 50_000, { threshold: 0.5 });
    boundary(haiku, 40_000, { claudeCode: true, compactAtTokens: 40_000 });
  });

  it("uses synced gateway windows without inheriting unrelated direct routes", () => {
    for (const provider of ["openrouter", "opencode", "opencode-go"] as const) {
      const before = getProviderCatalog(provider);
      const rows = [1_000_000, 8_192];
      const { models } =
        provider === "openrouter"
          ? parseOpenRouterCatalog({
              data: rows.map((context_length, i) => ({
                id: ["other/large", "qwen/qwen3.8-max-0902"][i],
                context_length,
                supported_parameters: ["tools"],
              })),
            })
          : parseOpenCodeCatalog(provider, {
              data: rows.map((context, i) => ({
                id: ["glm-5.3", "tiny"][i],
                type: "chat",
                api: { "chat-completions": true },
                capabilities: { tools: { supported: true } },
                limit: { context },
              })),
            });
      try {
        expect(setProviderCatalog(provider, models)).toHaveLength(2);
        boundary(models[0]!, 340_000);
        boundary(models[1]!, 6_964);
      } finally {
        setProviderCatalog(provider, before);
      }
    }
  });

  it.each([
    [4_096, 3_482],
    [8_192, 6_964],
    [1_000_000, 340_000],
  ])("uses the served local window %i", (contextWindow, limit) => {
    const endpoint = DEFAULT_LOCAL_ENDPOINTS[0]!;
    const model = toModelInfo(
      {
        endpointId: endpoint.id,
        rawId: "policy-test",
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
      boundary(model, limit);
      boundary(model, 2_000, { compactAtTokens: 2_000 });
      expect(outputCapForRequest({ provider: "local", model: model.id, maxTokens: 16_384 })).toBe(
        Math.min(contextWindow - limit, model.maxOutputTokens, 16_384),
      );
    } finally {
      clearRuntimeModels((m) => m.id === model.id);
    }
  });
});

describe("compactAtTokens", () => {
  const base = { provider: "anthropic" as const, model: "claude-x", contextWindow: 1_000_000 };

  it("unset uses the 400K default trigger", () => {
    const a = resolveCompactionPolicy(base);
    const b = resolveCompactionPolicy({ ...base, compactAtTokens: undefined });
    expect(a.targetTokens).toBe(400_000);
    expect(b).toEqual(a);
  });

  it("caps the trigger and fires exactly at the absolute target", () => {
    const policy = resolveCompactionPolicy({ ...base, compactAtTokens: 400_000 });
    expect(policy.targetTokens).toBe(400_000);
    expect(policy.policyKey).toContain("compactAtTokens");
    const msgs = [{ role: "user" as const, content: "x" }];
    expect(shouldCompact(msgs, 1_000_000, policy.threshold, 399_999, policy.targetTokens)).toBe(
      false,
    );
    expect(shouldCompact(msgs, 1_000_000, policy.threshold, 400_000, policy.targetTokens)).toBe(
      true,
    );
  });

  it("never raises a smaller window or provider-cap trigger", () => {
    expect(
      resolveCompactionPolicy({ ...base, contextWindow: 200_000, compactAtTokens: 400_000 })
        .targetTokens,
    ).toBe(170_000);
    expect(
      resolveCompactionPolicy({
        provider: "openai",
        model: "gpt-x",
        contextWindow: 1_050_000,
        compactAtTokens: 500_000,
      }).targetTokens,
    ).toBe(231_200);
  });

  it("a higher setting restores the window-relative trigger", () => {
    expect(resolveCompactionPolicy({ ...base, compactAtTokens: 2_000_000 }).targetTokens).toBe(
      850_000,
    );
  });

  it("ignores non-positive or non-finite values", () => {
    for (const v of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolveCompactionPolicy({ ...base, compactAtTokens: v }).targetTokens).toBe(400_000);
    }
  });
});
