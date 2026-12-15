import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  PROVIDER_CACHE_CONTRACTS,
  environmentSecrets,
  providerCacheContract,
  redactText,
  type Provider,
} from "@kenkaiiii/gg-ai";
import {
  NotLoggedInError,
  getAuthStorageKeys,
  getDefaultModel,
  getModel,
  getModelsForProvider,
  type AuthStorage,
} from "@kenkaiiii/gg-core";

/** Requests a run needs before its reuse means anything: the first one only writes the cache. */
export const CACHE_CHECK_MIN_TURNS = 3;
/** Mean share of each later request read from cache for a pass. */
export const CACHE_CHECK_PASS_REUSE = 0.5;
const CACHE_CHECK_TIMEOUT_MS = 5 * 60_000;

export interface CacheCheckUsage {
  inputTokens: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface CacheRunEvaluation {
  verdict: "pass" | "fail" | "inconclusive";
  /** Mean share of each request after the first read from cache, 0-100; null without one. */
  reusePercent: number | null;
  turns: number;
}

/** Pass when, after the first request, requests read on average at least half their prompt from cache. */
export function evaluateCacheRun(turns: readonly CacheCheckUsage[]): CacheRunEvaluation {
  const ratios = turns.slice(1).flatMap((usage) => {
    const read = usage.cacheRead ?? 0;
    const prompt = usage.inputTokens + read + (usage.cacheWrite ?? 0);
    return prompt > 0 ? [read / prompt] : [];
  });
  const mean = ratios.length > 0 ? ratios.reduce((sum, r) => sum + r, 0) / ratios.length : null;
  const reusePercent = mean === null ? null : Math.round(mean * 100);
  if (turns.length < CACHE_CHECK_MIN_TURNS || mean === null) {
    return { verdict: "inconclusive", reusePercent, turns: turns.length };
  }
  return {
    verdict: mean >= CACHE_CHECK_PASS_REUSE ? "pass" : "fail",
    reusePercent,
    turns: turns.length,
  };
}

export interface CacheCheckTarget {
  provider: Provider;
  model: string;
  name: string;
}

/**
 * What `pnpm cache:check` tests: each live-checked provider's default model
 * (or, with `all`, every model of every provider that caches), plus `models`.
 * Throws on an unknown model id.
 */
export function cacheCheckTargets(options: {
  models?: readonly string[];
  all?: boolean;
}): CacheCheckTarget[] {
  const targets = new Map<string, CacheCheckTarget>();
  const add = (provider: Provider, model: string, name: string): void => {
    targets.set(`${provider}/${model}`, { provider, model, name });
  };
  for (const [id, contract] of Object.entries(PROVIDER_CACHE_CONTRACTS)) {
    const provider = id as Provider;
    if (options.all ? contract.caching === "none" : !contract.liveCheck) continue;
    const models = options.all ? getModelsForProvider(provider) : [getDefaultModel(provider)];
    for (const model of models) add(provider, model.id, model.name);
  }
  for (const id of options.models ?? []) {
    const model = getModel(id);
    if (!model) throw new Error(`Unknown model "${id}"`);
    add(model.provider, model.id, model.name);
  }
  return [...targets.values()];
}

/** Why `model` can't be checked on this machine, or null when it's signed in. */
export async function cacheCheckSkipReason(
  provider: Provider,
  model: string,
  auth: Pick<AuthStorage, "resolveCredentials" | "hasClaudeCodeLogin">,
): Promise<string | null> {
  if (providerCacheContract(provider)?.caching === "none") return "no billed prompt cache";
  if (provider === "anthropic" && (await auth.hasClaudeCodeLogin().catch(() => false))) {
    return null;
  }
  try {
    await auth.resolveCredentials(provider, { storageKeys: getAuthStorageKeys(provider, model) });
    return null;
  } catch (err) {
    return err instanceof NotLoggedInError ? "not signed in" : "sign-in could not be used";
  }
}

export interface CacheCheckRun extends CacheRunEvaluation {
  /** Why the run stopped early, redacted; absent when it finished. */
  error?: string;
}

const FILES: Record<string, string> = {
  "a.txt": "amber",
  "b.txt": "birch",
  "c.txt": "cobalt",
  "d.txt": "dune",
};

// ~8K tokens, so the first request clears every provider's minimum cacheable
// size (GLM never caches prompts near 4K tokens).
const REFERENCE = Array.from(
  { length: 400 },
  (_, i) => `Note ${i + 1}: reference padding for a prompt-cache test; it needs no action.`,
).join("\n");

const PROMPT =
  "Use the read tool on a.txt, b.txt, c.txt and d.txt, one file per reply and in that order " +
  "(never more than one tool call at a time). Then reply with the four words joined by spaces." +
  `\n\n<reference>\n${REFERENCE}\n</reference>`;

/**
 * Run a short tool loop through a real `AgentSession` (GG Coder's own system
 * prompt, tools and route, Claude Code included) and evaluate its cache reuse.
 * Costs a few small requests on the signed-in account.
 */
export async function runCacheCheck(options: {
  provider: Provider;
  model: string;
  timeoutMs?: number;
}): Promise<CacheCheckRun> {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gg-cache-check-"));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? CACHE_CHECK_TIMEOUT_MS);
  const turns: CacheCheckUsage[] = [];
  let error: string | undefined;
  try {
    await Promise.all(
      Object.entries(FILES).map(([name, text]) => fs.writeFile(path.join(cwd, name), text)),
    );
    const { AgentSession } = await import("./agent-session.js");
    const session = new AgentSession({
      provider: options.provider,
      model: options.model,
      cwd,
      transient: true,
      selfCorrectionHooks: false,
      signal: abort.signal,
    });
    try {
      await session.initialize();
      session.eventBus.on("turn_end", ({ stopReason, usage }) => {
        if (stopReason !== "error") turns.push({ ...usage });
      });
      session.eventBus.on("error", ({ error: failure }) => {
        error ??= failure.message;
      });
      await session.prompt(PROMPT);
    } finally {
      await session.dispose();
    }
  } catch (err) {
    error ??= abort.signal.aborted ? "timed out" : err instanceof Error ? err.message : String(err);
  } finally {
    clearTimeout(timer);
    await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
  const evaluation = evaluateCacheRun(turns);
  return error === undefined
    ? evaluation
    : { ...evaluation, error: redactText(error, { secrets: environmentSecrets(process.env) }) };
}

export type CacheCheckStatus = "PASS" | "FAIL" | "INCONCLUSIVE" | "ERROR" | "SKIPPED";

/** A run that stopped before it had enough requests is an ERROR, not a verdict. */
export function cacheCheckStatus(run: CacheCheckRun): CacheCheckStatus {
  if (run.verdict === "inconclusive") return run.error ? "ERROR" : "INCONCLUSIVE";
  return run.verdict === "pass" ? "PASS" : "FAIL";
}

/** One report line: status, model, reuse and why. */
export function formatCacheCheckRow(
  target: CacheCheckTarget,
  outcome: { skipped: string } | CacheCheckRun,
): string {
  const label = `${target.provider}/${target.model} (${target.name})`;
  if ("skipped" in outcome) return `${"SKIPPED".padEnd(12)} ${label}: ${outcome.skipped}`;
  const reuse = outcome.reusePercent === null ? "reuse unknown" : `reuse ${outcome.reusePercent}%`;
  const detail = `${reuse} over ${outcome.turns} requests${outcome.error ? `; ${outcome.error}` : ""}`;
  return `${cacheCheckStatus(outcome).padEnd(12)} ${label}: ${detail}`;
}
