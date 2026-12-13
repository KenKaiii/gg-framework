import type { Provider } from "@kenkaiiii/gg-ai";
import { getContextWindow, getModel, usesOpenAICodexTransport } from "@kenkaiiii/gg-core";

export const DEFAULT_COMPACTION_THRESHOLD = 0.85;
const CODEX_COMPACTION_THRESHOLD = 0.9;

/**
 * Caps on the context window used for compaction TRIGGERING, per provider.
 *
 * The trigger is `threshold × min(contextWindow, cap)`. A cap moves only when
 * compaction summarizes; the model's true window still governs hard limits
 * (request size, output budgets), and min() keeps a smaller advertised window
 * authoritative — a cap never raises a trigger.
 *
 * Every entry below needs evidence of ONE of these, cited inline:
 *
 *   - a hard input limit below the advertised window;
 *   - measured slow turns (re-prefill without prompt caching);
 *   - a price tier that reprices the WHOLE request once the prompt crosses a
 *     size, so every turn past it costs more;
 *   - the vendor's own agent compacting this model earlier on the same route.
 *
 * "uncapped" needs evidence too: automatic prompt caching with cheap cache
 * hits and no long-context tier, or measured fast turns at large sizes.
 * Providers with no evidence either way keep {@link DEFAULT_LATENCY_WINDOW_CAP}.
 */
const PROVIDER_WINDOW_CAPS: Partial<Record<Provider, number | "uncapped">> = {
  // Measured: TTFT 1.1s <50K → 3.6s at 700K–1M, ~100% cache reads over
  // 26,000+ turns (session logs, 2026-10). Haiku API has its own price line.
  anthropic: "uncapped",
  // API keys only: crossing 272K can reprice the whole request. ChatGPT uses the Codex window.
  openai: 272_000,
  // Measured slow: every turn re-prefilled the whole context on the Coding
  // Plan endpoint at ~3–5K tok/s (2026-09-22 sidecar log: 44–68s TTFT at 213K).
  glm: 176_000,
  // DeepSeek's own agent compacts at 80% of a 1M window with no cap
  // (deepseek-harness packages/compaction: ratio 0.8, DEFAULT_CONTEXT_WINDOW
  // 1_000_000). Automatic prefix caching, hits ~1/50 of a miss (pi models:
  // cacheRead 0.006 vs input 0.30), no long-context surcharge.
  deepseek: "uncapped",
  // Kimi K3: automatic caching, hit $0.30 vs miss $3.00, no long-context tier
  // (platform.kimi.ai pricing, via CodeWhale pricing.rs). Kimi For Coding
  // (K2.8 Preview) serves up to 1M (kimi.com/code/docs).
  moonshot: "uncapped",
  // Measured slow past 200K: mimo-v2.6-pro TTFT p50 4.1s at 50–100K, 7.3s at
  // 150–200K, 12.5s at 200–250K (2,377 turns, session logs 2026-10/11), even
  // with 95–100% cache reads. Trigger 170K keeps turns under the cliff.
  xiaomi: 200_000,
  // M3.1 Flash has no M3 price guard (platform.minimax.io/docs/pricing/overview).
  minimax: "uncapped",
  // AI Studio API, not Code Assist: use the ordinary default except for Pro's price line.
  gemini: "uncapped",
  // Price line: xAI bills the WHOLE request at 2× ($4 / $1 cached / $12) once a
  // grok-4.7 prompt reaches 200K tokens (docs.x.ai/developers/pricing;
  // CodeWhale pricing.rs GROK_4_6_LONG_CONTEXT_THRESHOLD = 200_000). Trigger
  // 170K stays under the line.
  xai: 200_000,
};

// Undocumented routes (Sakana, gateways and local endpoints) have no common cache guarantee.
const DEFAULT_LATENCY_WINDOW_CAP = 400_000;

/**
 * Default absolute trigger outside ChatGPT plans (settings
 * `compactAtTokens` overrides it; set it higher to compact later). Measured on
 * claude-opus-5-5, 122K turns with ~100% cache reads: TTFT p50 1.1s <50K,
 * 1.9s at 200K, 2.8s at 400K, then 4.0–4.4s from 500K. gpt-6-astra (3.6s →
 * 6.6s by 200K) and mimo-v2.6-pro rise the same way, so the curve is not
 * Anthropic-specific. Replaying 11,766 real Anthropic turns: trigger 850K →
 * 400K cuts TTFT p50 2.74s → 1.99s for ~2 extra summaries per 1,000 turns.
 * Providers whose own cap is lower (OpenAI, GLM, xAI, Gemini, Xiaomi, …) are
 * unaffected — min() keeps the smaller trigger.
 */
export const DEFAULT_COMPACT_AT_TOKENS = 400_000;

/** The effective trigger window cap for a provider (and model), if one applies. */
export function resolveLatencyWindowCap(
  provider: Provider,
  model?: string,
  claudeCode = false,
): number | undefined {
  // Haiku API jumps 5× above 100K (platform.claude.com/docs/en/about-claude/pricing).
  if (provider === "anthropic" && model === "claude-haiku-5-5" && !claudeCode) return 100_000;
  // Only M3 doubles past 512K (platform.minimax.io/docs/pricing/overview).
  if (provider === "minimax" && model === "MiniMax-M3") return 512_000;
  // Pro reprices the whole prompt (ai.google.dev/gemini-api/docs/pricing).
  if (provider === "gemini" && model === "gemini-3.1-pro-preview") return 200_000;
  // Qwen Code's 85% of 1M and OpenRouter's cheap cache hits apply to this snapshot only.
  if (provider === "openrouter" && model === "qwen/qwen3.8-max-0902") return undefined;
  const rule = PROVIDER_WINDOW_CAPS[provider];
  return rule === "uncapped" ? undefined : (rule ?? DEFAULT_LATENCY_WINDOW_CAP);
}

export interface CompactionPolicy {
  threshold: number;
  targetTokens: number;
  policyKey: string;
}

interface CompactionPolicyOptions {
  provider: Provider;
  model: string;
  contextWindow: number;
  threshold?: number;
  /** Absolute trigger ceiling (settings `compactAtTokens`). The trigger is
   *  min(threshold × window, compactAtTokens). Compaction collapses history to a summary plus
   *  a small recent tail, so the context lands far below this target and the
   *  trigger does not re-fire on the next turn. */
  compactAtTokens?: number;
  accountId?: string;
  claudeCode?: boolean;
  approvedPlanPath?: string;
}

export function outputCapForRequest(
  options: Omit<CompactionPolicyOptions, "contextWindow" | "approvedPlanPath"> & {
    maxTokens: number;
  },
): number {
  const { targetTokens } = resolveCompactionPolicy({
    ...options,
    contextWindow: getContextWindow(options.model, options),
  });
  // Codex's smaller route window limits input only; output fits in the model's total window.
  const totalWindow = getContextWindow(options.model, { provider: options.provider });
  const ceiling = getModel(options.model)?.maxOutputTokens ?? options.maxTokens;
  return Math.max(1, Math.min(options.maxTokens, ceiling, totalWindow - targetTokens));
}

export function resolveCompactionPolicy(options: CompactionPolicyOptions): CompactionPolicy {
  const codex = usesOpenAICodexTransport(options);
  const configured = options.threshold ?? DEFAULT_COMPACTION_THRESHOLD;
  let threshold = configured > 0 && configured < 1 ? configured : DEFAULT_COMPACTION_THRESHOLD;
  // GG persists 0.85 even when unset. Codex uses 90%, or a lower user limit.
  if (
    codex &&
    (threshold === DEFAULT_COMPACTION_THRESHOLD || threshold > CODEX_COMPACTION_THRESHOLD)
  ) {
    threshold = CODEX_COMPACTION_THRESHOLD;
  }
  const latencyCap = codex
    ? undefined
    : resolveLatencyWindowCap(options.provider, options.model, options.claudeCode);
  // The trigger fires against the latency-capped window when one applies —
  // min() keeps a provider-declared window smaller than the cap authoritative.
  const effectiveWindow = latencyCap
    ? Math.min(options.contextWindow, latencyCap)
    : options.contextWindow;
  // Codex ModelInfo::auto_compact_token_limit uses integer division before applying lower limits.
  const windowTarget = Math.max(
    1,
    codex && threshold === CODEX_COMPACTION_THRESHOLD
      ? Math.floor((effectiveWindow * 9) / 10)
      : Math.ceil(effectiveWindow * threshold),
  );
  const defaultLimit = codex ? windowTarget : DEFAULT_COMPACT_AT_TOKENS;
  const absoluteTarget =
    options.compactAtTokens !== undefined &&
    Number.isFinite(options.compactAtTokens) &&
    options.compactAtTokens > 0
      ? Math.ceil(options.compactAtTokens)
      : defaultLimit;
  const targetTokens = Math.min(windowTarget, absoluteTarget);
  const transport = codex
    ? "codex_oauth"
    : options.provider === "anthropic" && options.claudeCode
      ? "claude_code"
      : "public_api";
  return {
    threshold,
    targetTokens,
    policyKey: JSON.stringify({
      provider: options.provider,
      model: options.model,
      transport,
      contextWindow: effectiveWindow,
      threshold,
      approvedPlanPath: options.approvedPlanPath ?? null,
      ...(absoluteTarget < windowTarget ? { compactAtTokens: absoluteTarget } : {}),
    }),
  };
}
