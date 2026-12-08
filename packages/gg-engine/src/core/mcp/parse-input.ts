import type { MCPServerConfig } from "./types.js";
import {
  parseMcpAddCommand,
  splitMcpCommandLine,
  type ParsedAddCommand,
  type Result,
} from "./parse-add-command.js";
import { parseForeignServer, sanitizeServerName } from "./store.js";
import { parseJsonc } from "./jsonc.js";

export interface ParsedMcpInput {
  servers: ParsedAddCommand[];
}

const UNRECOGNISED =
  "Couldn't recognise that. Paste a `claude mcp add …` line, the JSON from a server's docs, " +
  "an install link, a URL, or a launch command like `npx -y some-mcp-server`.";

const LAUNCHERS = new Set([
  "npx",
  "uvx",
  "bunx",
  "pnpm",
  "node",
  "python",
  "python3",
  "uv",
  "docker",
  "deno",
]);

/** Words that say nothing about which server it is; the name comes from elsewhere. */
const GENERIC_NAMES = new Set([
  "mcp",
  "server",
  "index",
  "main",
  "dist",
  "build",
  "src",
  "bin",
  "cli",
  "app",
  "out",
  "lib",
  "run",
  "start",
  "stdio",
]);

/**
 * Turn whatever a server's docs or installer hands the user into server
 * configs: Claude/Cursor/VS Code/Gemini JSON, a Cursor or VS Code install
 * link, a `claude|ggcoder|codex|gemini mcp add` line, a bare URL, or a bare
 * launch command (`npx -y foo`, `C:\…\mcp.bat`).
 */
export function parseMcpInput(text: string): Result<ParsedMcpInput, string> {
  const input = stripFence(text.trim());
  if (!input) return { ok: false, error: "Paste something to add." };

  if (input.startsWith("{") || /^"[^"]+"\s*:/.test(input)) return parseJsonInput(input);
  if (isInstallLink(input)) return parseInstallLink(input);

  const line = splitMcpCommandLine(input);
  if (!line.ok) return line;
  const { env, prefixed, args } = line.value;
  if (prefixed) return single(parseMcpAddCommand(input));
  if (args.length === 0) return { ok: false, error: UNRECOGNISED };

  if (args.length === 1 && /^https?:\/\/\S+$/i.test(args[0]!)) {
    return parseBareUrl(args[0]!);
  }
  if (isLauncher(args) || isPathLike(args[0]!)) return parseBareCommand(args, env);

  // Old no-prefix form: `name <command|url>` or `[flags] name -- command`.
  if (args.length === 1 && !args[0]!.startsWith("-")) return { ok: false, error: UNRECOGNISED };
  return single(parseMcpAddCommand(input));
}

function single(r: Result<ParsedAddCommand, string>): Result<ParsedMcpInput, string> {
  return r.ok ? { ok: true, value: { servers: [r.value] } } : r;
}

function stripFence(text: string): string {
  const fenced = /^```[\w-]*\s*\n([\s\S]*?)\n?```$/.exec(text);
  return (fenced ? fenced[1]! : text).trim().replace(/^\$\s+/, "");
}

// ── JSON ────────────────────────────────────────────────────────────────

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function looksLikeEntry(v: Record<string, unknown>): boolean {
  return ["command", "url", "serverUrl", "httpUrl"].some((k) => typeof v[k] === "string");
}

function parseJsonInput(input: string): Result<ParsedMcpInput, string> {
  let raw: unknown;
  try {
    raw = parseJsonc(input.startsWith("{") ? input : `{${input.replace(/,\s*$/, "")}}`);
  } catch {
    return { ok: false, error: "That looks like JSON but isn't valid JSON." };
  }
  if (!isObject(raw)) return { ok: false, error: UNRECOGNISED };

  const map = isObject(raw.mcpServers)
    ? raw.mcpServers
    : isObject(raw.servers)
      ? raw.servers
      : isObject(raw.mcp) && isObject(raw.mcp.servers)
        ? raw.mcp.servers
        : undefined;
  if (map) return entriesFromMap(map);
  if (looksLikeEntry(raw)) return entriesFromSingle(raw);
  if (Object.keys(raw).length > 0 && Object.values(raw).every(isObject)) {
    return entriesFromMap(raw);
  }
  return { ok: false, error: UNRECOGNISED };
}

function entriesFromMap(map: Record<string, unknown>): Result<ParsedMcpInput, string> {
  const servers: ParsedAddCommand[] = [];
  for (const [name, entry] of Object.entries(map)) {
    const parsed = parseForeignServer(name, entry);
    if (!parsed.ok) return parsed;
    servers.push({ config: parsed.value });
  }
  if (servers.length === 0) return { ok: false, error: "That JSON has no servers in it." };
  return { ok: true, value: { servers } };
}

function entriesFromSingle(
  entry: Record<string, unknown>,
  name?: string,
): Result<ParsedMcpInput, string> {
  const given = name ?? (typeof entry.name === "string" ? entry.name : undefined);
  const parsed = parseForeignServer(given ?? nameForEntry(entry), entry);
  if (!parsed.ok) return parsed;
  return { ok: true, value: { servers: [{ config: parsed.value }] } };
}

function nameForEntry(entry: Record<string, unknown>): string {
  const url = [entry.url, entry.serverUrl, entry.httpUrl].find((u) => typeof u === "string");
  if (typeof url === "string") return nameFromUrl(url);
  const args = Array.isArray(entry.args) ? entry.args.filter((a) => typeof a === "string") : [];
  return nameFromCommand([String(entry.command ?? ""), ...args]);
}

// ── Install links ───────────────────────────────────────────────────────

function isInstallLink(input: string): boolean {
  return (
    /^cursor:\/\//i.test(input) ||
    /^vscode(-insiders)?:/i.test(input) ||
    /^https?:\/\/(insiders\.)?vscode\.dev\/redirect/i.test(input)
  );
}

function decodeConfig(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // URLSearchParams turned base64 `+` into spaces.
    return JSON.parse(Buffer.from(value.replace(/ /g, "+"), "base64").toString("utf-8"));
  }
}

function parseInstallLink(input: string): Result<ParsedMcpInput, string> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, error: "That install link isn't a valid URL." };
  }
  const nested = url.searchParams.get("url");
  if (nested && isInstallLink(nested)) return parseInstallLink(nested);
  const name = url.searchParams.get("name") ?? undefined;
  const config = url.searchParams.get("config");
  let raw: unknown;
  try {
    // `vscode:mcp/install?{json}` carries the whole entry (name included) as the query.
    raw = config ? decodeConfig(config) : JSON.parse(decodeURIComponent(url.search.slice(1)));
  } catch {
    return { ok: false, error: "Couldn't read the server config in that install link." };
  }
  if (!isObject(raw)) return { ok: false, error: "That install link has no server config." };
  return entriesFromSingle(raw, name);
}

// ── Bare URL / command ──────────────────────────────────────────────────

function parseBareUrl(raw: string): Result<ParsedMcpInput, string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: `"${raw}" isn't a valid URL.` };
  }
  const config: MCPServerConfig = {
    name: nameFromUrl(raw),
    url: raw,
    transport: /\/sse\/?$/i.test(url.pathname) ? "sse" : "http",
  };
  return { ok: true, value: { servers: [{ config }] } };
}

function isLauncher(args: string[]): boolean {
  const first = args[0]!.toLowerCase();
  if (first === "pnpm") return args[1] === "dlx";
  return LAUNCHERS.has(first);
}

function isPathLike(token: string): boolean {
  return /^([A-Za-z]:[\\/]|\\\\|\/|~[\\/])/.test(token) || /\.(exe|bat|cmd|sh)$/i.test(token);
}

function parseBareCommand(
  args: string[],
  env: Record<string, string>,
): Result<ParsedMcpInput, string> {
  const config: MCPServerConfig = { name: nameFromCommand(args), command: args[0]! };
  if (args.length > 1) config.args = args.slice(1);
  if (Object.keys(env).length > 0) config.env = env;
  return { ok: true, value: { servers: [{ config }] } };
}

// ── Name derivation ─────────────────────────────────────────────────────

const FALLBACK_NAME = "mcp-server";

function finalName(name: string): string {
  return sanitizeServerName(name.toLowerCase()) || FALLBACK_NAME;
}

/** `mcp.notion.com` → notion, `foo.workers.dev` → foo. */
export function nameFromUrl(raw: string): string {
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    return FALLBACK_NAME;
  }
  if (host === "localhost" || /^[\d.]+$/.test(host) || host.startsWith("[")) return "local";
  const labels = host.split(".");
  if (labels.length > 1) labels.pop();
  const meaningful = labels.find((l) => !["mcp", "api", "www", "server", "app"].includes(l));
  return finalName(meaningful ?? labels[0] ?? FALLBACK_NAME);
}

const DOCKER_VALUE_FLAGS = new Set([
  "-e",
  "--env",
  "--env-file",
  "-v",
  "--volume",
  "--mount",
  "--name",
  "-p",
  "--publish",
  "--network",
  "-w",
  "--workdir",
  "-u",
  "--user",
  "--platform",
  "--entrypoint",
]);
const VALUE_FLAGS = new Set(["--from", "--with", "--directory", "-p", "--package", "--python"]);
const SUBCOMMANDS = new Set(["run", "dlx", "exec"]);

/** `npx -y @foo/mcp-server-bar` → bar, `…\Roblox\mcp.bat` → roblox. */
export function nameFromCommand(argv: string[]): string {
  const [command = "", ...rest] = argv;
  const launcher = command.toLowerCase();
  if (!LAUNCHERS.has(launcher)) return finalName(nameFromPackage(command));

  const valueFlags = launcher === "docker" ? DOCKER_VALUE_FLAGS : VALUE_FLAGS;
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i]!;
    if (tok.startsWith("-")) {
      if (/^python3?$/.test(launcher) && tok === "-m" && rest[i + 1]) {
        return finalName(nameFromPackage(rest[i + 1]!));
      }
      if (valueFlags.has(tok) && !tok.includes("=")) i++;
      continue;
    }
    if (SUBCOMMANDS.has(tok)) continue;
    return finalName(nameFromPackage(tok));
  }
  return FALLBACK_NAME;
}

function stripMcpWords(name: string): string {
  return name
    .replace(/^(mcp[-_]server[-_]|mcp[-_]|server[-_])/i, "")
    .replace(/([-_]mcp[-_]server|[-_]mcp|[-_]server)$/i, "");
}

function nameFromPackage(token: string): string {
  let t = token.replace(/^(npm|jsr):/, "");
  // Version or docker tag: `pkg@1.2`, `@scope/pkg@latest`, `image:tag`.
  t = t.replace(/(.)@[^/\\]*$/, "$1").replace(/:[\w.-]+$/, "");
  const parts = t.split(/[\\/]/).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!.replace(/^@/, "").replace(/\.(m?js|cjs|ts|py|exe|bat|cmd|sh|ps1)$/i, "");
    const stripped = stripMcpWords(part);
    if (stripped && !GENERIC_NAMES.has(stripped.toLowerCase()) && !/^[A-Za-z]:$/.test(part)) {
      return stripped;
    }
  }
  return FALLBACK_NAME;
}
