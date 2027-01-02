import { providerCacheContract, type Usage } from "@kenkaiiii/gg-ai";
import type { CacheWarning } from "@kenkaiiii/gg-protocol";
import type { CacheUsageReport } from "./cache-diagnostics.js";

/** Smaller prompts cost little to resend, and some providers don't cache them at all. */
export const CACHE_WATCH_MIN_PROMPT_TOKENS = 20_000;
/** A turn reading at least this share of its prompt from cache is healthy. */
export const CACHE_WATCH_LOW_REUSE = 0.5;
/** Unexpected low-reuse turns in a row before the chat is warned. */
export const CACHE_WATCH_STREAK = 3;
/** Claude Code writes 1-hour cache entries; after a longer gap a miss is expected. */
const CLAUDE_CODE_CACHE_GAP_MS = 60 * 60_000;

export interface CacheWatchTurn {
  provider: string;
  model: string;
  /** Display name for the warning text; the model id when unknown. */
  modelName?: string;
  at: number;
  usage: Usage;
  /** `claude_code`: Claude Code sent the request, so there is no diagnostics report. */
  route: "api" | "claude_code";
  /** The diagnostics report for an API-route request; absent when none was prepared. */
  report?: CacheUsageReport;
}

interface SeenTurn {
  key: string;
  at: number;
  route: CacheWatchTurn["route"];
}

/**
 * Watches one chat's cache reuse and warns once per provider+model when the
 * cache keeps missing for no reason the session knows about (first request,
 * compaction, history or settings edits, an expired TTL, a model switch).
 * Pure: the session feeds it turns and decides what to do with a warning.
 */
export class CacheWatch {
  private last: SeenTurn | undefined;
  private compacted = false;
  private streakKey = "";
  private streak: { promptTokens: number; cacheRead: number }[] = [];
  private readonly warned = new Set<string>();

  /** History was compacted: the next turn's miss is expected. */
  noteCompaction(): void {
    this.compacted = true;
  }

  /** Same chat, new cache baseline (branch, plan build): keep the once-per-chat record. */
  reset(): void {
    this.last = undefined;
    this.compacted = false;
    this.streakKey = "";
    this.streak = [];
  }

  /** A different chat: it may warn again. */
  newChat(): void {
    this.reset();
    this.warned.clear();
  }

  observe(turn: CacheWatchTurn): CacheWarning | null {
    const key = `${turn.provider}\u0000${turn.model}`;
    const previous = this.last;
    const compacted = this.compacted;
    this.last = { key, at: turn.at, route: turn.route };
    this.compacted = false;
    if (key !== this.streakKey) {
      this.streakKey = key;
      this.streak = [];
    }

    const contract = providerCacheContract(turn.provider);
    if (!contract || contract.caching === "none") return null;

    const cacheRead = turn.usage.cacheRead ?? 0;
    const promptTokens = turn.usage.inputTokens + cacheRead + (turn.usage.cacheWrite ?? 0);
    if (promptTokens > 0 && cacheRead / promptTokens >= CACHE_WATCH_LOW_REUSE) {
      this.streak = [];
      return null;
    }
    if (promptTokens < CACHE_WATCH_MIN_PROMPT_TOKENS) return null;
    if (!unexpectedMiss(turn, key, previous, compacted)) return null;

    this.streak.push({ promptTokens, cacheRead });
    if (this.streak.length < CACHE_WATCH_STREAK || this.warned.has(key)) return null;
    this.warned.add(key);
    const window = this.streak.slice(-CACHE_WATCH_STREAK);
    const read = window.reduce((sum, t) => sum + t.cacheRead, 0);
    const total = window.reduce((sum, t) => sum + t.promptTokens, 0);
    return {
      provider: turn.provider,
      model: turn.model,
      modelName: turn.modelName ?? turn.model,
      reusePercent: Math.round((read / total) * 100),
      turns: window.length,
      promptTokens,
    };
  }
}

/** A miss nothing in the session explains: those are the ones worth a warning. */
function unexpectedMiss(
  turn: CacheWatchTurn,
  key: string,
  previous: SeenTurn | undefined,
  compacted: boolean,
): boolean {
  if (turn.route === "claude_code") {
    return (
      previous?.route === "claude_code" &&
      previous.key === key &&
      turn.at - previous.at < CLAUDE_CODE_CACHE_GAP_MS &&
      !compacted
    );
  }
  const report = turn.report;
  return (
    report !== undefined &&
    report.comparison === "comparable" &&
    report.changes.length === 0 &&
    !report.requestedTtlExceeded &&
    report.cacheRead !== null
  );
}
