import { describe, expect, it } from "vitest";
import { parseMcpInput, nameFromCommand, nameFromUrl } from "./parse-input.js";

function configs(text: string) {
  const r = parseMcpInput(text);
  if (!r.ok) throw new Error(r.error);
  return r.value.servers.map((s) => s.config);
}

describe("parseMcpInput", () => {
  it("adds every server in a Claude/Cursor mcpServers block", () => {
    expect(
      configs(`{
        "mcpServers": {
          "github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"], "env": { "GITHUB_TOKEN": "x" } },
          "notion": { "url": "https://mcp.notion.com/mcp" },
        }
      }`),
    ).toEqual([
      {
        name: "github",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-github"],
        env: { GITHUB_TOKEN: "x" },
      },
      { name: "notion", url: "https://mcp.notion.com/mcp" },
    ]);
  });

  it("reads VS Code servers blocks (top level and under mcp) with comments", () => {
    expect(
      configs(`{ // from the docs
        "servers": { "w": { "type": "http", "url": "https://w.dev/mcp" } }, "inputs": [] }`),
    ).toEqual([{ name: "w", url: "https://w.dev/mcp", transport: "http" }]);
    expect(
      configs(`{"mcp":{"servers":{"s":{"command":"uvx","args":["mcp-server-time"]}}}}`),
    ).toEqual([{ name: "s", command: "uvx", args: ["mcp-server-time"] }]);
  });

  it("reads Windsurf serverUrl and Gemini httpUrl", () => {
    expect(configs(`{"mcpServers":{"a":{"serverUrl":"https://a.dev/sse"}}}`)).toEqual([
      { name: "a", url: "https://a.dev/sse" },
    ]);
    expect(configs(`{"mcpServers":{"g":{"httpUrl":"https://g.dev/mcp"}}}`)).toEqual([
      { name: "g", url: "https://g.dev/mcp", transport: "http" },
    ]);
  });

  it("reads a bare map, a named snippet and a single entry", () => {
    expect(configs(`{"fetch":{"command":"uvx","args":["mcp-server-fetch"]}}`)[0]!.name).toBe(
      "fetch",
    );
    expect(
      configs(`"ctx": { "command": "npx", "args": ["-y", "@upstash/context7-mcp"] },`),
    ).toEqual([{ name: "ctx", command: "npx", args: ["-y", "@upstash/context7-mcp"] }]);
    expect(configs(`{"command":"npx","args":["-y","@upstash/context7-mcp"]}`)[0]!.name).toBe(
      "context7",
    );
    expect(configs(`{"name":"My Server","url":"https://x.dev/mcp"}`)[0]!.name).toBe("My-Server");
  });

  it("reads a Cursor install link", () => {
    const config = Buffer.from(
      JSON.stringify({ command: "npx", args: ["-y", "foo-mcp"] }),
    ).toString("base64");
    expect(
      configs(`cursor://anysphere.cursor-deeplink/mcp/install?name=foo&config=${config}`),
    ).toEqual([{ name: "foo", command: "npx", args: ["-y", "foo-mcp"] }]);
  });

  it("reads VS Code install links", () => {
    const entry = { name: "github", type: "http", url: "https://api.githubcopilot.com/mcp/" };
    expect(configs(`vscode:mcp/install?${encodeURIComponent(JSON.stringify(entry))}`)).toEqual([
      { name: "github", url: entry.url, transport: "http" },
    ]);
    const redirect = `https://insiders.vscode.dev/redirect/mcp/install?name=gh&config=${encodeURIComponent(
      JSON.stringify({
        command: "docker",
        args: ["run", "-i", "ghcr.io/github/github-mcp-server"],
      }),
    )}`;
    expect(configs(redirect)).toEqual([
      { name: "gh", command: "docker", args: ["run", "-i", "ghcr.io/github/github-mcp-server"] },
    ]);
  });

  it("accepts claude, ggcoder, codex and gemini add lines", () => {
    expect(configs("claude mcp add --transport http notion https://mcp.notion.com/mcp")).toEqual([
      { name: "notion", url: "https://mcp.notion.com/mcp", transport: "http" },
    ]);
    expect(configs("codex mcp add ctx -- npx -y @upstash/context7-mcp")[0]!.command).toBe("npx");
    expect(
      configs("codex mcp add f --url https://f.dev/mcp --bearer-token-env-var F_TOKEN"),
    ).toEqual([
      {
        name: "f",
        url: "https://f.dev/mcp",
        transport: "http",
        headers: { Authorization: "Bearer ${F_TOKEN}" },
      },
    ]);
    expect(configs("gemini mcp add -s user fs npx -y @mcp/fs")).toEqual([
      { name: "fs", command: "npx", args: ["-y", "@mcp/fs"] },
    ]);
  });

  it("turns a bare URL into an http server named from the host", () => {
    expect(configs("https://mcp.notion.com/mcp")).toEqual([
      { name: "notion", url: "https://mcp.notion.com/mcp", transport: "http" },
    ]);
    expect(configs("https://mcp.asana.com/sse")[0]!.transport).toBe("sse");
  });

  it("turns a bare launch command into a stdio server", () => {
    expect(configs("npx -y @foo/mcp-server-bar")).toEqual([
      { name: "bar", command: "npx", args: ["-y", "@foo/mcp-server-bar"] },
    ]);
    expect(configs("API_KEY=k uvx mcp-server-fetch")).toEqual([
      { name: "fetch", command: "uvx", args: ["mcp-server-fetch"], env: { API_KEY: "k" } },
    ]);
  });

  it("keeps the Roblox Windows .bat path intact and names it from its folder", () => {
    const bat = "C:\\Users\\Ken\\AppData\\Local\\Roblox\\mcp.bat";
    expect(configs(bat)).toEqual([{ name: "roblox", command: bat }]);
    expect(configs(`"${bat}" --stdio`)).toEqual([
      { name: "roblox", command: bat, args: ["--stdio"] },
    ]);
  });

  it("keeps the old `name <command|url>` form and strips a code fence", () => {
    expect(configs("playwright npx @playwright/mcp@latest")).toEqual([
      { name: "playwright", command: "npx", args: ["@playwright/mcp@latest"] },
    ]);
    expect(configs("```bash\n$ claude mcp add n https://n.dev/mcp\n```")[0]!.name).toBe("n");
  });

  it("explains what it couldn't read", () => {
    expect(parseMcpInput("")).toMatchObject({ ok: false });
    expect(parseMcpInput("notion")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Couldn't recognise"),
    });
    expect(parseMcpInput("{nope")).toMatchObject({
      ok: false,
      error: expect.stringContaining("JSON"),
    });
    expect(parseMcpInput(`{"mcpServers":{"x":{"args":[]}}}`)).toMatchObject({ ok: false });
  });
});

describe("name derivation", () => {
  it.each([
    [["npx", "@playwright/mcp@latest"], "playwright"],
    [["docker", "run", "-i", "--rm", "-e", "T", "ghcr.io/github/github-mcp-server"], "github"],
    [["uv", "--directory", "/p/weather", "run", "weather.py"], "weather"],
    [["python", "-m", "mcp_server_time"], "time"],
    [["node", "/Users/me/tools/notes/build/index.js"], "notes"],
    [["deno", "run", "-A", "jsr:@x/foo-mcp"], "foo"],
  ])("%j → %s", (argv, name) => {
    expect(nameFromCommand(argv)).toBe(name);
  });

  it("names URLs from the host", () => {
    expect(nameFromUrl("https://foo.workers.dev/mcp")).toBe("foo");
    expect(nameFromUrl("http://localhost:3000/mcp")).toBe("local");
  });
});
