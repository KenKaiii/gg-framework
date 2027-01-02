import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadServers } from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";
import type { McpAddedServer, McpImportSource } from "@kenkaiiii/gg-protocol";
import type { SessionRouteContext } from "./route-context.js";
import type * as McpRows from "./mcp-rows.js";
import { buildMcpRows } from "./mcp-rows.js";

vi.mock("./mcp-rows.js", async (importActual) => ({
  ...(await importActual<typeof McpRows>()),
  probeMcp: vi.fn(async () => ({ ok: true, toolCount: 2 })),
  buildMcpRows: vi.fn(),
}));

const { handleMcpRoutes } = await import("./mcp-routes.js");

let home: string;
let project: string;
let base: string;
let server: http.Server;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
const trustProject = vi.fn(async () => {});
const syncMcpServer = vi.fn(async () => new Map());

beforeAll(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-mcp-routes-home-"));
  project = await fs.mkdtemp(path.join(os.tmpdir(), "gg-mcp-routes-proj-"));
  // os.homedir() reads these, so ~/.gg and other apps' configs stay in the temp home.
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  const ctx = {
    host: "127.0.0.1",
    cwd: project,
    sessionId: "s1",
    paths: { settingsFile: path.join(home, ".gg", "settings.json") },
    session: { trustProject },
    syncMcpServer,
  } as unknown as SessionRouteContext;
  server = http.createServer((req, res) => {
    if (!handleMcpRoutes(ctx, req, res, req.url ?? "/", req.method ?? "GET")) {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await fs.rm(path.join(project, ".gg"), { recursive: true, force: true });
  await fs.rm(path.join(home, ".cursor"), { recursive: true, force: true });
  vi.clearAllMocks();
});

afterAll(async () => {
  server.close();
  process.env.HOME = saved.HOME;
  process.env.USERPROFILE = saved.USERPROFILE;
  await fs.rm(home, { recursive: true, force: true });
  await fs.rm(project, { recursive: true, force: true });
});

async function post<T>(route: string, body: unknown): Promise<{ status: number; body: T }> {
  const r = await fetch(`${base}${route}`, { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as T };
}

describe("GET /mcp", () => {
  it("retries only the servers that answered the Settings probe", async () => {
    const row = {
      kind: "http",
      scope: "project",
      toolCount: 1,
      summary: "http://localhost",
    } as const;
    syncMcpServer.mockResolvedValueOnce(new Map([["s1", { connected: false, removed: false }]]));
    vi.mocked(buildMcpRows).mockResolvedValueOnce([
      { ...row, name: "back", ok: true },
      { ...row, name: "down", ok: false },
    ]);
    const r = await fetch(`${base}/mcp?cwd=${encodeURIComponent(project)}`);
    expect((await r.json()).servers).toMatchObject([
      { name: "back", ok: false, error: expect.stringContaining("couldn't reconnect") },
      { name: "down", ok: false },
    ]);
    expect(syncMcpServer).toHaveBeenCalledExactlyOnceWith("back", {
      scope: "project",
      cwd: project,
    });
  });
});

describe("POST /mcp/add", () => {
  it("adds every server in a pasted JSON block", async () => {
    const line = JSON.stringify({
      mcpServers: { a: { command: "npx", args: ["a-mcp"] }, b: { url: "https://b.dev/mcp" } },
    });
    const r = await post<{ name: string; toolCount: number; added: McpAddedServer[] }>("/mcp/add", {
      line,
      scope: "project",
      cwd: project,
    });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe("a");
    expect(r.body.toolCount).toBe(2);
    expect(r.body.added.map((a) => [a.name, a.ok, a.connected])).toEqual([
      ["a", true, true],
      ["b", true, true],
    ]);
    expect((await loadServers(project)).map((s) => s.config.name).sort()).toEqual(["a", "b"]);
    expect(trustProject).toHaveBeenCalledTimes(1);
    expect(syncMcpServer).toHaveBeenCalledWith("b");
  });

  it("keeps a Windows path and still accepts the old command line", async () => {
    const bat = "C:\\Users\\Ken\\Roblox\\mcp.bat";
    const r = await post<{ name: string }>("/mcp/add", {
      line: bat,
      scope: "project",
      cwd: project,
    });
    expect(r.body.name).toBe("roblox");
    expect((await loadServers(project))[0]!.config.command).toBe(bat);
    const old = await post<{ name: string }>("/mcp/add", {
      line: "claude mcp add n https://n.dev/mcp",
      scope: "project",
      cwd: project,
    });
    expect(old.body.name).toBe("n");
  });

  it("explains input it can't read", async () => {
    const r = await post<{ error: string }>("/mcp/add", {
      line: "notion",
      scope: "project",
      cwd: project,
    });
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("Couldn't recognise");
  });
});

describe("MCP import routes", () => {
  async function cursorConfig(servers: Record<string, unknown>): Promise<void> {
    await fs.mkdir(path.join(home, ".cursor"), { recursive: true });
    await fs.writeFile(
      path.join(home, ".cursor", "mcp.json"),
      JSON.stringify({ mcpServers: servers }),
    );
  }

  it("lists other apps' servers and marks ones already added", async () => {
    await cursorConfig({
      x: { command: "npx", args: ["-y", "x-mcp"] },
      y: { url: "https://y.dev/mcp" },
    });
    await post("/mcp/add", { line: "y https://other.dev/mcp", scope: "project", cwd: project });
    const r = await fetch(`${base}/mcp/import-sources?cwd=${encodeURIComponent(project)}`);
    const { sources } = (await r.json()) as { sources: McpImportSource[] };
    expect(sources).toEqual([
      {
        app: "cursor",
        apps: ["Cursor"],
        name: "x",
        kind: "stdio",
        summary: "npx -y x-mcp",
        added: false,
      },
      {
        app: "cursor",
        apps: ["Cursor"],
        name: "y",
        kind: "http",
        summary: "https://y.dev/mcp",
        added: true,
      },
    ]);
  });

  it("imports by name from the app's own file, never replacing an existing server", async () => {
    await cursorConfig({
      x: { command: "npx", args: ["-y", "x-mcp"] },
      y: { url: "https://y.dev/mcp" },
    });
    await post("/mcp/add", { line: "y https://mine.dev/mcp", scope: "project", cwd: project });
    trustProject.mockClear();
    const r = await post<{ results: McpAddedServer[] }>("/mcp/import", {
      items: [
        { app: "cursor", name: "x" },
        { app: "cursor", name: "y" },
        { app: "cursor", name: "gone" },
      ],
      scope: "project",
      cwd: project,
    });
    expect(r.status).toBe(200);
    expect(r.body.results.map((x) => [x.name, x.ok])).toEqual([
      ["x", true],
      ["y", false],
      ["gone", false],
    ]);
    const servers = await loadServers(project);
    expect(servers.find((s) => s.config.name === "x")?.config.args).toEqual(["-y", "x-mcp"]);
    expect(servers.find((s) => s.config.name === "y")?.config.url).toBe("https://mine.dev/mcp");
    expect(trustProject).toHaveBeenCalledWith(project);
  });

  it("rejects an empty import", async () => {
    const r = await post<{ error: string }>("/mcp/import", { items: [], scope: "global" });
    expect(r.status).toBe(400);
  });
});
