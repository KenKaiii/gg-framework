import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findForeignMcpServers } from "./import.js";

let home: string;

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-mcp-import-"));
});

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

async function put(rel: string[], content: string): Promise<void> {
  const file = path.join(home, ...rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

describe("findForeignMcpServers", () => {
  it("reads every app's config on macOS", async () => {
    const bat = "C:\\Users\\Ken\\AppData\\Local\\Roblox\\mcp.bat";
    await put(
      ["Library", "Application Support", "Claude", "claude_desktop_config.json"],
      JSON.stringify({ mcpServers: { Roblox_Studio: { command: bat, args: ["--stdio"] } } }),
    );
    await put(
      [".claude.json"],
      JSON.stringify({ mcpServers: { cc: { type: "http", url: "https://c.dev/mcp" } } }),
    );
    await put(
      [".cursor", "mcp.json"],
      JSON.stringify({ mcpServers: { cur: { command: "npx", args: ["x"] } } }),
    );
    await put(
      [".codeium", "windsurf", "mcp_config.json"],
      JSON.stringify({ mcpServers: { ws: { serverUrl: "https://w.dev/sse" } } }),
    );
    await put(
      ["Library", "Application Support", "Code", "User", "mcp.json"],
      `{
        // VS Code allows comments
        "servers": { "vs": { "type": "stdio", "command": "uvx", "args": ["mcp-server-time"], }, },
      }`,
    );
    await put(
      ["Library", "Application Support", "Code - Insiders", "User", "mcp.json"],
      JSON.stringify({ servers: { vsi: { url: "https://i.dev/mcp" } } }),
    );
    await put(
      [".gemini", "settings.json"],
      JSON.stringify({ theme: "x", mcpServers: { gem: { httpUrl: "https://g.dev/mcp" } } }),
    );

    const found = await findForeignMcpServers(home, "darwin", {});
    expect(found.map((f) => [f.app, f.name])).toEqual([
      ["claude-desktop", "Roblox_Studio"],
      ["claude-code", "cc"],
      ["cursor", "cur"],
      ["windsurf", "ws"],
      ["vscode", "vs"],
      ["vscode-insiders", "vsi"],
      ["gemini", "gem"],
    ]);
    expect(found[0]!.config).toEqual({ name: "Roblox_Studio", command: bat, args: ["--stdio"] });
    expect(found[3]!.config.url).toBe("https://w.dev/sse");
    expect(found[6]!.config).toEqual({ name: "gem", url: "https://g.dev/mcp", transport: "http" });
  });

  it("uses %APPDATA% on Windows and XDG on Linux", async () => {
    await put(
      ["Roaming", "Claude", "claude_desktop_config.json"],
      JSON.stringify({ mcpServers: { w: { command: "node" } } }),
    );
    await put(
      ["xdg", "Code", "User", "mcp.json"],
      JSON.stringify({ servers: { l: { command: "node" } } }),
    );
    const win = await findForeignMcpServers(home, "win32", { APPDATA: path.join(home, "Roaming") });
    expect(win.map((f) => f.name)).toEqual(["w"]);
    const linux = await findForeignMcpServers(home, "linux", {
      XDG_CONFIG_HOME: path.join(home, "xdg"),
    });
    expect(linux.map((f) => f.name)).toEqual(["l"]);
  });

  it("skips missing files, broken files and broken entries", async () => {
    await put([".cursor", "mcp.json"], "{not json");
    await put(
      [".gemini", "settings.json"],
      JSON.stringify({ mcpServers: { bad: { args: [] }, good: { command: "node" } } }),
    );
    const found = await findForeignMcpServers(home, "darwin", {});
    expect(found.map((f) => f.name)).toEqual(["good"]);
  });
});
