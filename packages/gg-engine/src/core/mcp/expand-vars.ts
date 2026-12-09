import type { MCPServerConfig } from "./types.js";

// `${VAR}`, `${VAR:-default}`, and VS Code's `${env:VAR}`. `${input:…}` is left alone.
const VAR_PATTERN = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

function expand(value: string, env: NodeJS.ProcessEnv, missing: Set<string>): string {
  return value.replace(VAR_PATTERN, (whole, name: string, fallback: string | undefined) => {
    const set = env[name];
    if (set !== undefined && set !== "") return set;
    if (fallback !== undefined) return fallback;
    if (set !== undefined) return set;
    missing.add(name);
    return whole;
  });
}

function expandRecord(
  record: Record<string, string> | undefined,
  env: NodeJS.ProcessEnv,
  missing: Set<string>,
): Record<string, string> | undefined {
  if (!record) return undefined;
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, expand(v, env, missing)]));
}

/**
 * Expand environment references in the parts of a server config that reach the
 * process or the network (command, args, env, url, headers), like Claude Code's
 * `.mcp.json`. The stored config is never rewritten; an unset variable without a
 * default stays literal and is reported in `missing`.
 */
export function expandServerVars(
  config: MCPServerConfig,
  env: NodeJS.ProcessEnv = process.env,
): { config: MCPServerConfig; missing: string[] } {
  const missing = new Set<string>();
  const live: MCPServerConfig = { ...config };
  if (config.command !== undefined) live.command = expand(config.command, env, missing);
  if (config.args) live.args = config.args.map((a) => expand(a, env, missing));
  if (config.env) live.env = expandRecord(config.env, env, missing);
  if (config.url !== undefined) live.url = expand(config.url, env, missing);
  if (config.headers) live.headers = expandRecord(config.headers, env, missing);
  return { config: live, missing: [...missing] };
}
