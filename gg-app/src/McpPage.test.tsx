// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  addMcpServer,
  importMcpServers,
  listMcpImportSources,
  listMcpServers,
  type McpImportSource,
  type McpServerRow,
} from "./agent";
import { McpPage, addedSummary } from "./McpPage";
import { toast } from "./toast";

vi.mock("./agent", () => ({
  openUrl: vi.fn(),
  addMcpServer: vi.fn(),
  listMcpServers: vi.fn(),
  loginMcpServer: vi.fn(),
  removeMcpServer: vi.fn(),
  listMcpImportSources: vi.fn(async () => []),
  importMcpServers: vi.fn(),
  subscribe: vi.fn(() => () => {}),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./toast", () => ({ toast: vi.fn() }));

const listMcpServersMock = vi.mocked(listMcpServers);

const SERVER: McpServerRow = {
  name: "github",
  scope: "global",
  ok: true,
  toolCount: 12,
  kind: "http",
  summary: "https://example.test/mcp",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("McpPage", () => {
  it("says the list couldn't be fetched instead of 'No MCP's configured', and retries", async () => {
    // Mount lists twice (initial + scope effect); both fail.
    listMcpServersMock.mockRejectedValue(new Error("daemon down"));

    render(<McpPage />);

    expect(await screen.findByText("Couldn't reach the agent to list servers.")).toBeTruthy();
    expect(screen.queryByText(/No MCP.s configured/)).toBeNull();

    listMcpServersMock.mockResolvedValue([SERVER]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("github")).toBeTruthy();
    expect(screen.queryByText("Couldn't reach the agent to list servers.")).toBeNull();
  });
});

describe("adding and importing", () => {
  const SOURCES: McpImportSource[] = [
    {
      app: "claude-desktop",
      apps: ["Claude Desktop", "Cursor"],
      name: "Roblox_Studio",
      kind: "stdio",
      summary: "C:\\Users\\Ken\\Roblox\\mcp.bat --stdio",
      added: false,
    },
    {
      app: "cursor",
      apps: ["Cursor"],
      name: "ctx",
      kind: "stdio",
      summary: "npx ctx",
      added: false,
    },
    {
      app: "cursor",
      apps: ["Cursor"],
      name: "github",
      kind: "http",
      summary: "https://g",
      added: true,
    },
  ];

  it("toasts every server a multi-server paste added", async () => {
    listMcpServersMock.mockResolvedValue([]);
    vi.mocked(addMcpServer).mockResolvedValue({
      ok: true,
      name: "a",
      connected: true,
      toolCount: 2,
      added: [
        { name: "a", ok: true, connected: true, toolCount: 2 },
        { name: "b", ok: true, connected: true, toolCount: 1 },
      ],
    });
    render(<McpPage />);
    const box = screen.getByRole("textbox", { name: "MCP server to add" });
    fireEvent.change(box, { target: { value: '{"mcpServers":{"a":{},"b":{}}}' } });
    fireEvent.click(screen.getByRole("button", { name: "Add server" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added "a", "b".', "success"));
  });

  it("lists other apps' servers with what they run, and imports one or all", async () => {
    listMcpServersMock.mockResolvedValue([]);
    vi.mocked(listMcpImportSources).mockResolvedValue(SOURCES);
    vi.mocked(importMcpServers).mockResolvedValue([
      { name: "Roblox_Studio", ok: true, connected: true, toolCount: 5 },
    ]);
    render(<McpPage />);
    expect(await screen.findByText("C:\\Users\\Ken\\Roblox\\mcp.bat --stdio")).toBeTruthy();
    expect(screen.getByText(/From Claude Desktop and Cursor/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import github" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Import Roblox_Studio" }));
    await waitFor(() =>
      expect(importMcpServers).toHaveBeenCalledWith(
        [{ app: "claude-desktop", name: "Roblox_Studio" }],
        "global",
        undefined,
      ),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Added "Roblox_Studio" — 5 tools.', "success"),
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Import all" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Import all" }));
    await waitFor(() =>
      expect(importMcpServers).toHaveBeenLastCalledWith(
        [
          { app: "claude-desktop", name: "Roblox_Studio" },
          { app: "cursor", name: "ctx" },
        ],
        "global",
        undefined,
      ),
    );
  });

  it("summarises mixed outcomes in one line", () => {
    expect(
      addedSummary([
        { name: "a", ok: true, connected: true, toolCount: 1 },
        { name: "b", ok: true, connected: false, toolCount: 0, requiresAuth: true },
        { name: "c", ok: false, connected: false, toolCount: 0, error: "already exists" },
      ]),
    ).toEqual({
      text: `Added "a", "b". 1 needs "Sign in". Couldn't add "c": already exists`,
      tone: "warning",
    });
    expect(
      addedSummary([{ name: "c", ok: false, connected: false, toolCount: 0, error: "nope" }]),
    ).toEqual({ text: `Couldn't add "c": nope`, tone: "error" });
  });
});
