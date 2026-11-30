// Tool wording shared by the chat rows: safety-block reasons and file names.

/** Plain words for each safety-block rule (packages/ggcoder core guards). */
const SAFETY_RULES: Record<string, string> = {
  "malicious-package": "known malware",
  "known-vulnerability": "serious known flaw",
  "release-age": "too new to trust yet",
  typosquat: "lookalike name",
  "provenance-downgrade": "unsigned release",
  "secret-exfil": "would send secrets",
  "secret-literal-exfil": "would send a key",
  "exfil-host": "data-collection site",
  "dns-exfil": "would leak data",
  "ai-cli-bypass": "AI tool, safety off",
  "auto-run-config": "turns on auto-run",
  "gg-auth-write": "your login file",
  "pipe-to-shell": "runs downloaded code",
  "reverse-shell": "remote control",
  "lookalike-host": "lookalike address",
  "terminal-tricks": "hidden characters",
  "installed-malware": "infected package",
};

/** Plain words for a safety rule (the chat's safety notice). */
export function safetyRuleReason(rule: string): string {
  return SAFETY_RULES[rule] ?? "safety rule";
}

/**
 * Last path segment, for BOTH separators. The webview has no `node:path`, and
 * splitting on "/" alone left every Windows path (`C:\repo\src\a.ts`) as one
 * segment — so tool rows showed the whole absolute path instead of the file
 * name.
 */
export function basename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}
