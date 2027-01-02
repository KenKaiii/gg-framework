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
  it("keeps the project name and opens the actual worktree, not the original checkout", async () => {
    const cwd = "/home/me/.gg/worktrees/shop-abcd/main";
    harness({ cwd, ggWorktreeOf: "/workspaces/shop", worktreeOf: "/workspaces/shop" });
    const open = vi.spyOn(agent, "openProjectPath").mockResolvedValue(undefined);
    const title = vi.spyOn(agent, "setWindowTitle");
    render(<App />);
    const folder = await screen.findByRole(
      "button",
      { name: "shop. Open the worktree" },
      { timeout: APP_BOOT_MS },
    );
    expect(folder.textContent).toContain("shop (Worktree)");
    expect(folder.title).toContain(cwd);
    await waitFor(() => expect(title).toHaveBeenCalledWith("shop · main · 3 uncommitted"));
    expect(
      screen.getByRole("button", { name: /Project shop, branch main, worktree/ }).textContent,
    ).toContain("shop›main");
    fireEvent.click(folder);
    expect(open).toHaveBeenCalledWith(cwd);
  });

  it.each(["/sessions/saved.jsonl", null])(
    "keeps the open chat and draft while moving %s to a worktree",
    async (sessionPath) => {
      const path = "/trees/shop/main";
      const current: AgentState = {
        cwd: "/projects/shop",
        mode: "code",
        gitBranch: "feature",
        running: false,
        sessionPath: sessionPath ?? undefined,
        provider: "anthropic",
        model: "claude-sonnet-4-6",
      };
      harness(current);
      const history = vi.spyOn(agent, "listHistory").mockResolvedValue({
        history: sessionPath ? [{ role: "user", text: "A conversation to keep" }] : [],
      });
      const state = vi.spyOn(agent, "getState").mockResolvedValue(current);
      const select = vi.spyOn(agent, "selectProject").mockResolvedValue(undefined);
      const branches = vi.spyOn(agent, "getGitBranches").mockResolvedValue({
        current: "feature",
        sharedWith: null,
        setup: null,
        locked: null,
        branches: [{ name: "main", current: false, worktree: path, updatedAt: 100 }],
      });
      vi.spyOn(agent, "switchGitBranch").mockResolvedValue({
        kind: "moved",
        branch: "main",
        path,
        sessionPath,
      });
      render(<App />);
      const box = await screen.findByRole("combobox", {}, { timeout: APP_BOOT_MS });
      if (sessionPath) {
        // Enter does nothing until the session is open; a slow machine shows the box first.
        await waitFor(() =>
          expect(screen.getByLabelText("Readouts").hasAttribute("inert")).toBe(false),
        );
        fireEvent.change(box, { target: { value: "!pwd" } });
        fireEvent.keyDown(box, { key: "Enter" });
        expect(await screen.findByRole("button", { name: "Run once" })).toBeTruthy();
      }
      fireEvent.change(box, { target: { value: "Unsent message" } });
      fireEvent.click(await screen.findByRole("button", { name: /branch feature/ }));
      fireEvent.click(await screen.findByRole("tab", { name: "Branches" }));
      const choice = await screen.findByRole("button", { name: /main.*Open worktree/ });
      const chat = document.querySelector<HTMLElement>(".transcript")!;
      const row = sessionPath && within(chat).getByText("A conversation to keep");
      chat.scrollTop = 82;
      let arrive!: (s: AgentState) => void;
      state.mockReturnValueOnce(
        new Promise((resolve) => {
          arrive = resolve;
        }),
      );
      const reads = state.mock.calls.length;
      fireEvent.click(choice);
      await waitFor(() => expect(state).toHaveBeenCalledTimes(reads + 1));
      expect(select).toHaveBeenCalledWith(path, sessionPath ?? undefined);
      expect(box.isConnected).toBe(true);
      if (row) expect(row.isConnected).toBe(true);
      branches.mockResolvedValue({
        current: "main",
        sharedWith: null,
        setup: null,
        locked: null,
        branches: [{ name: "main", current: true, worktree: null, updatedAt: 100 }],
      });
      await act(async () =>
        arrive({ ...current, cwd: path, ggWorktreeOf: current.cwd, gitBranch: "main" }),
      );
      expect(await screen.findByRole("button", { name: /branch main, worktree/ })).toBeTruthy();
      expect(await screen.findByRole("button", { name: /main.*Current/ })).toBe(choice);
      expect(screen.queryByRole("button", { name: "Run once" })).toBeNull();
      if (sessionPath) expect(screen.getByText("Didn't run", { exact: false })).toBeTruthy();
      expect(screen.getByRole("combobox")).toBe(box);
      expect((box as HTMLTextAreaElement).value).toBe("Unsent message");
      if (row) expect(within(chat).getByText("A conversation to keep")).toBe(row);
      expect(document.querySelector(".transcript")).toBe(chat);
      expect(chat.scrollTop).toBe(82);
      expect(history).toHaveBeenCalledTimes(1);
    },
  );

  it("offers a confirmed merge in a new session, with no switch before the branch is picked", async () => {
    harness({ cwd: "/workspaces/return", gitBranch: "feature" });
    vi.spyOn(agent, "getGitShipState").mockResolvedValue({
      ...SHIP,
      state: { ...SHIP.state, branch: "feature", defaultBranch: "trunk", mergedPr: 12 },
    });
    vi.spyOn(agent, "getGitBranches").mockResolvedValue({
      current: "feature",
      sharedWith: null,
      setup: null,
      locked: null,
      branches: [
        { name: "feature", worktree: null, current: true, updatedAt: 123 },
        { name: "trunk", worktree: "/workspaces/trees/trunk", current: false, updatedAt: 122 },
      ],
    });
    const pick = vi
      .spyOn(agent, "switchGitBranch")
      .mockResolvedValue({ kind: "switched", branch: "trunk" });
    render(<App />);
    const offer = await screen.findByRole(
      "button",
      { name: "Switch to trunk…" },
      { timeout: APP_BOOT_MS },
    );
    expect(screen.getByText("PR #12 merged. Still on feature.")).toBeTruthy();
    fireEvent.click(offer);
    expect(await screen.findByRole("tab", { name: "Branches", selected: true })).toBeTruthy();
    expect(await screen.findByText(/This folder stays on feature/)).toBeTruthy();
    const first = within(screen.getByRole("list", { name: "Branches" })).getAllByRole("button")[0]!;
    expect(first.textContent).toMatch(/^trunk.*Open worktree$/);
    expect(pick).not.toHaveBeenCalled();
    fireEvent.click(first);
    await waitFor(() => expect(pick).toHaveBeenCalledWith("trunk", false, "existing"));
  });

  it("dismisses the merged branch hint without changing a checkout", async () => {
    harness({ cwd: "/workspaces/keep", gitBranch: "feature" });
    vi.spyOn(agent, "getGitShipState").mockResolvedValue({
      ...SHIP,
      state: { ...SHIP.state, branch: "feature", mergedPr: 13 },
    });
    const pick = vi.spyOn(agent, "switchGitBranch");
    render(<App />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "Dismiss branch suggestion" },
        { timeout: APP_BOOT_MS },
      ),
    );
    expect(screen.queryByText(/PR #13 merged/)).toBeNull();
    expect(pick).not.toHaveBeenCalled();
  });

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
    const panel = header.getByRole("button", { name: "Show side panel" });
    expect(header.getAllByRole("button")).toEqual([init, panel]);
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
    expect(header.getAllByRole("button")).toEqual([commit, panel]);
    expect(screen.getByRole("button", { name: /branch main, 3 uncommitted\. Git$/ })).toBeTruthy();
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
      const key = await header.findByRole("button", { name });
      expect(key.closest(".head-trail, .wtrail")).toBeTruthy();
      expect(key.id).toBe("changes-key");
      if (kind !== "none")
        expect(key.querySelector("svg")?.getAttribute("data-icon")).toBe(
          kind === "push" ? "send" : "down",
        );
      if (kind === "pull") {
        fireEvent.click(key);
        expect(await screen.findByRole("tab", { name: "Changes", selected: true })).toBeTruthy();
        expect(ship).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
      }
    }
  });

  it("keeps the draft and panel controls live through rapid expansion reversals", async () => {
    harness();
    render(<App />);
    const show = await screen.findByRole(
      "button",
      { name: "Show side panel" },
      { timeout: APP_BOOT_MS },
    );
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(draft, { target: { value: "Keep my place" } });
    fireEvent.click(show);
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Expand panel" }));
      expect(draft.closest(".studio-main[hidden][inert]")).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Restore split view" }));
      expect(draft.closest(".studio-main[inert]")).toBeNull();
    }
    expect(screen.getByRole("combobox")).toBe(draft);
    expect(draft.value).toBe("Keep my place");
    fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
    await waitFor(() => expect(asideOpen()).toBe(false));
  });

  it("keeps Changes, expansion and the last tab independent across sessions in one project", async () => {
    harness({ conversationId: "first", sessionPath: "/s/first.jsonl" });
    const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
    vi.spyOn(agent, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    const switchTo = (conversationId: string) =>
      act(() => {
        for (const listener of [...listeners])
          listener({
            type: "session_reset",
            data: { conversationId, sessionPath: `/s/${conversationId}.jsonl` },
          });
      });
    render(<App />);
    const changes = await screen.findByRole(
      "button",
      { name: "Commit 3 files" },
      { timeout: APP_BOOT_MS },
    );
    fireEvent.click(changes);
    await screen.findByRole("region", { name: "Git" });
    fireEvent.click(screen.getByRole("button", { name: "Expand panel" }));
    switchTo("second");
    expect(asideOpen()).toBe(false);
    expect(screen.queryByRole("button", { name: "Restore split view" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show side panel" }));
    fireEvent.click(screen.getByRole("tab", { name: "Map" }));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Map");
    switchTo("first");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Changes");
    expect(screen.getByRole("button", { name: "Restore split view" })).toBeTruthy();
    switchTo("second");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Map");
    expect(screen.getByRole("button", { name: "Expand panel" })).toBeTruthy();
  });

  it("moves the same Commit button to Git and back without reading a closed panel", async () => {
    harness();
    const read = vi.spyOn(agent, "getGitOverview");
    render(<App />);
    const key = await screen.findByRole(
      "button",
      { name: "Commit 3 files" },
      { timeout: APP_BOOT_MS },
    );
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(key);
    await screen.findByText("Cart.tsx");
    expect(document.querySelector(".git-pane .git-ship")).toBe(key);
    expect(key.hasAttribute("aria-haspopup")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
    await waitFor(() => expect(document.activeElement).toBe(key));
    expect(document.getElementById("changes-key")).toBe(key);
    expect(key.hasAttribute("aria-haspopup")).toBe(false);
    fireEvent.click(key);
    expect(document.querySelector(".git-pane .git-ship")).toBe(key);
    expect(read).toHaveBeenCalledTimes(1);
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
    expect(header.queryByRole("button", { name: "Show side panel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Commit 3 files" }).id).toBe("changes-key");
    fireEvent.click(within(tabs).getByRole("tab", { name: "App" }));
    expect(await screen.findByRole("region", { name: "App preview" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand panel" }));
    expect(document.querySelector(".wbody > .studio-main")?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Restore split view" }));
    expect(document.querySelector(".wbody > .studio-main")?.hasAttribute("hidden")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close the side panel" }));
    await waitFor(() => expect(asideOpen()).toBe(false));
    const panel = screen.getByRole("button", { name: "Show side panel" });
    await waitFor(() => expect(document.activeElement).toBe(panel));
    fireEvent.click(panel);
    expect(within(tabs).getByRole("tab", { selected: true }).textContent).toBe("App");
  });

  it.each(["Commit menu", "home card"])(
    "runs /commit from the %s without sending the draft",
    async (entry) => {
      harness();
      const send = vi.spyOn(agent, "sendPrompt").mockResolvedValue(undefined);
      const ship = vi.spyOn(agent, "shipGitChanges");
      render(<App />);
      const card = await screen.findByText(
        "Review and commit the 3 changed files.",
        {},
        { timeout: APP_BOOT_MS },
      );
      const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
      fireEvent.change(draft, { target: { value: "Save this draft" } });
      if (entry === "home card") {
        fireEvent.click(card);
      } else {
        fireEvent.click(screen.getByRole("button", { name: "Commit 3 files" }));
        const git = await screen.findByRole("region", { name: "Git" });
        fireEvent.click(await within(git).findByRole("button", { name: "Commit 3 files" }));
        fireEvent.click(await screen.findByRole("button", { name: /^Review & commit/ }));
        expect(screen.queryByRole("dialog", { name: "Commit" })).toBeNull();
      }
      expect(send).toHaveBeenCalledExactlyOnceWith("/commit", [], undefined);
      expect(draft.value).toBe("Save this draft");
      expect(ship).not.toHaveBeenCalled();
    },
  );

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

it("keeps the draft and model intact when browsing the picker and App preview", async () => {
  harness({ conversationId: "chat" });
  const change = vi.spyOn(agent, "selectProject");
  const switchModel = vi.spyOn(agent, "switchModel");
  render(<App />);
  const box = await screen.findByRole("combobox", {}, { timeout: APP_BOOT_MS });
  await waitFor(() => expect(screen.getByLabelText("Readouts").hasAttribute("inert")).toBe(false));
  fireEvent.change(box, { target: { value: "Unsent message" } });
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  const more = await screen.findByRole("dialog", { name: "More" });
  expect(within(more).getByText("Arrange")).toBeTruthy();
  expect(within(more).queryByRole("button", { name: "Session tiles" })).toBeNull();
  fireEvent.keyDown(more, { key: "Escape" });
  expect((box as HTMLTextAreaElement).value).toBe("Unsent message");
  fireEvent.click(screen.getByRole("button", { name: /^Model .*Change$/ }));
  const picker = await screen.findByRole("dialog", { name: "Model and thinking" });
  expect(within(picker).queryByRole("button", { name: "Compare proofs" })).toBeNull();
  fireEvent.keyDown(within(picker).getByRole("button", { name: /Show all models/ }), {
    key: "Escape",
  });
  expect(box.isConnected).toBe(true);
  expect((box as HTMLTextAreaElement).value).toBe("Unsent message");
  fireEvent.click(screen.getByRole("button", { name: "Show side panel" }));
  fireEvent.click(await screen.findByRole("tab", { name: "App" }));
  const preview = await screen.findByRole("region", { name: "App preview" });
  expect(within(preview).queryByRole("button", { name: "Compare proofs" })).toBeNull();
  expect(box.isConnected).toBe(true);
  expect((box as HTMLTextAreaElement).value).toBe("Unsent message");
  expect(change).not.toHaveBeenCalled();
  expect(switchModel).not.toHaveBeenCalled();
});
