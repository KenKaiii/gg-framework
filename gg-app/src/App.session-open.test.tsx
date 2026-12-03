// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, HistoryEntry } from "./agent";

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

const state: AgentState = {
  cwd: "/workspaces/app",
  mode: "code",
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  running: false,
};

const row = (text: string, role: "user" | "assistant" = "user"): HistoryEntry => ({
  role,
  text,
  images: [],
  hook: null,
  command: false,
  compacted: false,
});

/** A window restoring into an open code session; `answer` overrides any IPC reply. */
function openSession(answer: (command: string, args: unknown) => unknown = () => undefined): void {
  vi.spyOn(agent, "subscribe").mockImplementation(() => () => {});
  vi.spyOn(agent, "hasModelSource").mockResolvedValue(true);
  mockWindows("main");
  mockIPC((command, args) => {
    const own = answer(command, args);
    if (own !== undefined) return own;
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

describe("opening a session", () => {
  it("asks for the state, commands, tasks and history at once", async () => {
    // Regression: each waited for the one before, so the transcript landed
    // after four round trips instead of one.
    const asked: string[] = [];
    let answerState!: () => void;
    const stateHeld = new Promise<AgentState>((resolve) => (answerState = () => resolve(state)));
    openSession((command) => {
      if (!["agent_state", "agent_commands", "agent_tasks", "agent_history"].includes(command))
        return undefined;
      asked.push(command);
      if (command === "agent_state") return stateHeld;
      if (command === "agent_history") return { history: [row("earlier question")] };
      return undefined;
    });
    render(<App />);
    await waitFor(() =>
      expect([...asked].sort()).toEqual([
        "agent_commands",
        "agent_history",
        "agent_state",
        "agent_tasks",
      ]),
    );
    const bubble = () => document.querySelector(".user-msg");
    expect(bubble()).toBeNull();
    answerState();
    await waitFor(() => expect(bubble()?.textContent).toBe("earlier question"));
  });
});

describe("clicking a session in the sidebar", () => {
  const recent = (id: string, preview: string) => ({
    id,
    path: `/s/${id}.jsonl`,
    preview,
    lastActiveDisplay: "now",
    messageCount: 4,
  });

  it("marks the row current at once, and back when opening it fails", async () => {
    let failOpen!: (error: Error) => void;
    openSession((command) => {
      switch (command) {
        case "agent_projects":
          return {
            projects: [
              {
                name: "app",
                path: state.cwd,
                lastActiveMs: 1,
                lastActiveDisplay: "now",
                sources: ["ggcoder"],
              },
            ],
          };
        case "agent_sessions":
          return {
            sessions: [recent("current", "Current work"), recent("older", "Older work")],
            hasMore: false,
          };
        case "list_window_sessions":
          return [
            {
              label: "main",
              mode: "code",
              cwd: state.cwd,
              sessionPath: "/s/current.jsonl",
              title: null,
              status: "idle",
            },
          ];
        case "select_project":
          return new Promise((_, reject) => (failOpen = reject));
        default:
          return undefined;
      }
    });
    render(<App />);
    const row = (title: string): HTMLElement =>
      document.querySelector<HTMLElement>(`.srow[title^="${title}"]`)!;
    await waitFor(() => expect(row("Current work")?.getAttribute("aria-current")).toBe("true"));

    fireEvent.click(row("Older work"));
    // Before the agent has answered: the clicked row is this window's, and opening.
    expect(row("Older work").getAttribute("aria-current")).toBe("true");
    expect(row("Older work").getAttribute("aria-busy")).toBe("true");
    expect(row("Current work").getAttribute("aria-current")).toBeNull();

    failOpen(new Error("disk on fire"));
    await waitFor(() => expect(row("Older work").getAttribute("aria-current")).toBeNull());
    expect(row("Current work").getAttribute("aria-current")).toBe("true");
    expect(await screen.findAllByText(/Couldn't open that session: disk on fire/)).not.toHaveLength(
      0,
    );
  });
});

describe("reopening a long conversation", () => {
  it("paints the newest rows first, then every row", async () => {
    let frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const flushFrame = () =>
      act(() => {
        const now = frames;
        frames = [];
        for (const cb of now) cb(0);
      });
    // 20 turns of 5 rows each: 100 rows, all inside the newest-turns window.
    const history = Array.from({ length: 20 }, (_, turn) => [
      row(`question ${turn}`),
      ...Array.from({ length: 4 }, (_, i) => row(`answer ${turn}.${i}`, "assistant")),
    ]).flat();
    openSession((command) => (command === "agent_history" ? { history } : undefined));
    render(<App />);
    const questions = () => [...document.querySelectorAll(".user-msg")].map((el) => el.textContent);
    await waitFor(() => expect(questions()).toContain("question 19"));
    // The newest 40 rows: the last 8 turns.
    expect(questions()).toEqual(Array.from({ length: 8 }, (_, i) => `question ${12 + i}`));
    flushFrame();
    flushFrame();
    await waitFor(() => expect(questions()).toHaveLength(20));
    expect(questions()[0]).toBe("question 0");
  });
});
