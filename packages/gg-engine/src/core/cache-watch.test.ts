import { describe, expect, it } from "vitest";
import type { CacheUsageReport } from "./cache-diagnostics.js";
import { CacheWatch, type CacheWatchTurn } from "./cache-watch.js";

const report = (overrides: Partial<CacheUsageReport> = {}): CacheUsageReport => ({
  stage: "prepared_context",
  request: 2,
  changes: [],
  messageCount: 10,
  previousMessageCount: 8,
  unchangedMessages: 8,
  imagesBefore: 0,
  imagesAfter: 0,
  imagesDropped: 0,
  pruneFreedTokensEstimate: 0,
  sincePreviousRequestMs: 2_000,
  requestedTtlExceeded: false,
  tailTtlExceeded: false,
  thinkingPrefixRiskBlocks: 0,
  settledThinkingBlocks: 0,
  fingerprintMs: 0,
  promptTokens: 60_000,
  cacheRead: 2_000,
  cacheWrite: 0,
  comparison: "comparable",
  reprocessedPromptTokensEstimate: 58_000,
  costStatus: "unavailable",
  ttftMs: null,
  providerDurationMs: 1_000,
  ...overrides,
});

let clock = 1_000_000;
/** An API-route turn: 60K prompt, `cacheRead` of it from cache. */
const apiTurn = (
  cacheRead = 2_000,
  overrides: Partial<CacheWatchTurn> = {},
  reportOverrides: Partial<CacheUsageReport> = {},
): CacheWatchTurn => ({
  provider: "openai",
  model: "gpt-6.3-astra",
  modelName: "GPT-6.3 Astra",
  at: (clock += 5_000),
  usage: { inputTokens: 60_000 - cacheRead, outputTokens: 100, cacheRead },
  route: "api",
  report: report({ cacheRead, ...reportOverrides }),
  ...overrides,
});

function feed(watch: CacheWatch, turns: CacheWatchTurn[]) {
  return turns.map((turn) => watch.observe(turn));
}

describe("CacheWatch", () => {
  it("warns once after three unexpected low-reuse turns in a row", () => {
    const watch = new CacheWatch();
    const results = feed(watch, [apiTurn(), apiTurn(), apiTurn(), apiTurn(), apiTurn()]);
    expect(results.slice(0, 2)).toEqual([null, null]);
    expect(results[2]).toEqual({
      provider: "openai",
      model: "gpt-6.3-astra",
      modelName: "GPT-6.3 Astra",
      reusePercent: 3,
      turns: 3,
      promptTokens: 60_000,
    });
    expect(results.slice(3)).toEqual([null, null]);
  });

  it.each<[string, Partial<CacheUsageReport>]>([
    ["first request", { comparison: "first_request" }],
    ["compaction", { comparison: "compaction" }],
    ["route change", { comparison: "route_changed" }],
    ["unreported cache", { comparison: "cache_unreported" }],
    ["history edit", { changes: ["history"] }],
    ["tool prune", { changes: ["tool_prune"] }],
    ["settings change", { changes: ["request_settings"] }],
    ["TTL exceeded", { requestedTtlExceeded: true }],
    ["unknown cache read", { cacheRead: null }],
  ])("does not count an expected miss: %s", (_label, expected) => {
    const watch = new CacheWatch();
    expect(
      feed(watch, [
        apiTurn(),
        apiTurn(2_000, {}, expected),
        apiTurn(),
        apiTurn(2_000, {}, expected),
      ]),
    ).toEqual([null, null, null, null]);
    // The expected misses were neutral: the third counted miss still warns.
    expect(watch.observe(apiTurn())).not.toBeNull();
  });

  it("ignores turns without a report and small prompts", () => {
    const watch = new CacheWatch();
    const small = apiTurn(0, { usage: { inputTokens: 19_000, outputTokens: 1, cacheRead: 0 } });
    expect(
      feed(watch, [apiTurn(2_000, { report: undefined }), small, apiTurn(), apiTurn()]),
    ).toEqual([null, null, null, null]);
  });

  it("resets the streak on a healthy turn", () => {
    const watch = new CacheWatch();
    expect(feed(watch, [apiTurn(), apiTurn(), apiTurn(55_000), apiTurn(), apiTurn()])).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(watch.observe(apiTurn())).not.toBeNull();
  });

  it("restarts the streak and warns again for another model", () => {
    const watch = new CacheWatch();
    feed(watch, [apiTurn(), apiTurn(), apiTurn()]);
    const other = { model: "gpt-6.3-sol", modelName: "GPT-6.3 Sol" };
    const results = feed(watch, [
      apiTurn(2_000, other),
      apiTurn(2_000, other),
      apiTurn(2_000, other),
    ]);
    expect(results.slice(0, 2)).toEqual([null, null]);
    expect(results[2]).toMatchObject({ model: "gpt-6.3-sol" });
  });

  it("never warns for a provider without a billed cache or without a contract", () => {
    for (const provider of ["local", "palsu"]) {
      const watch = new CacheWatch();
      expect(
        feed(
          watch,
          [1, 2, 3, 4].map(() => apiTurn(0, { provider })),
        ),
      ).toEqual([null, null, null, null]);
    }
  });

  it("warns once per chat until a new chat starts", () => {
    const watch = new CacheWatch();
    expect(feed(watch, [apiTurn(), apiTurn(), apiTurn()])[2]).not.toBeNull();
    watch.reset();
    expect(feed(watch, [apiTurn(), apiTurn(), apiTurn()])).toEqual([null, null, null]);
    watch.newChat();
    expect(feed(watch, [apiTurn(), apiTurn(), apiTurn()])[2]).not.toBeNull();
  });

  describe("Claude Code route", () => {
    const ccTurn = (cacheRead: number, at: number, model = "claude-opus-5-5"): CacheWatchTurn => ({
      provider: "anthropic",
      model,
      at,
      usage: { inputTokens: 60_000 - cacheRead, outputTokens: 100, cacheRead },
      route: "claude_code",
    });

    it("counts misses between close turns of the same model", () => {
      const watch = new CacheWatch();
      const results = feed(
        watch,
        [0, 1, 2, 3].map((i) => ccTurn(1_000, i * 60_000)),
      );
      // The first turn has nothing to compare against.
      expect(results.slice(0, 3)).toEqual([null, null, null]);
      expect(results[3]).toMatchObject({ provider: "anthropic", modelName: "claude-opus-5-5" });
    });

    it("does not count a miss after a long gap, a compaction or a model switch", () => {
      const watch = new CacheWatch();
      const hour = 60 * 60_000;
      expect(watch.observe(ccTurn(1_000, 0))).toBeNull();
      expect(watch.observe(ccTurn(1_000, 60_000))).toBeNull(); // counted (1)
      expect(watch.observe(ccTurn(1_000, 60_000 + hour))).toBeNull(); // gap
      watch.noteCompaction();
      expect(watch.observe(ccTurn(1_000, 61_000 + hour))).toBeNull(); // compaction
      expect(watch.observe(ccTurn(1_000, 62_000 + hour, "claude-sonnet-5-5"))).toBeNull(); // switch
      expect(watch.observe(ccTurn(1_000, 63_000 + hour))).toBeNull(); // switch back
      expect(watch.observe(ccTurn(1_000, 64_000 + hour))).toBeNull(); // counted (1)
      expect(watch.observe(ccTurn(1_000, 65_000 + hour))).toBeNull(); // counted (2)
      expect(watch.observe(ccTurn(1_000, 66_000 + hour))).not.toBeNull(); // counted (3)
    });
  });
});
