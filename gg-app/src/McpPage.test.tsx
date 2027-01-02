// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  addMcpServer,
  importMcpServers,
  listMcpImportSources,
  listMcpServers,
  removeMcpServer,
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
  it("shows the failure in place of a redundant status, keeping the diagnostic available", async () => {
    const error = "SSE error: Non-200 status code (405)";
    listMcpServersMock.mockResolvedValue([{ ...SERVER, ok: false, error }]);
    render(<McpPage />);
    const note = await screen.findByText(
      "The server rejected the request (HTTP 405). Check the MCP URL.",
    );
    expect(note.title).toBe(error);
    expect(screen.queryByText("Not connected")).toBeNull();
    expect(note.closest(".cs-txt")).toBe(screen.getByText("github").closest(".cs-txt"));
  });

  it("keeps login, blocked servers and hidden tool warnings distinct", async () => {
    listMcpServersMock.mockResolvedValue([
      { ...SERVER, ok: false, requiresAuth: true, error: "Unauthorized" },
      { ...SERVER, name: "blocked", ok: false, error: "Blocked for safety.\ntrace" },
      { ...SERVER, name: "safe", warning: 'MCP tool "write" from server "safe" hidden: unsafe.' },
    ]);
    render(<McpPage />);
    expect(await screen.findByText("Requires login")).toBeTruthy();
    expect(screen.getByText("Needs you").querySelector('[data-icon="chat-dots"]')).toBeTruthy();
    expect(screen.queryByText("Unauthorized")).toBeNull();
    expect(screen.getByText("Blocked for safety.")).toBeTruthy();
    expect(screen.getByText("12 tools")).toBeTruthy();
    expect(screen.getByText('MCP tool "write" hidden: unsafe.')).toBeTruthy();
  });

  it("refreshes a failed server in place when it comes back online", async () => {
    listMcpServersMock
      .mockResolvedValueOnce([{ ...SERVER, ok: false }])
      .mockResolvedValue([SERVER]);
    render(<McpPage />);
    expect(await screen.findByText("Failed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refreshing…" }).hasAttribute("disabled")).toBe(true);
    expect(await screen.findByText("Ready")).toBeTruthy();
    expect(listMcpServersMock).toHaveBeenCalledTimes(2);
  });

  it("ignores a late refresh after switching the selected project", async () => {
    const row = { ...SERVER, scope: "project" } as const;
    let finish!: (rows: McpServerRow[]) => void;
    listMcpServersMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([row])
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValue([{ ...row, name: "other" }]);
    vi.mocked(removeMcpServer).mockResolvedValueOnce({ removed: true });
    render(<McpPage />);
    await screen.findByText("No MCP servers yet");
    fireEvent.click(screen.getByRole("radio", { name: "Project" }));
    const path = screen.getByRole("textbox", { name: "Project path" });
    fireEvent.change(path, { target: { value: "/first" } });
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    fireEvent.change(path, { target: { value: "/second" } });
    await screen.findByText("other");
    await act(async () => finish([row]));
    expect(screen.queryByText("github")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete other" }));
    await waitFor(() =>
      expect(removeMcpServer).toHaveBeenCalledWith("other", "project", "/second"),
    );
  });

  it("says the list couldn't be fetched instead of 'No MCP's configured', and retries", async () => {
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
