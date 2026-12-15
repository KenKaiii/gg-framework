// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({
  error: vi.fn().mockResolvedValue(undefined),
  info: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

import { isCacheWarningEvent, type CacheWarning } from "./agent";
import { cacheWarningText } from "./cache-warning";

const warning: CacheWarning = {
  provider: "openai",
  model: "gpt-6.3-astra",
  modelName: "GPT-6.3 Astra",
  reusePercent: 4,
  turns: 3,
  promptTokens: 85_000,
};

describe("cacheWarningText", () => {
  it("names the model, the reuse and what it costs", () => {
    expect(cacheWarningText(warning)).toBe(
      "Prompt caching isn't working for GPT-6.3 Astra: only 4% of the last 3 requests came " +
        "from cache. Each step re-sends the whole conversation at full price, so this chat " +
        "will use up your plan or credits much faster than usual.",
    );
  });

  it("falls back to the model id and keeps the percentage in range", () => {
    const text = cacheWarningText({ ...warning, modelName: " ", reusePercent: -3.2 });
    expect(text).toContain("working for gpt-6.3-astra: only 0%");
  });
});

describe("isCacheWarningEvent", () => {
  it("accepts a complete payload", () => {
    expect(isCacheWarningEvent({ type: "cache_warning", data: warning })).toBe(true);
  });

  it.each([
    ["another event", { type: "checkout_notice", data: warning }],
    ["no payload", { type: "cache_warning", data: null }],
    ["a missing field", { type: "cache_warning", data: { ...warning, modelName: undefined } }],
    [
      "a non-numeric percentage",
      { type: "cache_warning", data: { ...warning, reusePercent: "4" } },
    ],
  ])("rejects %s", (_label, event) => {
    expect(isCacheWarningEvent(event)).toBe(false);
  });
});
