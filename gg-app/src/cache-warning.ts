import type { CacheWarning } from "./agent";

/** The chat row shown when a chat's prompt cache keeps missing. */
export function cacheWarningText(warning: CacheWarning): string {
  const name = warning.modelName.trim() || warning.model;
  const reuse = Math.min(100, Math.max(0, Math.round(warning.reusePercent)));
  return (
    `Prompt caching isn't working for ${name}: only ${reuse}% of the last ${warning.turns} ` +
    "requests came from cache. Each step re-sends the whole conversation at full price, " +
    "so this chat will use up your plan or credits much faster than usual."
  );
}
