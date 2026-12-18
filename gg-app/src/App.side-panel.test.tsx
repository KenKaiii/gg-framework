// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, GitShipStatus } from "./agent";

// The real app; only the native boundary is mocked.
mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");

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

function harness(initial: Partial<AgentState> = {}): void {
  const state: AgentState = {
    cwd: "/workspaces/shop",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running: false,
    isGitRepo: true,
    gitBranch: "main",
    gitDirtyFileCount: 3,
    ...initial,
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
  it("keeps Initialize Git in the same header slot as Commit, Push and Pull", async () => {
    harness({ cwd: "/workspaces/fresh", isGitRepo: false, gitBranch: null, gitDirtyFileCount: 0 });
    const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
    vi.spyOn(agent, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    const read = vi.spyOn(agent, "getGitShipState").mockResolvedValue(SHIP);
    const ship = vi.spyOn(agent, "shipGitChanges");
    render(<App />);
    const init = await screen.findByRole(
      "button",
      { name: "Initialize Git" },
      { timeout: APP_BOOT_MS },
    );
    const header = within(init.parentElement!);
    expect(init.previousElementSibling?.querySelector("#live-key")).toBeTruthy();
    expect(init.classList.contains("git-ship")).toBe(true);
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(init);
    const dialog = await screen.findByRole("dialog", { name: "Initialize Git" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    act(() => {
      const data = { isGitRepo: true, gitBranch: "main", gitDirtyFileCount: 3 };
      for (const listener of listeners) listener({ type: "extras", data });
    });
    const commit = await header.findByRole("button", { name: "Commit 3 files" });
    expect(commit.className).toBe(init.className);
    expect(commit.previousElementSibling?.querySelector("#live-key")).toBeTruthy();
    expect(init.isConnected).toBe(false);
    for (const kind of ["push", "pull", "none"] as const) {
      read.mockResolvedValue({
        ...SHIP,
        state: {
          ...SHIP.state,
          changes: 0,
          ahead: Number(kind === "push"),
          behind: Number(kind === "pull"),
        },
        action: { ...SHIP.action, kind },
      });
      if (kind === "push") {
        act(() => {
          for (const listener of listeners)
            listener({ type: "extras", data: { gitDirtyFileCount: 0 } });
        });
      } else fireEvent.focus(window);
      const name = kind === "none" ? "Changes" : kind === "push" ? "Push" : "Pull";
      // Opening the panel can fold the sidebar and remount the header.
      const key = await screen.findByRole("button", { name });
      expect(key.closest(".head-trail, .wtrail")).toBeTruthy();
      expect(key.id).toBe("changes-key");
      if (kind === "pull") {
        fireEvent.click(key);
        expect(await screen.findByRole("tab", { name: "Changes", selected: true })).toBeTruthy();
        expect(ship).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
      }
    }
  });

  it("opens Changes, switches tools without losing the tab row, expands and closes", async () => {
    harness();
    render(<App />);
    const changes = await screen.findByRole(
      "button",
      { name: "Commit 3 files" },
      { timeout: APP_BOOT_MS },
    );
    expect(changes.id).toBe("changes-key");
    expect(changes.querySelector(".well")?.textContent).toBe("3");
    expect(asideOpen()).toBe(false);
    fireEvent.click(changes);
    const git = await screen.findByRole("region", { name: "Git" });
    expect(await within(git).findByText("Cart.tsx")).toBeTruthy();
    expect(asideOpen()).toBe(true);
    const tabs = screen.getByRole("tablist", { name: "Side panel" });
    expect(within(tabs).getByRole("tab", { selected: true }).textContent).toBe("Changes");
    expect(
      screen.getByRole("button", { name: "Commit 3 files" }).closest(".sp-tools"),
    ).toBeTruthy();
    expect(git.querySelector(".sp-subtabs")).toBeNull();
    const header = within(document.querySelector<HTMLElement>(".head-trail, .wtrail")!);
    expect(header.queryByRole("button", { name: "Project tasks" })).toBeNull();
    expect(header.queryByRole("button", { name: "Commands" })).toBeNull();
    fireEvent.click(within(tabs).getByRole("tab", { name: "Map" }));
    expect(
      (await screen.findAllByRole("region", { name: "Feature map" })).some((el) =>
        el.matches("section.pv"),
      ),
    ).toBe(true);
    expect(within(tabs).getByRole("tab", { selected: true }).textContent).toBe("Map");
    expect(document.querySelector(".git-pane .git-ship")).toBeNull();
    expect(screen.getByRole("button", { name: "Commit 3 files" }).id).toBe("changes-key");
    fireEvent.click(within(tabs).getByRole("tab", { name: "App" }));
    expect(await screen.findByRole("region", { name: "App preview" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand panel" }));
    expect(document.querySelector(".wbody > .studio-main")?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Restore split view" }));
    expect(document.querySelector(".wbody > .studio-main")?.hasAttribute("hidden")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
    await waitFor(() => expect(asideOpen()).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Show side panel" }));
    expect(within(tabs).getByRole("tab", { selected: true }).textContent).toBe("App");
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
