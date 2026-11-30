// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { listMcpServers, type McpServerRow } from "./agent";
import { McpPage } from "./McpPage";

vi.mock("./agent", () => ({
  openUrl: vi.fn(),
  addMcpServer: vi.fn(),
  listMcpServers: vi.fn(),
  loginMcpServer: vi.fn(),
  removeMcpServer: vi.fn(),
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
