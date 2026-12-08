import fs from "node:fs/promises";
import path from "node:path";
import type { MCPServerConfig } from "./types.js";
import { parseForeignServer } from "./store.js";
import { parseJsonc } from "./jsonc.js";

export type ForeignApp =
  | "claude-desktop"
  | "claude-code"
  | "cursor"
  | "windsurf"
  | "vscode"
  | "vscode-insiders"
  | "gemini";

export const FOREIGN_APP_LABELS: Record<ForeignApp, string> = {
  "claude-desktop": "Claude Desktop",
  "claude-code": "Claude Code",
  cursor: "Cursor",
  windsurf: "Windsurf",
  vscode: "VS Code",
  "vscode-insiders": "VS Code Insiders",
  gemini: "Gemini CLI",
};

export interface ForeignMcpServer {
  app: ForeignApp;
  /** Name as GG Coder will store it (made safe from the app's own name). */
  name: string;
  config: MCPServerConfig;
  /** The file it was read from. */
  source: string;
}

interface ForeignSource {
  app: ForeignApp;
  file: string;
  /** Where the server map sits in the file. */
  key: "mcpServers" | "servers";
}

/** Each app's per-user MCP config file on this platform. */
export function foreignMcpSources(
  home: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): ForeignSource[] {
  // Per-user app data: Application Support on macOS, %APPDATA% on Windows, XDG on Linux.
  const appData =
    platform === "darwin"
      ? path.join(home, "Library", "Application Support")
      : platform === "win32"
        ? (env.APPDATA ?? path.join(home, "AppData", "Roaming"))
        : (env.XDG_CONFIG_HOME ?? path.join(home, ".config"));
  return [
    {
      app: "claude-desktop",
      file: path.join(appData, "Claude", "claude_desktop_config.json"),
      key: "mcpServers",
    },
    { app: "claude-code", file: path.join(home, ".claude.json"), key: "mcpServers" },
    { app: "cursor", file: path.join(home, ".cursor", "mcp.json"), key: "mcpServers" },
    {
      app: "windsurf",
      file: path.join(home, ".codeium", "windsurf", "mcp_config.json"),
      key: "mcpServers",
    },
    { app: "vscode", file: path.join(appData, "Code", "User", "mcp.json"), key: "servers" },
    {
      app: "vscode-insiders",
      file: path.join(appData, "Code - Insiders", "User", "mcp.json"),
      key: "servers",
    },
    { app: "gemini", file: path.join(home, ".gemini", "settings.json"), key: "mcpServers" },
  ];
}

async function readSource(source: ForeignSource): Promise<ForeignMcpServer[]> {
  let raw: unknown;
  try {
    raw = parseJsonc(await fs.readFile(source.file, "utf-8"));
  } catch {
    return []; // missing or unreadable: nothing to offer
  }
  if (!raw || typeof raw !== "object") return [];
  const map = (raw as Record<string, unknown>)[source.key];
  if (!map || typeof map !== "object" || Array.isArray(map)) return [];
  const found: ForeignMcpServer[] = [];
  for (const [name, entry] of Object.entries(map)) {
    const parsed = parseForeignServer(name, entry);
    if (!parsed.ok) continue;
    found.push({
      app: source.app,
      name: parsed.value.name,
      config: parsed.value,
      source: source.file,
    });
  }
  return found;
}

/**
 * MCP servers the user already set up in other apps (Claude Desktop, Claude
 * Code, Cursor, Windsurf, VS Code, Gemini CLI). Missing or broken files are
 * skipped. Nothing is saved or started here.
 */
export async function findForeignMcpServers(
  home: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ForeignMcpServer[]> {
  const lists = await Promise.all(foreignMcpSources(home, platform, env).map(readSource));
  return lists.flat();
}
