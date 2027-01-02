import { describe, expect, it, vi } from "vitest";
import { NotLoggedInError, getDefaultModel, getModelsForProvider } from "@kenkaiiii/gg-core";
import {
  cacheCheckSkipReason,
  cacheCheckTargets,
  evaluateCacheRun,
  formatCacheCheckRow,
} from "./cache-check.js";

const turn = (prompt: number, cacheRead = 0, cacheWrite = 0) => ({
  inputTokens: prompt - cacheRead - cacheWrite,
  cacheRead,
  cacheWrite,
});

describe("evaluateCacheRun", () => {
  it("passes when later requests read most of their prompt from cache", () => {
    expect(
      evaluateCacheRun([turn(20_000, 0, 19_000), turn(21_000, 19_000), turn(22_000, 21_000)]),
    ).toEqual({ verdict: "pass", reusePercent: 93, turns: 3 });
  });

  it("fails when later requests keep missing, ignoring the first write", () => {
    expect(
      evaluateCacheRun([
        turn(20_000, 0, 19_000),
        turn(21_000, 800),
        turn(22_000, 900),
        turn(23_000, 1_000),
      ]),
    ).toEqual({ verdict: "fail", reusePercent: 4, turns: 4 });
  });

  it("averages per request, so one hit can't hide two misses", () => {
    expect(
      evaluateCacheRun([turn(20_000), turn(20_000, 20_000), turn(20_000), turn(20_000)]),
    ).toEqual({ verdict: "fail", reusePercent: 33, turns: 4 });
  });

  it("is inconclusive under three requests or without any reported prompt", () => {
    expect(evaluateCacheRun([turn(20_000), turn(21_000, 20_000)])).toEqual({
      verdict: "inconclusive",
      reusePercent: 95,
      turns: 2,
    });
    expect(evaluateCacheRun([turn(0), turn(0), turn(0)])).toEqual({
      verdict: "inconclusive",
      reusePercent: null,
      turns: 3,
    });
  });
});

describe("cacheCheckSkipReason", () => {
  const auth = (opts: { claudeCode?: boolean; error?: Error }) => ({
    hasClaudeCodeLogin: vi.fn(async () => opts.claudeCode ?? false),
    resolveCredentials: vi.fn(async () => {
      if (opts.error) throw opts.error;
      return { accessToken: "token", refreshToken: "", expiresAt: Number.MAX_SAFE_INTEGER };
    }),
  });

  it("checks a signed-in model with the model's own storage keys", async () => {
    const signedIn = auth({});
    expect(await cacheCheckSkipReason("openai", "gpt-6.3-astra", signedIn)).toBeNull();
    expect(signedIn.resolveCredentials).toHaveBeenCalledWith("openai", {
      storageKeys: ["openai"],
    });
  });

  it("skips a provider that isn't signed in instead of failing", async () => {
    expect(
      await cacheCheckSkipReason("xai", "grok-4.7", auth({ error: new NotLoggedInError("xai") })),
    ).toBe("not signed in");
    expect(
      await cacheCheckSkipReason("glm", "glm-5", auth({ error: new Error("refresh failed") })),
    ).toBe("sign-in could not be used");
  });

  it("checks Claude through a Claude Code sign-in without a stored token", async () => {
    const claudeCode = auth({ claudeCode: true, error: new NotLoggedInError("anthropic") });
    expect(await cacheCheckSkipReason("anthropic", "claude-sonnet-5-6", claudeCode)).toBeNull();
    expect(claudeCode.resolveCredentials).not.toHaveBeenCalled();
  });
});

describe("cacheCheckTargets", () => {
  it("tests each live-checked provider's default model and no local model", () => {
    const targets = cacheCheckTargets({});
    expect(targets).toContainEqual(
      expect.objectContaining({ provider: "anthropic", model: getDefaultModel("anthropic").id }),
    );
    expect(targets).toContainEqual(
      expect.objectContaining({ provider: "openai", model: getDefaultModel("openai").id }),
    );
    expect(targets.some((t) => t.provider === "local")).toBe(false);
    expect(new Set(targets.map((t) => t.provider)).size).toBe(targets.length);
  });

  it("adds --model ids once, and --all covers every model of a caching provider", () => {
    const extra = getModelsForProvider("openai").find(
      (m) => m.id !== getDefaultModel("openai").id,
    )!;
    const withExtra = cacheCheckTargets({ models: [extra.id, extra.id] });
    expect(withExtra.filter((t) => t.model === extra.id)).toHaveLength(1);
    const all = cacheCheckTargets({ all: true });
    expect(all.filter((t) => t.provider === "openai")).toHaveLength(
      getModelsForProvider("openai").length,
    );
    expect(() => cacheCheckTargets({ models: ["no-such-model"] })).toThrow("no-such-model");
  });
});

describe("formatCacheCheckRow", () => {
  const target = { provider: "openai" as const, model: "gpt-6.3-astra", name: "GPT-6.3 Astra" };

  it("labels verdicts, skips and runs that stopped early", () => {
    expect(formatCacheCheckRow(target, { verdict: "pass", reusePercent: 98, turns: 5 })).toBe(
      "PASS         openai/gpt-6.3-astra (GPT-6.3 Astra): reuse 98% over 5 requests",
    );
    expect(formatCacheCheckRow(target, { skipped: "not signed in" })).toBe(
      "SKIPPED      openai/gpt-6.3-astra (GPT-6.3 Astra): not signed in",
    );
    expect(
      formatCacheCheckRow(target, {
        verdict: "inconclusive",
        reusePercent: null,
        turns: 1,
        error: "usage limit",
      }),
    ).toBe(
      "ERROR        openai/gpt-6.3-astra (GPT-6.3 Astra): reuse unknown over 1 requests; usage limit",
    );
  });

  it("skips a provider without a billed cache", async () => {
    const auth = { hasClaudeCodeLogin: vi.fn(), resolveCredentials: vi.fn() };
    expect(await cacheCheckSkipReason("local", "local/a/b", auth)).toBe("no billed prompt cache");
  });
});
