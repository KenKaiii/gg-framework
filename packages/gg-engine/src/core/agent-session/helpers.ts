import type { Message, Provider } from "@kenkaiiii/gg-ai";
import { getContextWindow, getToolResultCharLimit } from "@kenkaiiii/gg-core";
import os from "node:os";
import path from "node:path";

/**
 * A run whose tool calls fail more often than this is thrashing, not
 * progressing — refuse to extend its turn budget.
 */
export const TURN_EXTENSION_MAX_FAILURE_RATIO = 0.5;

// ── Tool-result policy ─────────────────────────────────────

/** Resolve the per-result cap passed to the agent loop for the active transport. */
export function resolveSessionToolResultCharLimit(
  model: string,
  provider: Provider,
  accountId?: string,
): number {
  return (
    getToolResultCharLimit(model, { provider, accountId }) ??
    Math.floor(getContextWindow(model, { provider, accountId }) * 3.5 * 0.3)
  );
}

// Bound parallel reads together; a fixed minimum can exceed an entire local window.
export function resolveSessionTurnToolResultCharLimit(
  model: string,
  provider: Provider,
  accountId?: string,
): number {
  const contextChars = getContextWindow(model, { provider, accountId }) * 3.5;
  return Math.max(1, Math.min(Math.floor(contextChars * 0.15), 240_000));
}

/** Marker the compactor prepends to the summary message it injects. */
/**
 * True when an assistant message ends a turn with tool calls still awaiting
 * their results. Inserting a user message there would orphan the tool_use
 * blocks and the provider rejects the next request.
 */
export function hasUnresolvedToolCalls(message: Message): boolean {
  if (typeof message.content === "string" || !Array.isArray(message.content)) return false;
  return message.content.some((part) => part.type === "tool_call");
}

/** Expand a leading `~` so `/import ~/.codex/...` works from any shell. */
export function resolveHomePath(filePath: string): string {
  if (filePath === "~") return os.homedir();
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}
