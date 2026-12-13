// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, GitShipStatus } from "./agent";

// The real app; only the native boundary is mocked.
mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");

const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
beforeEach(() => {
  // The composer loads its beam after two seconds, even on an idle session.
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearMocks();
  localStorage.clear();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

const SHIP: GitShipStatus = {
  state: {
    branch: "main",
    defaultBranch: "main",
    hasRemote: true,
    upstream: "origin/main",
    ahead: 0,
    behind: 0,
    changes: 3,
    gh: true,
    pr: null,
  },
  action: {
    kind: "commit_push",
    label: "Commit & push to main",
    target: "main",
    reason: null,
    canBranch: true,
  },
  locked: null,
} as GitShipStatus;

function harness(): void {
  const state: AgentState = {
    cwd: "/workspaces/shop",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running: false,
    isGitRepo: true,
    gitBranch: "main",
    gitDirtyFileCount: 3,
  } as AgentState;
  mockWindows("main");
  mockIPC((command) => {
    switch (command) {
      case "window_restore_target":
        return { mode: "code", cwd: state.cwd, sessionPath: null };
      case "sidecar_port":
        return 12345;
      case "agent_state":
        return state;
      case "agent_models":
        return { models: [{ id: state.model, provider: state.provider }] };
      case "agent_commands":
        return { commands: [] };
      case "agent_tasks":
        return { tasks: [] };
      case "agent_history":
        return { history: [] };
      case "agent_git_ship_state":
        return SHIP;
      case "agent_git_overview":
        return {
          changes: [{ path: "src/Cart.tsx", status: "M", added: 2, removed: 1 }],
          pulls: null,
          issues: null,
        };
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
}

const APP_BOOT_MS = 5_000;
const asideOpen = (): boolean =>
  document.querySelector(".studio-aside")?.hasAttribute("data-open") ?? false;

describe("the side panel", () => {
  it("opens Git from the Commit key, switches tabs, and closes with ×", async () => {
    harness();
    render(<App />);
    const commit = await screen.findByRole(
      "button",
      { name: "Commit 3 files" },
      { timeout: APP_BOOT_MS },
    );
    expect(commit.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(commit);
    const git = await screen.findByRole("region", { name: "Git" });
    expect(await within(git).findByText("Cart.tsx")).toBeTruthy();
    expect(commit.getAttribute("aria-expanded")).toBe("true");
    expect(asideOpen()).toBe(true);
    const tabs = within(git).getByRole("tablist", { name: "Side panel" });
    expect(within(tabs).getByRole("tab", { selected: true }).textContent).toBe("Git3");
    // The tab's own ship key runs the commit menu.
    expect(
      within(git).getByRole("button", { name: "Commit 3 files" }).closest(".sp-action"),
    ).toBeTruthy();

    fireEvent.click(within(tabs).getByRole("tab", { name: "Map" }));
    const map = (await screen.findAllByRole("region", { name: "Feature map" })).find((el) =>
      el.matches("section.pv"),
    )!;
    expect(within(map).getByRole("tab", { selected: true }).textContent).toBe("Map");
    expect(
      screen.getByRole("button", { name: "Commit 3 files" }).getAttribute("aria-expanded"),
    ).toBe("false");

    fireEvent.click(within(map).getByRole("tab", { name: "App" }));
    const preview = await screen.findByRole("region", { name: "App preview" });
    fireEvent.click(within(preview).getByRole("button", { name: "Close the side panel" }));
    await waitFor(() => expect(asideOpen()).toBe(false));
  });

  it("opens Git from the message box's branch key", async () => {
    harness();
    render(<App />);
    const branch = await screen.findByRole(
      "button",
      { name: /branch main, 3 uncommitted\. Git$/ },
      { timeout: APP_BOOT_MS },
    );
    fireEvent.click(branch);
    expect(await screen.findByRole("region", { name: "Git" })).toBeTruthy();
    expect(branch.getAttribute("aria-expanded")).toBe("true");
    expect(asideOpen()).toBe(true);
    fireEvent.click(branch);
    await waitFor(() => expect(asideOpen()).toBe(false));
  });
});
