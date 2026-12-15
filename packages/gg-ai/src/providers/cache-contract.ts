import type { Provider } from "../types.js";

/**
 * How a provider's prompt cache works on the route gg-ai drives:
 * - `explicit`: the request marks breakpoints (Anthropic `cache_control`).
 * - `implicit`: the server caches a repeated prefix on its own; the request only
 *   has to keep the prefix byte-stable and send the routing fields below.
 * - `none`: no billed prompt cache to protect (local servers), so a low cache
 *   read is never a fault.
 */
export type ProviderCaching = "explicit" | "implicit" | "none";

export interface ProviderCacheContract {
  caching: ProviderCaching;
  /** What this transport must send for the cache to hit (one line, for humans and tests). */
  requires: string;
  /** Whether `pnpm cache:check` tests this provider's default model when signed in. */
  liveCheck: boolean;
}

const APPEND_ONLY = "append-only messages and tools";

/**
 * One entry per provider registered in `stream.ts`. Adding a provider without
 * declaring how it caches fails to typecheck here and fails `cache-contract.test.ts`.
 */
export const PROVIDER_CACHE_CONTRACTS = {
  anthropic: {
    caching: "explicit",
    requires: `cache_control on the system prefix, the last tool and the last message; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  minimax: {
    caching: "explicit",
    requires: `cache_control breakpoints on its Anthropic-compatible API; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  openai: {
    caching: "implicit",
    requires:
      "Responses: session-id header, system prompt as the first developer input item (no top-level instructions), prompt_cache_key. Chat Completions GPT-5.6+: prompt_cache_key + prompt_cache_options",
    liveCheck: true,
  },
  xai: {
    caching: "implicit",
    requires: `prompt_cache_key + x-grok-conv-id header; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  moonshot: {
    caching: "implicit",
    requires: `prompt_cache_key; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  gemini: {
    caching: "implicit",
    requires: `stable systemInstruction, tools and contents prefix (implicit caching)`,
    liveCheck: true,
  },
  glm: {
    caching: "implicit",
    // Measured 2026-12-15: a 3.7K-token prompt never cached, 6.3K+ did.
    requires: `${APPEND_ONLY}; prompts under ~4-6K tokens are never cached`,
    liveCheck: true,
  },
  deepseek: { caching: "implicit", requires: APPEND_ONLY, liveCheck: true },
  xiaomi: { caching: "implicit", requires: APPEND_ONLY, liveCheck: true },
  sakana: { caching: "implicit", requires: APPEND_ONLY, liveCheck: true },
  openrouter: {
    caching: "implicit",
    requires: `${APPEND_ONLY}; the upstream model decides whether it caches`,
    liveCheck: true,
  },
  huggingface: {
    caching: "implicit",
    requires: `${APPEND_ONLY}; the backend serving the model decides whether it caches`,
    liveCheck: true,
  },
  opencode: {
    caching: "implicit",
    requires: `stable x-opencode-session header; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  "opencode-go": {
    caching: "implicit",
    requires: `stable x-opencode-session header; ${APPEND_ONLY}`,
    liveCheck: true,
  },
  local: {
    caching: "none",
    requires: "nothing: local servers bill no prompt cache and report no cache reads",
    liveCheck: false,
  },
} as const satisfies Record<Exclude<Provider, "palsu">, ProviderCacheContract>;

/** The cache contract for a provider id, or undefined for one gg-ai doesn't ship (test doubles, extensions). */
export function providerCacheContract(provider: string): ProviderCacheContract | undefined {
  return Object.hasOwn(PROVIDER_CACHE_CONTRACTS, provider)
    ? PROVIDER_CACHE_CONTRACTS[provider as keyof typeof PROVIDER_CACHE_CONTRACTS]
    : undefined;
}
