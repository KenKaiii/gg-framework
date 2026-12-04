import type * as ClaudeAgentSdk from "@anthropic-ai/claude-agent-sdk";

/**
 * The Claude agent SDK, loaded when a Claude Code run first needs it.
 *
 * Imported at the top of a module, it cost every daemon and every subagent
 * worker about 36 MB and 64 ms at boot, including the ones that never talk to
 * Claude Code. Types still come from the package with `import type`.
 */
export function claudeAgentSdk(): Promise<typeof ClaudeAgentSdk> {
  return import("@anthropic-ai/claude-agent-sdk");
}
