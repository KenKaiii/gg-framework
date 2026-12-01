// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState } from "./agent";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearMocks();
  localStorage.clear();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

function openCodeSession(): void {
  vi.spyOn(agent, "subscribe").mockImplementation(() => () => {});
  // Set up: a projects folder and a provider, so the modes aren't gated.
  vi.spyOn(agent, "hasModelSource").mockResolvedValue(true);
  const state: AgentState = {
    cwd: "/workspaces/app",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running: false,
  };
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
      case "app_settings_get":
        return { configured: true, projectsRoot: "/workspaces" };
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
}

const rail = (name: string): HTMLElement =>
  within(screen.getByRole("navigation", { name: "Sections" })).getByRole("button", { name });
const pickerShown = (): boolean =>
  screen.queryByRole("region", { name: "Choose a session" }) !== null;

describe("switching modes over an open session", () => {
  it("goes back to the open session when its own mode is picked again", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    expect(pickerShown()).toBe(false);

    fireEvent.click(rail("Chat"));
    expect(await screen.findByRole("region", { name: "Choose a session" })).toBeTruthy();

    // Regression: this used to open the project list, losing the session.
    fireEvent.click(rail("Code"));
    await screen.findByRole("button", { name: "More" });
    expect(pickerShown()).toBe(false);

    // From the session itself, its mode still opens the list.
    fireEvent.click(rail("Code"));
    expect(await screen.findByRole("region", { name: "Choose a session" })).toBeTruthy();
  });
});

describe("the rail's Settings key", () => {
  const settingsShown = (): boolean => screen.queryByRole("region", { name: "Settings" }) !== null;

  it("closes Settings when pressed again, back to the open session", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Settings" })).toBeTruthy();

    fireEvent.click(rail("Settings"));
    await screen.findByRole("button", { name: "More" });
    expect(settingsShown()).toBe(false);
  });

  it("goes back to the list Settings was opened over", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Chat"));
    await screen.findByRole("region", { name: "Choose a session" });

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Settings" })).toBeTruthy();

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Choose a session" })).toBeTruthy();
    expect(settingsShown()).toBe(false);
  });
});

describe("a project's + in the sidebar", () => {
  it("starts a new session in that project right away, instead of opening its list", async () => {
    openCodeSession();
    vi.spyOn(agent, "listProjects").mockResolvedValue([
      {
        name: "other",
        path: "/workspaces/other",
        lastActiveMs: 0,
        lastActiveDisplay: "1h",
        sources: ["ggcoder"],
      },
    ]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "listSessionPage").mockResolvedValue({ sessions: [], hasMore: false });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(await screen.findByRole("button", { name: "New session in other" }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("code", "/workspaces/other", undefined, "general"),
    );
    expect(pickerShown()).toBe(false);
  });
});
