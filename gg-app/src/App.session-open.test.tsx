// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AgentState, HistoryEntry } from "./agent";
import { digitalSand } from "./digital-sand";
import { CRITTER_LINES } from "./SubAgentFeed";
import { DOUBLE_CHECK_PROMPT, setDoubleCheck } from "./double-check";
import { TAIL_FIRST_ROWS } from "./useTailFirst";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");
const { clearPreviews, readyPreview } = await import("./session-preview");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  stubMotionQuery();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearMocks();
  localStorage.clear();
  clearPreviews();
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
  vi.spyOn(agent, "modelSources").mockResolvedValue({ providers: [], local: true });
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

/** The message box's beam asks for the motion preference (jsdom has none): at once in a working
    window, after 2s in any other, which a loaded machine reaches. */
function stubMotionQuery(): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  );
}

function sessionEvents(): Parameters<typeof agent.subscribe>[0] {
  const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
  vi.mocked(agent.subscribe).mockImplementation((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
  return (event) => {
    for (const listener of listeners) listener(event);
  };
}

describe("opening a session", () => {
  it("docks the same composer after the first message without showing the Code slogan", async () => {
    openSession();
    const { container } = render(<App />);
    const input = await screen.findByRole("combobox");
    await waitFor(() => expect(input.closest(".dock[data-session-start]")).toBeTruthy());
    expect(container.querySelector(".session-dunes")).toBeNull();
    expect(container.querySelector(".hero, .yaa")).toBeNull();
    const greeting = container.querySelector(".dock > .start-greeting")?.textContent;
    expect(greeting).toBeTruthy();
    const deck = input.closest(".deck[data-start-entrance]");
    expect(deck).toBeTruthy();
    fireEvent.change(input, { target: { value: "Check this project" } });
    expect(container.querySelector(".start-greeting")?.textContent).toBe(greeting);
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("Check this project", { selector: ".user-msg" });
    expect(screen.getByRole("combobox")).toBe(input);
    expect(input.closest(".deck[data-start-entrance]")).toBe(deck);
    expect(
      container.querySelector("[data-session-start], .session-dunes, .start-greeting"),
    ).toBeNull();
  });

  it("restores suggestions when a taller window fits the draft without rewrapping", async () => {
    let resizeViewport!: () => void;
    vi.stubGlobal("innerHeight", 700);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private resize: () => void) {}
        observe(el: Element) {
          if (el === document.documentElement) resizeViewport = this.resize;
        }
        unobserve() {}
        disconnect() {}
      },
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    openSession((command) =>
      command === "agent_state" ? { ...state, gitDirtyFileCount: 3 } : undefined,
    );
    render(<App />);
    // This first card waits for the app to boot and restore the session under suite load.
    const card = await screen.findByText(
      "Review and commit the 3 changed files.",
      {},
      { timeout: 5_000 },
    );
    const row = card.closest(".bottom")!;
    const input = screen.getByRole<HTMLTextAreaElement>("combobox");
    Object.defineProperty(input, "scrollHeight", { value: 320 });
    input.style.maxHeight = "280px";
    fireEvent.change(input, { target: { value: "line\n".repeat(15) } });
    expect(row.hasAttribute("inert")).toBe(true);
    expect(input.style.height).toBe("280px");

    vi.stubGlobal("innerHeight", 900);
    input.style.maxHeight = "360px";
    resizeViewport();
    await waitFor(() => expect(row.hasAttribute("inert")).toBe(false));
    expect(input.style.height).toBe("320px");
  });

  it("changes the corner sand for a new session, not a new checkpoint", async () => {
    openSession((command) =>
      command === "agent_state"
        ? { ...state, sessionPath: "/s/first.jsonl", conversationId: "first" }
        : undefined,
    );
    const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
    vi.mocked(agent.subscribe).mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    const { container } = render(<App />);
    const sand = () =>
      container.querySelector<HTMLElement>(".dock > .digital-sand")?.dataset.grains;
    const first = digitalSand("first");
    await waitFor(() => expect(sand()).toBe(first), { timeout: 5_000 });
    act(() => {
      for (const listener of listeners)
        listener({
          type: "session_continued",
          data: { from: "/s/first.jsonl", to: "/s/next.jsonl" },
        });
    });
    expect(sand()).toBe(first);
    act(() => {
      for (const listener of listeners)
        listener({
          type: "session_reset",
          data: { conversationId: "second", sessionPath: "/s/second.jsonl" },
        });
    });
    expect(sand()).toBe(digitalSand("second"));
    expect(sand()).not.toBe(first);
  });

  it("restores the task list with the first rows and hands the expanded list to the live run", async () => {
    const sessionPath = "/s/task.jsonl";
    const history = [row("Repair the sidebar")];
    const startedAt = Date.now() - 90_000;
    const planProgress = { total: 3, completed: [1], steps: ["Read", "Fix", "Verify"] };
    const runProgress = { startedAt, updates: [{ at: startedAt, now: "Checking the sidebar" }] };
    let release!: () => void;
    const full = new Promise((resolve) => (release = () => resolve({ history })));
    openSession((command) => {
      if (command === "window_restore_target") return { ...state, sessionPath };
      if (command === "agent_history_preview")
        return { history, progress: { runProgress, planProgress } };
      if (command === "agent_state")
        return {
          ...state,
          sessionPath,
          running: true,
          planProgress,
          runProgress: {
            startedAt,
            updates: [{ at: startedAt + 100, now: "Repairing the sidebar" }],
          },
        };
      if (command === "agent_history") return full;
      return undefined;
    });
    render(<App />);
    await screen.findByText("Repair the sidebar", { selector: ".user-msg" });
    const panel = document.querySelector(".work-progress")!;
    expect(panel.textContent).toContain("Checking the sidebar");
    expect(panel.textContent).toContain("step 2 of 3");
    fireEvent.click(panel.querySelector("button")!);
    await act(async () => release());
    await screen.findByText("Repairing the sidebar", { selector: ".work-description" });
    expect(document.querySelector(".work-progress")).toBe(panel);
    expect(screen.getByRole("list", { name: "Plan steps" })).toBeTruthy();
  });

  it("opens to the latest five calls from the first preview and keeps them through load", async () => {
    const sessionPath = "/s/many-tools.jsonl";
    const startedAt = Date.now() - 90_000;
    const runProgress = { startedAt, updates: [{ at: startedAt, now: "Testing the changes" }] };
    const calls = Array.from({ length: 12 }, (_, i) => ({
      id: `check-${i}`,
      name: "bash",
      args: { command: `task ${i + 1}` },
      at: startedAt + i * 1000,
      running: i === 11,
      isError: false,
    }));
    const history = [row("Check this"), { ...row("", "assistant"), tools: { calls } }];
    let release!: () => void;
    const full = new Promise((resolve) => (release = () => resolve({ history })));
    openSession((command) => {
      if (command === "window_restore_target") return { ...state, sessionPath };
      if (command === "agent_history_preview") return { history, progress: { runProgress } };
      if (command === "agent_state") return { ...state, sessionPath, running: true, runProgress };
      if (command === "agent_history") return full;
      return undefined;
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /^Ran 12 commands/ }));
    const more = screen.getByText("Show 7 earlier");
    const targets = () => Array.from(document.querySelectorAll(".tool-target"));
    const preview = targets();
    expect(preview.map((el) => el.textContent)).toEqual([
      "task 8",
      "task 9",
      "task 10",
      "task 11",
      "task 12",
    ]);
    await act(async () => release());
    await screen.findByTitle("Stop the run");
    expect(screen.getByText("Show 7 earlier")).toBe(more);
    expect(targets()).toHaveLength(5);
    targets().forEach((el, i) => expect(el).toBe(preview[i]));
    fireEvent.click(more);
    expect(targets()).toHaveLength(12);
  });

  it.each(["running", "between calls", "ended during load"])(
    "gives a running preview one time lane and keeps its command group live (%s)",
    async (phase) => {
      const sessionPath = "/s/commands.jsonl";
      const startedAt = Date.now() - 90_000;
      const runProgress = { startedAt, updates: [{ at: startedAt, now: "Checking the build" }] };
      const command = {
        id: "build-check",
        name: "bash",
        args: { command: "pnpm check" },
        at: startedAt + 1000,
        isError: false,
      };
      const history: HistoryEntry[] = [
        row("Test the build"),
        { ...row("Testing now", "assistant"), at: startedAt },
        {
          ...row("", "assistant"),
          tools: {
            calls: [
              phase === "running" ? { ...command, running: true } : { ...command, result: "ok" },
            ],
            turnMs: 1000,
          },
        },
      ];
      if (phase === "between calls")
        history.push({ ...row("Checking the results", "assistant"), at: startedAt + 2000 });
      let release!: () => void;
      const full = new Promise((resolve) => (release = () => resolve({ history })));
      openSession((command) => {
        if (command === "window_restore_target") return { ...state, sessionPath };
        if (command === "agent_history_preview") return { history, progress: { runProgress } };
        if (command === "agent_state")
          return { ...state, sessionPath, running: phase !== "ended during load", runProgress };
        if (command === "agent_history") return full;
        return undefined;
      });
      const emit = sessionEvents();
      render(<App />);
      await screen.findByText("Checking the build", { selector: ".work-description" });
      const final = () =>
        document.querySelector(".tool-block .msg-time, .assistant-text .msg-time, .turn-worked");
      expect(final()).toBeNull();
      const tool = screen.getByText("pnpm check", { selector: ".tool-target" });
      await act(async () => release());
      if (phase === "ended during load") {
        await screen.findByText("Worked for 1s · ran 1 command");
        expect(
          document.querySelectorAll(".tool-block .msg-time, .assistant-text .msg-time"),
        ).toHaveLength(1);
        expect(document.querySelector(".tool-rows")).toBeNull();
        return;
      }
      await screen.findByTitle("Stop the run");
      expect(final()).toBeNull();
      expect(document.querySelector(".tool-target")).toBe(tool);
      act(() => emit({ type: "run_end", data: {} }));
      expect(document.querySelector(".tool-rows")).toBeNull();
      expect(final()).toBeTruthy();
    },
  );

  it("shows saved reply actions on restore before the session identity arrives", async () => {
    const sessionPath = "/s/restore-actions.jsonl";
    const completedReply = { conversationId: "restored", runId: "saved" };
    const history = [{ ...row("Ready", "assistant"), completedReply }];
    let finish!: () => void;
    openSession((command) => {
      if (command === "window_restore_target") return { ...state, sessionPath };
      if (command === "agent_history_preview" || command === "agent_history") return { history };
      if (command === "agent_state")
        return new Promise((resolve) => {
          finish = () => resolve({ ...state, sessionPath, conversationId: "restored" });
        });
      return undefined;
    });
    render(<App />);
    const share = await screen.findByText("Share review");
    expect(share.closest("[inert]")).not.toBeNull();
    await act(async () => finish());
    await waitFor(() => expect(share.closest("[inert]")).toBeNull());
    expect(screen.getByText("Share review")).toBe(share);
  });

  it("keeps preview rows and the reader's scroll when the full session arrives", async () => {
    const history = [row("Read here"), row("Original reply", "assistant")];
    const sessionPath = "/s/preview.jsonl";
    let finish!: () => void;
    const full = new Promise((resolve) => {
      finish = () => resolve({ history: [...history, row("New question")] });
    });
    openSession((command) => {
      if (command === "window_restore_target" || command === "agent_state")
        return { ...state, sessionPath };
      if (command === "agent_history_preview") return { history };
      if (command === "agent_history") return full;
      return undefined;
    });
    render(<App />);
    const original = await screen.findByText("Read here", { selector: ".user-msg" });
    const chat = document.querySelector<HTMLElement>(".transcript")!;
    Object.defineProperties(chat, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
    chat.scrollTop = 1150;
    fireEvent.wheel(chat, { deltaY: -350 });
    fireEvent.scroll(chat);
    const scroll = vi.mocked(chat.scrollTo);
    scroll.mockClear();
    await act(async () => finish());
    await screen.findByText("New question", { selector: ".user-msg" });
    expect(screen.getByText("Read here", { selector: ".user-msg" })).toBe(original);
    expect(scroll).not.toHaveBeenCalled();
    expect(chat.scrollTop).toBe(1150);
  });

  it("keeps a pending preview when the ready frame has no questions to reconcile", async () => {
    const restored = { ...state, sessionPath: "/s/ready.jsonl" };
    let preview!: () => void;
    openSession((command) => {
      if (command === "window_restore_target") return restored;
      if (command === "agent_history_preview")
        return new Promise((resolve) => {
          preview = () => resolve({ history: [row("Restored preview")] });
        });
      if (command === "agent_history") return new Promise(() => {});
      return undefined;
    });
    const emit = sessionEvents();
    render(<App />);
    await waitFor(() => expect(preview).toBeTypeOf("function"));
    act(() => emit({ type: "ready", data: { ...restored, openAsks: [], openAskPrompts: [] } }));
    await act(async () => preview());
    expect(await screen.findByText("Restored preview", { selector: ".user-msg" })).toBeTruthy();
  });

  it("pins a newly revealed line in its commit, before resize delivery", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    openSession((command) =>
      command === "agent_history" ? { history: [row("Read this")] } : undefined,
    );
    const emit = sessionEvents();
    render(<App />);
    const first = await screen.findByText("Read this", { selector: ".user-msg" });
    const chat = first.closest<HTMLElement>(".transcript")!;
    act(() => {
      emit({ type: "run_start", data: {} });
      emit({ type: "text_delta", data: { text: "First words. " } });
    });
    await waitFor(() => expect(chat.textContent).toContain("First words."));
    Object.defineProperties(chat, {
      scrollHeight: { get: () => (chat.textContent?.includes("wrapped") ? 926 : 900) },
      clientHeight: { value: 900 },
      scrollTo: { value: () => (chat.scrollTop = chat.scrollHeight - chat.clientHeight) },
    });
    const gaps: number[] = [];
    const observer = new MutationObserver(() => {
      if (chat.textContent?.includes("wrapped"))
        gaps.push(chat.scrollHeight - chat.clientHeight - chat.scrollTop);
    });
    observer.observe(chat, { childList: true, characterData: true, subtree: true });
    onTestFinished(() => observer.disconnect());
    act(() => emit({ type: "text_delta", data: { text: "A wrapped line. " } }));
    await waitFor(() => expect(chat.textContent).toContain("A wrapped line."));
    expect(gaps[0]).toBe(0);
  });

  it("does not replace a live reply when a slow preview arrives", async () => {
    let preview!: () => void;
    openSession((command) => {
      if (command === "window_restore_target") return { ...state, sessionPath: "/s/live.jsonl" };
      if (command === "agent_history_preview")
        return new Promise((resolve) => {
          preview = () => resolve({ history: [row("Outdated reply", "assistant")] });
        });
      if (command === "agent_history") return new Promise(() => {});
      return undefined;
    });
    const emit = sessionEvents();
    render(<App />);
    await waitFor(() => expect(preview).toBeTypeOf("function"));
    act(() => {
      emit({ type: "run_start", data: {} });
      emit({ type: "text_delta", data: { text: "Live response" } });
    });
    const chat = document.querySelector(".transcript")!;
    await waitFor(() => expect(chat.textContent).toContain("Live response"));
    await act(async () => preview());
    expect(chat.textContent).toContain("Live response");
    expect(chat.textContent).not.toContain("Outdated reply");
  });

  it("opens the transcript and controls without waiting for the slash menu or project tasks", async () => {
    openSession((command) => {
      if (command === "agent_commands" || command === "agent_tasks") return new Promise(() => {});
      if (command === "agent_history") return { history: [row("Ready to read")] };
      return undefined;
    });
    render(<App />);
    await screen.findByText("Ready to read", { selector: ".user-msg" });
    expect(screen.getByRole("button", { name: "More" }).closest("[inert]")).toBeNull();
  });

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
                lastActiveMs: Date.now(),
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

describe("switching back to a session", () => {
  it.each(["reader position", "rendered rows"])(
    "restores %s before fresh history answers",
    async (what) => {
      let open = "/s/alpha.jsonl";
      let holdAlpha = false;
      const said: Record<string, string> = {
        "/s/alpha.jsonl": "alpha question",
        "/s/beta.jsonl": "beta question",
      };
      const session = (id: string, preview: string) => ({
        id,
        path: `/s/${id}.jsonl`,
        preview,
        lastActiveDisplay: "now",
        lastActiveMs: Date.now(),
        messageCount: 2,
      });
      openSession((command, args) => {
        switch (command) {
          case "agent_projects":
            return {
              projects: [
                {
                  name: "app",
                  path: state.cwd,
                  lastActiveMs: Date.now(),
                  lastActiveDisplay: "now",
                  sources: ["ggcoder"],
                },
              ],
            };
          case "agent_sessions":
            return {
              sessions: [session("alpha", "Alpha work"), session("beta", "Beta work")],
              hasMore: false,
            };
          // No window report: a row the window already has open would just stay put.
          case "list_window_sessions":
            return [];
          case "select_project":
            open = (args as { sessionPath: string }).sessionPath;
            return null;
          case "agent_state":
            return { ...state, sessionPath: open };
          case "agent_history":
            if (open === "/s/alpha.jsonl" && holdAlpha) return new Promise(() => {});
            return { history: [row(said[open]!)] };
          default:
            return undefined;
        }
      });
      render(<App />);
      const bubble = () => document.querySelector(".user-msg")?.textContent;
      const sidebarRow = (title: string): HTMLElement =>
        document.querySelector<HTMLElement>(`.srow[title^="${title}"]`)!;
      await waitFor(() => expect(bubble()).toBe("alpha question"));
      await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());

      const chat = () => document.querySelector<HTMLElement>(".transcript")!;
      const original = document.querySelector(".user-msg");
      const rect = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.parentElement?.matches(".transcript")
          ? new DOMRect(0, -this.parentElement.scrollTop, 600, 2000)
          : rect.call(this);
      });
      vi.mocked(chat().scrollTo).mockImplementation(function (this: HTMLElement) {
        this.scrollTop = 1500;
      });
      Object.defineProperties(chat(), {
        scrollHeight: { value: 2000 },
        clientHeight: { value: 500 },
      });
      chat().scrollTop = 700;
      fireEvent.wheel(chat(), { deltaY: -800 });
      fireEvent.scroll(chat());
      fireEvent.click(sidebarRow("Beta work"));
      await waitFor(() => expect(bubble()).toBe("beta question"));

      holdAlpha = true;
      fireEvent.click(sidebarRow("Alpha work"));
      // Its history never answers here: what shows is the copy this window kept.
      await waitFor(() => expect(open).toBe("/s/alpha.jsonl"));
      await waitFor(() => expect(bubble()).toBe("alpha question"));
      expect(document.querySelector(".transcript-skeleton")).toBeNull();
      if (what === "reader position") expect(chat().scrollTop).toBe(700);
      else expect(document.querySelector(".user-msg") === original).toBe(true);
    },
  );
});

describe("reopening a session whose critters are out", () => {
  it("shows them still working, then finishes the same row from their live update", async () => {
    const worker = {
      agent_id: "aaaa1111",
      task_name: "scout",
      state: "running" as const,
      started_at: 1,
      updated_at: 2,
      elapsed_ms: 1,
      turn_count: 1,
      tool_use_count: 1,
      token_usage: { input: 1, output: 1 },
    };
    const history: HistoryEntry[] = [
      row("look into it"),
      {
        ...row("", "assistant"),
        subagentGroup: [
          { id: worker.agent_id, agentName: "scout", status: "done", toolUseCount: 1, worker },
        ],
      },
    ];
    openSession((command) => (command === "agent_history" ? { history } : undefined));
    const emit = sessionEvents();
    render(<App />);
    const shown = (lines: readonly string[]) =>
      screen.queryAllByText((text) => lines.includes(text)).length;
    await waitFor(() => expect(shown(CRITTER_LINES.launched.one)).toBe(1));
    expect(shown(CRITTER_LINES.succeeded.one)).toBe(0);

    act(() =>
      emit({ type: "subagent_state", data: { ...worker, state: "completed", updated_at: 3 } }),
    );
    await waitFor(() => expect(shown(CRITTER_LINES.succeeded.one)).toBe(1));
    expect(shown(CRITTER_LINES.launched.one)).toBe(0);
  });
});

describe("reopening a session with work under way", () => {
  it("shows the image being generated and the command still running, and finishes both", async () => {
    const history: HistoryEntry[] = [
      row("draw a fox"),
      {
        ...row("", "assistant"),
        generatingImage: { toolCallId: "g1", prompt: "a fox", gif: false, startedAt: Date.now() },
      },
      {
        ...row("", "assistant"),
        shell: {
          runId: "sh-1",
          command: "pnpm test",
          cwd: state.cwd,
          exitCode: null,
          durationMs: 0,
          cancelled: false,
          output: "first",
          truncated: false,
          running: { startedAt: Date.now(), outputEnd: 5 },
        },
      },
    ];
    openSession((command) => {
      if (command === "agent_history") return { history };
      if (command === "agent_state") return { ...state, running: true };
      return undefined;
    });
    const emit = sessionEvents();
    render(<App />);
    const command = () => screen.queryByRole("group", { name: "Command: pnpm test" })?.textContent;
    await waitFor(() => expect(command()).toContain("first"));
    expect(document.querySelectorAll(".img-grid")).toHaveLength(1);

    act(() => {
      emit({ type: "shell_output", data: { id: "sh-1", chunk: " second", end: 12 } });
      emit({ type: "shell_end", data: { id: "sh-1", exitCode: 0, durationMs: 5 } });
      emit({ type: "tool_call_end", data: { toolCallId: "g1", isError: true } });
    });
    await waitFor(() => expect(command()).toContain("exit 0"));
    expect(command()).toContain("first second");
    expect(document.querySelectorAll(".img-grid")).toHaveLength(0);
  });
});

describe("work that ends while its session loads", () => {
  it("doesn't leave a failed image, a command or a critter looking busy", async () => {
    let answer!: () => void;
    const history: HistoryEntry[] = [
      row("draw a fox"),
      {
        ...row("", "assistant"),
        tools: {
          calls: [
            { id: "t1", name: "bash", args: { command: "ls" }, isError: false, running: true },
          ],
        },
      },
      {
        ...row("", "assistant"),
        generatingImage: { toolCallId: "g1", prompt: "a fox", gif: false, startedAt: Date.now() },
      },
      {
        ...row("", "assistant"),
        generatingImage: { toolCallId: "g2", prompt: "an owl", gif: false, startedAt: Date.now() },
      },
      {
        ...row("", "assistant"),
        subagentGroup: [{ id: "s1", agentName: "scout", status: "running", toolUseCount: 0 }],
      },
    ];
    openSession((command) => {
      if (command === "agent_state") return { ...state, running: true };
      if (command === "agent_history")
        return new Promise((resolve) => (answer = () => resolve({ history })));
      return undefined;
    });
    const emit = sessionEvents();
    render(<App />);
    await waitFor(() => expect(answer).toBeTypeOf("function"));
    act(() => {
      emit({ type: "tool_call_end", data: { toolCallId: "g1", isError: true } });
      emit({ type: "tool_call_end", data: { toolCallId: "t1", isError: false, result: "a.ts" } });
      emit({ type: "tool_call_end", data: { toolCallId: "s1", isError: false } });
    });
    await act(async () => answer());

    const critters = (lines: readonly string[]) =>
      screen.queryAllByText((text) => lines.includes(text)).length;
    await waitFor(() => expect(critters(CRITTER_LINES.succeeded.one)).toBe(1));
    // The other image is still on its way.
    expect(document.querySelectorAll(".img-grid")).toHaveLength(1);
  });
});

describe("reopening a long conversation", () => {
  it("keeps the saved row when the preview only contains its neighbors", async () => {
    const { useTranscriptScroll } = await import("./useTranscriptScroll");
    const { createChatLayoutMotion } = await import("./chat-layout-motion");
    const { bookmark } = await import("./transcript-window");
    const root = document.createElement("div");
    document.body.append(root);
    onTestFinished(() => root.remove());
    const scrollRef = { current: root };
    const chatLayout = createChatLayoutMotion(() => ({ transcript: root, surfaces: [] }));
    const items = Array.from({ length: 21 }, (_, i) => ({
      kind: "user" as const,
      text: `question ${i}`,
      id: i + 1,
    }));
    const saved = bookmark(items, 0, 21, { id: 1, offset: -40, part: 0 })!;
    saved.before = 0;
    const session = { path: "/a" };
    const { result, rerender } = renderHook(
      ({ hydrating }) =>
        useTranscriptScroll({
          items: hydrating ? items.slice(1) : items,
          scrollRef,
          chatLayout,
          hydrating,
        }),
      { initialProps: { hydrating: true } },
    );
    const neighbor = document.createElement("div");
    neighbor.dataset.rowId = "2";
    neighbor.getBoundingClientRect = () => new DOMRect(0, 0, 400, 100);
    root.append(neighbor);
    result.current.places.save(session, saved);
    act(() => result.current.switchReading(null, session));
    act(() => result.current.preserveReading(session));
    const original = document.createElement("div");
    original.dataset.rowId = "1";
    original.getBoundingClientRect = () => new DOMRect(0, -root.scrollTop, 400, 100);
    root.prepend(original);
    rerender({ hydrating: false });
    expect(result.current.visibleItems[0].id).toBe(1);
    expect(root.scrollTop).toBe(40);
  });

  it("fetches older typed prompts when the newest page only has attachments", async () => {
    openSession((command, args) => {
      if (command !== "agent_history") return undefined;
      return (args as { before?: number }).before
        ? { history: [row("Earlier typed question")] }
        : { history: [{ ...row(""), images: ["data:image/png;base64,AAAA"] }], before: 1 };
    });
    render(<App />);
    await screen.findByLabelText("Open attached image");
    const input = document.querySelector(".inputrow textarea") as HTMLTextAreaElement;
    fireEvent.keyDown(input, { key: "ArrowUp" });
    await screen.findByText("Earlier typed question", { selector: ".user-msg" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.value).toBe("Earlier typed question");
  });

  it("drops a pending page when a session reset clears the transcript", async () => {
    let finish: ((page: { history: HistoryEntry[] }) => void) | undefined;
    openSession((command, args) => {
      if (command !== "agent_history") return undefined;
      if ((args as { before: number | null }).before)
        return new Promise((resolve) => {
          finish = resolve;
        });
      return { history: [row("recent")], before: 42 };
    });
    const send = sessionEvents();
    render(<App />);
    await screen.findByText("recent", { selector: ".user-msg" });
    fireEvent.wheel(document.querySelector(".transcript")!, { deltaY: -30 });
    await waitFor(() => expect(finish).toBeDefined());
    act(() => send({ type: "session_reset", data: { sessionPath: "/new" } }));
    await act(async () => finish!({ history: [row("stale page")] }));
    expect(document.querySelector(".transcript .user-msg")).toBeNull();
  });

  it("only fetches older turns on demand and keeps the original row anchored", async () => {
    const reads: unknown[] = [];
    let finish!: (reply: { history: HistoryEntry[] }) => void;
    openSession((command, args) => {
      if (command !== "agent_history") return undefined;
      reads.push(args);
      if (reads.length === 1)
        return { history: Array.from({ length: 20 }, (_, i) => row(`turn ${i + 1}`)), before: 1 };
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    render(<App />);
    const first = await screen.findByText("turn 1", { selector: ".user-msg" });
    const chat = document.querySelector<HTMLElement>(".transcript")!;
    const anchor = chat.firstElementChild!;
    Object.defineProperties(chat, { scrollHeight: { value: 2400 }, clientHeight: { value: 400 } });
    anchor.getBoundingClientRect = () =>
      new DOMRect(0, Array.from(chat.children).indexOf(anchor) * 100 - chat.scrollTop, 400, 100);
    expect(reads).toEqual([{ limit: 20, before: null }]);
    chat.scrollTop = 100;
    fireEvent.wheel(chat, { deltaY: -100 });
    fireEvent.scroll(chat);
    fireEvent.scroll(chat);
    await waitFor(() =>
      expect(reads).toEqual([
        { limit: 20, before: null },
        { limit: 20, before: 1 },
      ]),
    );
    chat.scrollTop = 60;
    fireEvent.scroll(chat);
    await act(async () => finish({ history: [row("turn 0")] }));
    expect(await screen.findByText("turn 0", { selector: ".user-msg" })).toBeTruthy();
    expect(screen.getByText("turn 1", { selector: ".user-msg" })).toBe(first);
    expect(anchor.getBoundingClientRect().top).toBe(-60);
    expect(chat.scrollTop).toBeGreaterThan(60);
    fireEvent.scroll(chat);
    expect(reads).toHaveLength(2);
  });

  it("paints newest rows first and holds the reader's place as older rows mount", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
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
    // Only the newest rows first (jsdom has no layout, so the view counts as full).
    expect(questions()).toEqual(
      history
        .slice(-TAIL_FIRST_ROWS)
        .filter((h) => h.role === "user")
        .map((h) => h.text),
    );
    // Scroll up during the first frame. Each row prepended above adds 100px.
    const chat = document.querySelector<HTMLElement>(".transcript")!;
    const reading = chat.firstElementChild!;
    Object.defineProperties(chat, {
      scrollHeight: { get: () => chat.children.length * 100 },
      clientHeight: { value: 400 },
    });
    vi.spyOn(reading, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, [...chat.children].indexOf(reading) * 100 - chat.scrollTop, 600, 100),
    );
    chat.scrollTop = 55;
    fireEvent.wheel(chat, { deltaY: -350 });
    fireEvent.scroll(chat);
    // Then a few older rows a frame, never all in one. Each frame is asked for after a paint.
    await waitFor(() => {
      flushFrame();
      expect(questions().length).toBeGreaterThan(1);
    });
    expect(questions().length).toBeLessThan(20);
    expect(reading.getBoundingClientRect().top).toBe(-55);
    await waitFor(() => {
      flushFrame();
      expect(questions()).toHaveLength(20);
    });
    expect(questions()[0]).toBe("question 0");
    expect(reading.getBoundingClientRect().top).toBe(-55);
  });
});

describe("switching back to a session mid-run", () => {
  it("shows its run's time, step and plan from the state it fetches", async () => {
    // Regression: the stream's `ready` frame landed before the switch cleared
    // the window, so plan steps, tokens, elapsed time and "Working…" vanished.
    const working = {
      ...state,
      running: true,
      runState: "running",
      runProgress: {
        startedAt: Date.now() - 125_000,
        outputTokens: 4321,
        step: { kind: "tool", name: "bash", command: "pnpm test" },
      },
      planProgress: { total: 3, completed: [1] },
    } as AgentState;
    let answerState!: () => void;
    const stateHeld = new Promise<AgentState>((resolve) => (answerState = () => resolve(working)));
    openSession((command) => (command === "agent_state" ? stateHeld : undefined));
    render(<App />);
    // While it opens, no working line shows (no blank "0s" run).
    const line = () => document.querySelector(".working-line");
    expect(line()).toBeNull();
    answerState();
    await waitFor(() =>
      expect(line()?.querySelector(".working-step")?.textContent).toBe("step 2 of 3"),
    );
    expect(line()?.getAttribute("data-state")).toBe("working");
    expect(line()?.querySelector(".working-time")?.textContent).toMatch(/^2m/);
  });
});

describe("reopening a session shows how it stands", () => {
  // Regression: these came only with the stream's `ready` frame, which a switch
  // cleared, so the plan box vanished and a stopped run left no trace.
  it("keeps the planning discussion and shows approval instead of the internal instruction", async () => {
    const prompt = "The plan has been approved. Implement it now, following each step in order.";
    openSession((command) =>
      command === "agent_history"
        ? {
            history: [
              row("Organize my books"),
              row("I suggest sorting by title.", "assistant"),
              row(prompt),
              row("Sorted.", "assistant"),
            ],
          }
        : undefined,
    );
    render(<App />);
    expect(await screen.findByText("Sorted.")).toBeTruthy();
    expect(screen.getByText("I suggest sorting by title.")).toBeTruthy();
    expect(screen.getByText(/Plan (accepted|locked in|approved)/)).toBeTruthy();
    expect(screen.queryByText(prompt)).toBeNull();
  });

  it("puts back a plan waiting for review", async () => {
    const waiting = {
      ...state,
      pendingPlan: { planPath: "/p/plan.md", content: "1. Do the thing\n2. Check it" },
    } as AgentState;
    openSession((command) => (command === "agent_state" ? waiting : undefined));
    render(<App />);
    await waitFor(() => expect(document.querySelector(".plan-review")).not.toBeNull());
  });

  it("says where the user stopped a run, and with what", async () => {
    const stopped: HistoryEntry = { ...row("", "assistant"), stopped: { source: "esc" } };
    openSession((command) =>
      command === "agent_history"
        ? { history: [row("measure it"), row("Measuring now.", "assistant"), stopped] }
        : undefined,
    );
    render(<App />);
    expect(await screen.findByText("You stopped this run with Esc.")).toBeTruthy();
  });
});

describe("switching sessions", () => {
  // Regression: coming from a working session marked the next one ✓ (a run
  // "finished" as the flag fell), and a stopped run's ✗ followed you too.
  it("reports the opened session as idle, not as a run that just finished", async () => {
    let current: AgentState = { ...state, running: true, runState: "running" };
    const reports: Array<{ status: string; sessionPath: string | null }> = [];
    openSession((command, args) => {
      switch (command) {
        case "agent_state":
          return current;
        case "report_window_session":
          reports.push((args as { report: { status: string; sessionPath: string | null } }).report);
          return null;
        case "agent_projects":
          return {
            projects: [
              {
                name: "app",
                path: state.cwd,
                lastActiveMs: Date.now(),
                lastActiveDisplay: "now",
                sources: ["ggcoder"],
              },
            ],
          };
        case "agent_sessions":
          return {
            sessions: [
              {
                id: "busy",
                path: "/s/busy.jsonl",
                preview: "Busy work",
                lastActiveDisplay: "now",
                messageCount: 4,
              },
              {
                id: "quiet",
                path: "/s/quiet.jsonl",
                preview: "Quiet work",
                lastActiveDisplay: "now",
                messageCount: 4,
              },
            ],
            hasMore: false,
          };
        case "list_window_sessions":
          return [];
        case "select_project":
          current = { ...state, running: false, runState: "idle", sessionPath: "/s/quiet.jsonl" };
          return null;
        default:
          return undefined;
      }
    });
    render(<App />);
    await waitFor(() => expect(reports.some((r) => r.status === "run")).toBe(true));
    const quiet = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.srow[title^="Quiet work"]');
      if (!el) throw new Error("no row yet");
      return el;
    });
    fireEvent.click(quiet);
    await waitFor(() => expect(reports.some((r) => r.sessionPath === "/s/quiet.jsonl")).toBe(true));
    const opened = reports.filter((r) => r.sessionPath === "/s/quiet.jsonl");
    expect(opened.map((r) => r.status)).not.toContain("ok");
    expect(opened[opened.length - 1]?.status).toBe("idle");
  });
});

describe("while a session switch lands", () => {
  const projects = [
    { name: "alpha", path: "/p/alpha" },
    { name: "beta", path: "/p/beta" },
  ];
  const sessionsOf: Record<string, { id: string; preview: string }[]> = {
    "/p/alpha": [
      { id: "a1", preview: "Alpha one" },
      { id: "a2", preview: "Alpha two" },
    ],
    "/p/beta": [{ id: "b1", preview: "Beta work" }],
  };
  const head = () => {
    const title = document.querySelector(".head-title, .wtitle");
    return {
      folder: title?.querySelector(".sub")?.textContent ?? null,
      title: title?.querySelector(".trunc:not(.sub)")?.textContent ?? null,
    };
  };

  function twoProjects(answer: (command: string, args: unknown) => unknown, dir = "/s"): void {
    openSession((command, args) => {
      const own = answer(command, args);
      if (own !== undefined) return own;
      switch (command) {
        case "window_restore_target":
          return { mode: "code", cwd: "/p/alpha", sessionPath: `${dir}/a1.jsonl` };
        case "agent_projects":
          return {
            projects: projects.map((p) => ({
              ...p,
              lastActiveMs: Date.now(),
              lastActiveDisplay: "now",
              sources: ["ggcoder"],
            })),
          };
        case "agent_sessions":
          return {
            sessions: sessionsOf[(args as { cwd: string }).cwd]!.map((s) => ({
              id: s.id,
              conversationId: `root-${s.id}`,
              path: `${dir}/${s.id}.jsonl`,
              preview: s.preview,
              lastActiveDisplay: "now",
              lastActiveMs: Date.now(),
              messageCount: 2,
            })),
            hasMore: false,
          };
        case "list_window_sessions":
          return [];
        default:
          return undefined;
      }
    });
  }
  const sidebarRow = (title: string): HTMLElement =>
    document.querySelector<HTMLElement>(`.srow[title^="${title}"]`)!;

  it("drops earlier pages arriving after a switch", async () => {
    let path = "/s/a1.jsonl";
    let finish: ((page: { history: HistoryEntry[] }) => void) | undefined;
    twoProjects((command, args) => {
      if (command === "select_project") {
        path = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      if (command === "agent_state") return { ...state, cwd: "/p/alpha", sessionPath: path };
      if (command === "agent_history") {
        if ((args as { before: number | null }).before)
          return new Promise((resolve) => {
            finish = resolve;
          });
        return { history: [row(path)], before: 7 };
      }
      return undefined;
    });
    render(<App />);
    await screen.findByText(path, { selector: ".user-msg" });
    fireEvent.wheel(document.querySelector(".transcript")!, { deltaY: -100 });
    await waitFor(() => expect(finish).toBeDefined());
    fireEvent.click(sidebarRow("Alpha two"));
    await screen.findByText("/s/a2.jsonl", { selector: ".user-msg" });
    await act(async () => finish!({ history: [row("late old session")] }));
    expect(screen.queryByText("late old session")).toBeNull();
  });

  it("shows history immediately when the preview misses and skips a cached hover read", async () => {
    const boot = await import("./boot");
    const motion = await import("./transcript-motion");
    const hold = vi.spyOn(motion, "revealWhenSettled");
    const preview = vi.spyOn(agent, "previewHistory").mockResolvedValue(null);
    let path = "/s/a1.jsonl";
    twoProjects((command, args) => {
      if (command === "select_project") {
        path = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      if (command === "agent_state") return { ...state, cwd: "/p/alpha", sessionPath: path };
      if (command === "agent_history") return { history: [row(path)] };
      return undefined;
    });
    render(<App />);
    await screen.findByText(path, { selector: ".user-msg" });
    boot.markAppReady();
    onTestFinished(boot.resetAppReadyForTests);
    hold.mockClear();
    preview.mockClear();
    fireEvent.click(sidebarRow("Alpha two"));
    await screen.findByText("/s/a2.jsonl", { selector: ".user-msg" });
    expect(hold).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledWith("/s/a2.jsonl", "/p/alpha");
    vi.useFakeTimers();
    try {
      fireEvent.pointerEnter(sidebarRow("Alpha one"));
      act(() => void vi.advanceTimersByTime(100));
      fireEvent.pointerEnter(sidebarRow("Beta work"));
      fireEvent.pointerLeave(sidebarRow("Beta work"));
      act(() => void vi.advanceTimersByTime(100));
      expect(preview).toHaveBeenCalledTimes(1);
      fireEvent.focus(sidebarRow("Beta work"));
      expect(preview).toHaveBeenLastCalledWith("/s/b1.jsonl", "/p/beta");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps reply controls mounted through preview, load and a return to the same session", async () => {
    let path = "/actions/a1.jsonl";
    let resume!: () => void;
    const id = (file: string) => (file.endsWith("a1.jsonl") ? "root-a1" : "root-a2");
    const saved = (file: string) => {
      const completedReply = { conversationId: id(file), runId: "run" };
      return {
        history: [
          { ...row(id(file), "assistant"), completedReply },
          {
            ...row("", "assistant"),
            turnReview: { ...completedReply, count: 2, uncertain: false },
          },
        ],
      };
    };
    twoProjects((command, args) => {
      if (command === "agent_history_preview") return saved((args as { path: string }).path);
      if (command === "agent_history") return saved(path);
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: path, conversationId: id(path) };
      if (command === "select_project")
        return new Promise((resolve) => {
          resume = () => {
            path = (args as { sessionPath: string }).sessionPath;
            resolve(null);
          };
        });
      return undefined;
    }, "/actions");
    render(<App />);
    const actions = () => screen.getByLabelText("Reply actions");
    await waitFor(() => expect(actions().hasAttribute("inert")).toBe(false));
    const original = screen.getByText("Share review");
    for (const [title, text] of [
      ["Alpha two", "root-a2"],
      ["Alpha one", "root-a1"],
    ]) {
      fireEvent.click(sidebarRow(title));
      await screen.findByText(text);
      const group = actions();
      expect(group.hasAttribute("inert")).toBe(true);
      const buttons = [...group.querySelectorAll("button")];
      expect(buttons.map((b) => b.textContent)).toEqual([
        "Review 2 files",
        "Share review",
        "Ask Ken",
      ]);
      expect(screen.getAllByText("Review 2 files")).toHaveLength(1);
      await act(async () => resume());
      await waitFor(() => expect(actions().hasAttribute("inert")).toBe(false));
      expect(actions()).toBe(group);
      buttons.forEach((button) => expect(group.contains(button)).toBe(true));
    }
    expect(screen.getByText("Share review")).toBe(original);
  });

  it("traverses confirmed visits, leaves a failed move in place and branches after Back", async () => {
    let path = "/s/a1.jsonl";
    let reject = false;
    const selections: string[] = [];
    twoProjects((command, args) => {
      if (command === "select_project") {
        const next = (args as { sessionPath: string }).sessionPath;
        selections.push(next);
        if (reject) return Promise.reject(new Error("Could not load session"));
        path = next;
        return null;
      }
      if (command === "agent_state") return { ...state, cwd: "/p/alpha", sessionPath: path };
      if (command === "agent_history") return { history: [row(path)] };
      return undefined;
    });
    render(<App />);
    const withinChat = (value: string) =>
      waitFor(() =>
        expect(document.querySelector(".transcript .user-msg")?.textContent).toBe(value),
      );
    const button = (label: string) =>
      document.querySelector<HTMLButtonElement>(`.session-nav [aria-label="${label}"]`)!;
    await withinChat("/s/a1.jsonl");
    expect(button("Back").disabled).toBe(true);
    fireEvent.click(sidebarRow("Alpha two"));
    await withinChat("/s/a2.jsonl");
    await waitFor(() => expect(button("Back").disabled).toBe(false));
    reject = true;
    fireEvent.click(button("Back"));
    await waitFor(() => expect(selections).toHaveLength(2));
    await withinChat("/s/a2.jsonl");
    expect(button("Forward").disabled).toBe(true);
    reject = false;
    fireEvent.keyDown(window, { ctrlKey: true, key: "[" });
    await withinChat("/s/a1.jsonl");
    await waitFor(() => expect(button("Forward").disabled).toBe(false));
    fireEvent.click(button("Forward"));
    await withinChat("/s/a2.jsonl");
    await waitFor(() => expect(button("Forward").disabled).toBe(true));
    fireEvent.click(button("Back"));
    await waitFor(() => expect(button("Forward").disabled).toBe(false));
    fireEvent.click(sidebarRow("Beta work"));
    await withinChat("/s/b1.jsonl");
    await waitFor(() => expect(button("Forward").disabled).toBe(true));
  });

  it("skips a session removed in another window and forgets it in both directions", async () => {
    let path = "/s/a1.jsonl";
    let deleted = false;
    const selections: string[] = [];
    twoProjects((command, args) => {
      if (command === "select_project") {
        const next = (args as { sessionPath: string }).sessionPath;
        selections.push(next);
        if (deleted && next === "/s/a2.jsonl") return Promise.reject("Session not found");
        path = next;
        return null;
      }
      if (command === "agent_state") return { ...state, cwd: "/p/alpha", sessionPath: path };
      if (command === "agent_history") return { history: [row(path)] };
      return undefined;
    });
    render(<App />);
    const shown = (value: string) => screen.findByText(value, { selector: ".user-msg" });
    await shown("/s/a1.jsonl");
    fireEvent.click(sidebarRow("Alpha two"));
    await shown("/s/a2.jsonl");
    fireEvent.click(sidebarRow("Beta work"));
    await shown("/s/b1.jsonl");
    deleted = true;
    fireEvent.click(document.querySelector('.session-nav [aria-label="Back"]')!);
    await shown("/s/a1.jsonl");
    const forward = screen.getByRole("button", { name: "Forward" });
    await waitFor(() => expect(forward.hasAttribute("disabled")).toBe(false));
    fireEvent.click(forward);
    await shown("/s/b1.jsonl");
    expect(selections.slice(2)).toEqual(["/s/a2.jsonl", "/s/a1.jsonl", "/s/b1.jsonl"]);
  });

  it("switches the draft and its attachment with the first rows, not the later session state", async () => {
    const alpha = { ...state, cwd: "/p/alpha", sessionPath: "/drafts/a1.jsonl" };
    const beta = { ...state, cwd: "/p/beta", sessionPath: "/drafts/b1.jsonl" };
    const draft = "First line\nSecond line\nThird line";
    let current = alpha;
    let resume: (() => void) | undefined;
    const send = vi.fn();
    twoProjects((command, args) => {
      if (command === "select_project") {
        current = (args as { cwd: string }).cwd === beta.cwd ? beta : alpha;
        return null;
      }
      if (command === "agent_prompt") return send();
      if (command === "agent_history_preview" || command === "agent_history")
        return { history: [row(current.cwd)] };
      if (command === "agent_state") {
        if (current === alpha && !resume) return alpha;
        return new Promise((resolve) => (resume = () => resolve(current)));
      }
      return undefined;
    }, "/drafts");
    render(<App />);
    await screen.findByText(alpha.cwd, { selector: ".user-msg" });
    const input = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(input, { target: { value: draft } });
    fireEvent.paste(input, {
      clipboardData: { files: [new File(["image"], "draft.png", { type: "image/png" })] },
    });
    await screen.findByLabelText("Remove draft.png");
    fireEvent.click(sidebarRow("Beta work"));
    await screen.findByText(beta.cwd, { selector: ".user-msg" });
    expect(input.value).toBe("");
    expect(screen.queryByLabelText("Remove draft.png")).toBeNull();
    await waitFor(() => expect(resume).toBeTypeOf("function"));
    await act(async () => resume!());
    const first = resume;
    fireEvent.click(sidebarRow("Alpha one"));
    await waitFor(() => expect(resume).not.toBe(first));
    expect(input.value).toBe(draft);
    expect(screen.getByLabelText("Remove draft.png")).toBeTruthy();
    const enhance = screen.getByRole("button", { name: "Enhance" });
    expect(enhance.hasAttribute("inert")).toBe(true);
    expect(enhance.querySelector(".enhance-text")?.textContent).toBe("Enhance");
    expect(screen.getByTitle<HTMLButtonElement>("Send").disabled).toBe(true);
    fireEvent.change(input, { target: { value: `${draft}!` } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    await act(async () => resume!());
    expect(input.value).toBe(`${draft}!`);
    expect(enhance.hasAttribute("inert")).toBe(false);
    expect(screen.getByTitle<HTMLButtonElement>("Send").disabled).toBe(false);
  });

  it.each([true, false])(
    "keeps the empty prompt steady and inactive during a switch (running: %s)",
    async (running) => {
      setDoubleCheck(true);
      onTestFinished(() => setDoubleCheck(false));
      const action = vi.fn(() => null);
      let selected = false;
      let finish!: () => void;
      twoProjects((command) => {
        if (command === "select_project") {
          selected = true;
          return null;
        }
        if (command === "agent_prompt" || command === "agent_cancel") return action();
        if (command === "agent_history") return { history: [row("Hi")] };
        if (command !== "agent_state") return undefined;
        if (!selected) return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", running };
        return new Promise((resolve) => {
          finish = () => resolve({ ...state, cwd: "/p/beta", sessionPath: "/s/b1.jsonl" });
        });
      });
      render(<App />);
      if (running) await screen.findByTitle("Stop the run");
      else await screen.findByPlaceholderText(DOUBLE_CHECK_PROMPT);
      const input = screen.getByRole<HTMLTextAreaElement>("combobox");
      fireEvent.click(sidebarRow("Beta work"));
      await waitFor(() => expect(finish).toBeDefined());
      expect(input.placeholder).toBe(DOUBLE_CHECK_PROMPT);
      const key = screen.getByTitle<HTMLButtonElement>("Send");
      expect(key.dataset.armed).toBe("true");
      expect(key.hasAttribute("inert")).toBe(true);
      fireEvent.click(key);
      fireEvent.keyDown(input, { key: "Enter" });
      await act(async () => finish());
      await waitFor(() =>
        expect(screen.getByTitle<HTMLButtonElement>("Send").disabled).toBe(false),
      );
      expect(input.placeholder).toBe(DOUBLE_CHECK_PROMPT);
      expect(key.hasAttribute("inert")).toBe(false);
      expect(action).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["running", "Stop the run"],
    ["kenRunning", "Stop Ken"],
    ["reviewPending", "Stop the run"],
  ])("shows the right inert Stop action while %s history loads", async (activity, title) => {
    setDoubleCheck(true);
    onTestFinished(() => setDoubleCheck(false));
    const cancel = vi.fn(() => null);
    let selected = false;
    let finish!: () => void;
    twoProjects((command) => {
      if (command === "select_project") {
        selected = true;
        return null;
      }
      if (command === "agent_cancel" || command === "agent_ken_cancel") return cancel();
      if (command === "agent_history" && selected)
        return new Promise((resolve) => (finish = () => resolve({ history: [] })));
      if (command === "agent_history") return { history: [row("Hi")] };
      if (command === "agent_state")
        return selected
          ? { ...state, cwd: "/p/beta", sessionPath: "/s/b1.jsonl", [activity]: true }
          : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      return undefined;
    });
    render(<App />);
    const input = await screen.findByPlaceholderText<HTMLTextAreaElement>(DOUBLE_CHECK_PROMPT);
    fireEvent.click(sidebarRow("Beta work"));
    const stop = await screen.findByTitle(title);
    expect(stop.hasAttribute("inert")).toBe(true);
    expect(input.placeholder).not.toBe(DOUBLE_CHECK_PROMPT);
    fireEvent.keyDown(input, { key: "Escape" });
    await act(async () => finish());
    await waitFor(() => expect(stop.hasAttribute("inert")).toBe(false));
    expect(screen.getByTitle(title)).toBe(stop);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("never offers Double-check in a new session, not even while it opens", async () => {
    setDoubleCheck(true);
    onTestFinished(() => setDoubleCheck(false));
    let current = "/s/a1.jsonl";
    let hold = false;
    let finish: (() => void) | undefined;
    twoProjects((command, args) => {
      if (command === "select_project") {
        current = (args as { sessionPath?: string | null }).sessionPath ?? "/s/new.jsonl";
        return null;
      }
      if (command === "agent_history")
        return { history: current === "/s/new.jsonl" ? [] : [row("Hi")] };
      if (command !== "agent_state") return undefined;
      const cwd = current === "/s/new.jsonl" ? "/p/beta" : "/p/alpha";
      const answer = { ...state, cwd, sessionPath: current };
      if (!hold) return answer;
      return new Promise((resolve) => (finish = () => resolve(answer)));
    });
    render(<App />);
    const input = await screen.findByPlaceholderText<HTMLTextAreaElement>(DOUBLE_CHECK_PROMPT);
    const usual = "Ask anything, @ to mention, / for commands";
    const open = async (click: () => void, placeholder: string): Promise<void> => {
      hold = true;
      finish = undefined;
      click();
      await waitFor(() => expect(finish).toBeTypeOf("function"));
      expect(input.placeholder).toBe(placeholder);
      hold = false;
      await act(async () => finish!());
      await waitFor(() => expect(document.querySelector(".footer-skeleton")).toBeNull());
      expect(input.placeholder).toBe(placeholder);
    };
    const fresh = await screen.findByRole("button", { name: "New session in beta" });
    await open(() => fireEvent.click(fresh), usual);
    await open(() => fireEvent.click(sidebarRow("Alpha one")), DOUBLE_CHECK_PROMPT);
    // Left unsent, it is a saved row now, but still has nothing to check.
    await open(() => fireEvent.click(sidebarRow("New session")), usual);
  });

  it("returns a late failed send to its original draft while the next history loads", async () => {
    let current = "/p/alpha";
    let rejectSend!: (error: Error) => void;
    let finish!: () => void;
    twoProjects((command, args) => {
      if (command === "select_project") {
        current = (args as { cwd: string }).cwd;
        return null;
      }
      const beta = current === "/p/beta";
      if (command === "agent_state")
        return { ...state, cwd: current, sessionPath: `/failed/${beta ? "b1" : "a1"}.jsonl` };
      if (command === "agent_prompt") return new Promise((_, reject) => (rejectSend = reject));
      if (command === "agent_history" && beta)
        return new Promise((resolve) => (finish = () => resolve({ history: [row("Beta")] })));
      if (command === "agent_history") return { history: [row("Alpha")] };
      return undefined;
    }, "/failed");
    render(<App />);
    await screen.findByText("Alpha", { selector: ".user-msg" });
    const input = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(input, { target: { value: "Alpha only" } });
    fireEvent.paste(input, {
      clipboardData: { files: [new File(["image"], "alpha.png", { type: "image/png" })] },
    });
    await screen.findByLabelText("Remove alpha.png");
    fireEvent.click(screen.getByTitle("Send"));
    await waitFor(() => expect(rejectSend).toBeTypeOf("function"));
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    await act(async () => rejectSend(new Error("not delivered")));
    expect(input.value).toBe("");
    expect(screen.queryByLabelText("Remove alpha.png")).toBeNull();
    expect(screen.queryByText("Your message wasn't sent")).toBeNull();
    await act(async () => finish());
    fireEvent.click(sidebarRow("Alpha one"));
    await waitFor(() => expect(input.value).toBe("Alpha only"));
    expect(screen.getByLabelText("Remove alpha.png")).toBeTruthy();
  });

  it("does not replace the new draft with an enhancement from the session just left", async () => {
    let finish!: () => void;
    vi.spyOn(agent, "enhancePrompt").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ enhanced: "Old result", segments: [{ kind: "text", text: "Old result" }] });
        }),
    );
    let path = "/enhance/a1.jsonl";
    twoProjects((command, args) => {
      if (command === "select_project") {
        path = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      if (command === "agent_state")
        return {
          ...state,
          sessionPath: path,
          cwd: path.endsWith("b1.jsonl") ? "/p/beta" : "/p/alpha",
        };
      return undefined;
    }, "/enhance");
    render(<App />);
    await waitFor(() =>
      expect(document.querySelector(".deck-rail")?.hasAttribute("inert")).toBe(false),
    );
    const input = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(input, { target: { value: "original" } });
    fireEvent.click(screen.getByLabelText("Enhance"));
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head().title).toBe("Beta work"));
    expect(input.readOnly).toBe(false);
    fireEvent.change(input, { target: { value: "new draft" } });
    await act(async () => finish());
    expect(input.value).toBe("new draft");
    expect(screen.queryByLabelText("Enhancing…")).toBeNull();
  });

  it("uses the listed model and meters on a cold click without waiting for a single request", async () => {
    const readout = {
      provider: "anthropic",
      model: "claude-sonnet-5-6",
      modelName: "Claude Sonnet 5.6",
      thinkingLevel: "high",
      supportedThinkingLevels: ["low", "high"],
      contextWindow: 1000,
      contextTokens: 270,
      planMode: false,
    };
    let selected = false;
    let select!: () => void;
    let finish!: () => void;
    let loadModels!: () => void;
    twoProjects((command, args) => {
      if (command === "agent_sessions" && (args as { cwd: string }).cwd === "/p/beta") {
        return {
          sessions: [
            {
              id: "b1",
              path: "/indexed/b1.jsonl",
              preview: "Beta work",
              messageCount: 2,
              lastActiveDisplay: "now",
              readout,
            },
          ],
          hasMore: false,
        };
      }
      if (command === "select_project") {
        selected = true;
        return new Promise((resolve) => {
          select = () => resolve(null);
        });
      }
      if (command === "agent_history_preview") return new Promise(() => {});
      if (command === "agent_state")
        return selected
          ? {
              ...state,
              ...readout,
              cwd: "/p/beta",
              sessionPath: "/indexed/b1.jsonl",
              contextTokens: 280,
            }
          : {
              ...state,
              cwd: "/p/alpha",
              sessionPath: "/indexed/a1.jsonl",
              contextWindow: 1000,
              contextTokens: 50,
            };
      if (command === "agent_models" && selected)
        return new Promise((resolve) => {
          loadModels = () =>
            resolve({
              models: [{ id: readout.model, name: readout.modelName, provider: readout.provider }],
            });
        });
      if (command === "agent_history" && selected)
        return new Promise((resolve) => {
          finish = () => resolve({ history: [row("Beta work")] });
        });
      return undefined;
    }, "/indexed");
    render(<App />);
    const meter = await screen.findByRole("meter", { name: "Context" });
    const model = document.querySelector<HTMLElement>(".model-key")!;
    const rail = model.closest(".deck-rail")!;
    await waitFor(() => expect(rail.hasAttribute("inert")).toBe(false));
    const checkLabel = () => {
      expect(document.querySelector(".model-key")).toBe(model);
      expect(model.style.visibility).not.toBe("hidden");
      expect(model.querySelector(".well")?.textContent).toBe("Sonnet 5.6");
      expect(model.querySelector(".model-effort")?.textContent).toBe("High");
      expect(screen.getByRole("meter", { name: "Context" })).toBe(meter);
    };
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head().title).toBe("Beta work"));
    checkLabel();
    expect(meter.getAttribute("aria-valuenow")).toBe("27");
    await act(async () => select());
    await waitFor(() => expect(meter.getAttribute("aria-valuenow")).toBe("28"));
    checkLabel();
    await act(async () => finish());
    await waitFor(() => expect(rail.hasAttribute("inert")).toBe(false));
    checkLabel();
    await act(async () => loadModels());
    checkLabel();
  });

  it("keeps a session's readout when returning before its history ever finished", async () => {
    let path = "/interrupted/a1.jsonl";
    let openCount = 0;
    twoProjects((command, args) => {
      if (command === "select_project") {
        path = (args as { sessionPath: string }).sessionPath;
        if (path.endsWith("b1.jsonl") && ++openCount === 2) return new Promise(() => {});
        return null;
      }
      if (command === "agent_state")
        return {
          ...state,
          sessionPath: path,
          cwd: path.endsWith("b1.jsonl") ? "/p/beta" : "/p/alpha",
          model: path.endsWith("b1.jsonl") ? "beta-model" : "alpha-model",
        };
      if (command === "agent_history" && path.endsWith("b1.jsonl")) return new Promise(() => {});
      return undefined;
    }, "/interrupted");
    render(<App />);
    await screen.findByText("alpha-model");
    fireEvent.click(sidebarRow("Beta work"));
    const model = await screen.findByText("beta-model");
    expect(model.closest("[inert]")).not.toBeNull();
    fireEvent.click(sidebarRow("Alpha one"));
    await screen.findByText("alpha-model");
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head().title).toBe("Beta work"));
    expect(screen.getByText("beta-model")).toBe(model);
  });

  it("paints the destination footer before selection, then uses live state before history", async () => {
    const alpha = {
      ...state,
      cwd: "/p/alpha",
      sessionPath: "/rail/a1.jsonl",
      contextWindow: 1000,
      contextTokens: 70,
      isGitRepo: true,
      gitBranch: "alpha-only",
    };
    const readout = {
      provider: "anthropic",
      model: "beta-model",
      thinkingLevel: "high",
      supportedThinkingLevels: ["low", "high"],
      planMode: true,
      contextWindow: 1000,
      contextTokens: 340,
    };
    const beta = {
      ...state,
      ...readout,
      cwd: "/p/beta",
      sessionPath: "/rail/b1.jsonl",
      contextTokens: 350,
      isGitRepo: true,
      gitBranch: "beta-only",
    };
    let current = alpha;
    let select!: () => void;
    let history!: () => void;
    twoProjects((command, args) => {
      if (command === "select_project") {
        current = (args as { cwd: string }).cwd === beta.cwd ? beta : alpha;
        return new Promise((resolve) => {
          select = () => resolve(null);
        });
      }
      if (command === "agent_state") return current;
      if (command === "agent_history_preview")
        return (args as { path: string }).path === beta.sessionPath
          ? { history: [row("Beta work")], readout }
          : { history: [row("Alpha one")] };
      if (command === "agent_history" && current === beta)
        return new Promise((resolve) => {
          history = () => resolve({ history: [row("Beta work")] });
        });
      return undefined;
    }, "/rail");
    render(<App />);
    const meter = await screen.findByRole("meter", { name: "Context" });
    const rail = document.querySelector(".deck-rail")!;
    const model = rail.querySelector(".model-key")!;
    await waitFor(() => expect(rail.hasAttribute("inert")).toBe(false));
    expect(model.textContent).toContain(alpha.model);
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head().title).toBe("Beta work"));
    expect(rail.hasAttribute("inert")).toBe(true);
    expect(model.textContent).toContain("beta-model");
    expect(model.textContent).toContain("High");
    expect(rail.textContent).toContain("Plan mode");
    expect(rail.textContent).not.toContain("alpha-only");
    expect(meter.getAttribute("aria-valuenow")).toBe("34");
    await act(async () => select());
    await waitFor(() => expect(meter.getAttribute("aria-valuenow")).toBe("35"));
    expect(rail.textContent).toContain("beta-only");
    expect(rail.hasAttribute("inert")).toBe(true);
    await act(async () => history());
    await waitFor(() => expect(rail.hasAttribute("inert")).toBe(false));
    fireEvent.click(sidebarRow("Alpha one"));
    await waitFor(() => expect(head().title).toBe("Alpha one"));
    expect(rail.hasAttribute("inert")).toBe(true);
    expect(rail.textContent).toContain("alpha-only");
    expect(rail.textContent).not.toContain("Plan mode");
    expect(model.textContent).toContain(alpha.model);
    expect(meter.getAttribute("aria-valuenow")).toBe("7");
    await act(async () => select());
  });

  it("keeps the original title and one row when a compacted session changes files again", async () => {
    const reports: string[] = [];
    twoProjects((command, args) => {
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
      if (command === "agent_history")
        return { history: [{ ...row(""), compacted: true }, row("Continue where we left off")] };
      if (command === "report_window_session") {
        reports.push((args as { report: { sessionPath: string } }).report.sessionPath);
        return null;
      }
      return undefined;
    });
    const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
    vi.mocked(agent.subscribe).mockImplementation((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    });
    render(<App />);
    const bubble = await screen.findByText("Continue where we left off", { selector: ".user-msg" });
    await waitFor(() => expect(sidebarRow("Alpha one")).not.toBeNull());
    expect(head().title).toBe("Alpha one");
    act(() => {
      for (const listener of listeners)
        listener({ type: "session_continued", data: { from: "/s/a1.jsonl", to: "/s/a3.jsonl" } });
    });
    await waitFor(() => expect(reports).toContain("/s/a3.jsonl"));
    expect(document.querySelectorAll('.srow[title^="Alpha one"]')).toHaveLength(1);
    expect(head().title).toBe("Alpha one");
    expect(bubble.isConnected).toBe(true);
  });

  // Regression: the copy kept while a compaction ran put "A critter is…" back on every return.
  it("doesn't bring back a compaction's notice on returning to a session it finished in", async () => {
    let open = "/notice/a1.jsonl";
    twoProjects((command, args) => {
      if (command === "select_project") {
        open = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      const alpha = open === "/notice/a1.jsonl";
      if (command === "agent_state")
        return { ...state, cwd: alpha ? "/p/alpha" : "/p/beta", sessionPath: open };
      if (command === "agent_history")
        return { history: [row(alpha ? "alpha question" : "beta question")] };
      return undefined;
    }, "/notice");
    const send = sessionEvents();
    render(<App />);
    const bubble = (text: string) => screen.findByText(text, { selector: ".user-msg" });
    await bubble("alpha question");
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    act(() => send({ type: "compaction_start", data: { messageCount: 40 } }));
    await screen.findByText(/^A critter is/);

    fireEvent.click(sidebarRow("Beta work"));
    await bubble("beta question");
    fireEvent.click(sidebarRow("Alpha one"));
    await bubble("alpha question");
    expect(screen.queryByText(/^A critter is/)).toBeNull();
  });

  it("paints the chosen sand on click and keeps it mounted through the session load", async () => {
    let selected = false;
    let finish!: () => void;
    twoProjects((command) => {
      if (command === "select_project") {
        selected = true;
        return null;
      }
      if (command !== "agent_state") return undefined;
      if (!selected)
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", conversationId: "root-a1" };
      return new Promise((resolve) => {
        finish = () =>
          resolve({
            ...state,
            cwd: "/p/beta",
            sessionPath: "/s/b1.jsonl",
            conversationId: "root-b1",
          });
      });
    });
    const { container } = render(<App />);
    const sand = () => container.querySelector<HTMLElement>(".digital-sand");
    await waitFor(() => expect(sand()?.dataset.grains).toBe(digitalSand("root-a1")));
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    const field = sand();
    fireEvent.click(sidebarRow("Beta work"));
    const beta = digitalSand("root-b1");
    expect(sand()?.dataset.grains).toBe(beta);
    await waitFor(() => expect(finish).toBeDefined());
    expect(sand()).toBe(field);
    expect(sand()?.dataset.grains).toBe(beta);
    await act(async () => finish());
    expect(sand()).toBe(field);
    expect(sand()?.dataset.grains).toBe(beta);
  });

  it.each([
    [false, 0, false],
    [true, 0, false],
    [false, 12, false],
    [false, 12, true],
  ] as const)(
    "keeps the Git key available without carrying the previous session's panel (open: %s, changes: %i, history pending: %s)",
    async (open, count, historyPending) => {
      const current = {
        ...state,
        cwd: "/p/alpha",
        sessionPath: "/s/a1.jsonl",
        isGitRepo: true,
        gitBranch: "main",
        gitDirtyFileCount: count,
        gitHubRepoUrl: "https://example.test/alpha",
      };
      let finish!: () => void;
      let selected = false;
      twoProjects((command) => {
        if (command === "select_project") {
          selected = true;
          return null;
        }
        if (historyPending && !selected && command === "agent_history")
          return new Promise(() => {});
        if (command === "agent_state") {
          if (!selected) return current;
          return new Promise((resolve) => {
            finish = () =>
              resolve({ ...current, sessionPath: "/s/a2.jsonl", gitDirtyFileCount: count ? 1 : 0 });
          });
        }
        if (command === "agent_git_overview") return { changes: [], pulls: [], issues: [] };
        return undefined;
      });
      render(<App />);
      const key = await screen.findByRole("button", {
        name: count ? "Commit 12 files" : "Changes",
      });
      if (historyPending) expect(key.closest("[inert]")).not.toBeNull();
      if (open) {
        fireEvent.click(key);
        fireEvent.click(screen.getByRole("tab", { name: "Issues" }));
      }
      const control = open ? screen.getByRole("tab", { name: "Issues", selected: true }) : key;
      await waitFor(() => expect(sidebarRow("Alpha two")).not.toBeNull());
      fireEvent.click(sidebarRow("Alpha two"));
      await waitFor(() => expect(finish).toBeTypeOf("function"));
      expect(head()).toEqual({ folder: "alpha", title: "Alpha two" });
      const destination = open ? screen.getByRole("button", { name: "Changes" }) : control;
      if (open) expect(control.isConnected).toBe(false);
      expect(destination.isConnected).toBe(true);
      expect(destination.closest("[inert]")).not.toBeNull();
      expect(document.querySelector(".studio-aside[data-open]")).toBeNull();
      if (count) expect(destination.querySelector(".well")?.textContent).toBe("12");
      await act(async () => finish());
      await waitFor(() => expect(destination.closest("[inert]")).toBeNull());
      expect(destination.isConnected).toBe(true);
      expect(document.querySelector(".studio-aside[data-open]")).toBeNull();
      if (count) expect(destination.getAttribute("aria-label")).toBe("Commit 1 file");
      if (open) {
        fireEvent.click(destination);
        expect(screen.getByRole("tab", { name: /Changes/, selected: true })).toBeTruthy();
        expect(screen.getByRole("tab", { name: "Issues", selected: false })).toBeTruthy();
      }
    },
  );

  it("shows a working session's status with its title, not a second paint after it loads", async () => {
    setDoubleCheck(true);
    onTestFinished(() => setDoubleCheck(false));
    const target = { cwd: "/p/beta", sessionPath: "/s/b1.jsonl" };
    vi.spyOn(agent, "listBackgroundSessions").mockResolvedValue([
      { ...target, sessionId: "b1", mode: "code", chatAgent: "general", title: "Beta work" },
    ]);
    let finish!: () => void;
    let selected = false;
    twoProjects((command) => {
      if (command === "select_project") {
        selected = true;
        return null;
      }
      if (command !== "agent_state") return undefined;
      if (!selected) return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      return new Promise((resolve) => {
        finish = () => resolve({ ...state, ...target, running: true });
      });
    });
    render(<App />);
    await waitFor(() =>
      expect(sidebarRow("Beta work")?.querySelector('[data-status="run"]')).toBeTruthy(),
    );
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    const mark = document.querySelector('.head-title [data-status="run"]');
    expect(mark).toBeTruthy();
    const input = screen.getByRole<HTMLTextAreaElement>("combobox");
    expect(input.placeholder).toBe("Ask anything, @ to mention, / for commands");
    const stop = screen.getByTitle("Stop the run");
    expect(stop.hasAttribute("inert")).toBe(true);
    expect(head().title).toBe("Beta work");
    await act(async () => finish());
    await waitFor(() => expect(stop.hasAttribute("inert")).toBe(false));
    expect(screen.getByTitle("Stop the run")).toBe(stop);
    expect(input.placeholder).toBe("Ask anything, @ to mention, / for commands");
    expect(document.querySelector('.head-title [data-status="run"]')).toBe(mark);
  });

  it.each([true, false])(
    "shows the new folder's Git key before history loads (repo: %s)",
    async (repo) => {
      let selected = false;
      let finish!: () => void;
      twoProjects((command) => {
        if (command === "select_project") {
          selected = true;
          return null;
        }
        if (command === "agent_state")
          return selected
            ? {
                ...state,
                cwd: "/p/beta",
                sessionPath: "/s/b1.jsonl",
                isGitRepo: repo,
                gitBranch: repo ? "main" : null,
                gitDirtyFileCount: repo ? 7 : 0,
              }
            : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
        if (selected && command === "agent_history")
          return new Promise((resolve) => {
            finish = () => resolve({ history: [] });
          });
        return undefined;
      });
      render(<App />);
      await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
      fireEvent.click(sidebarRow("Beta work"));
      const key = await screen.findByRole("button", {
        name: repo ? "Commit 7 files" : "Initialize Git",
      });
      expect(key.closest("[inert]")).not.toBeNull();
      await act(async () => finish());
      await waitFor(() => expect(key.closest("[inert]")).toBeNull());
      expect(key.isConnected).toBe(true);
    },
  );

  it("never borrows Git buttons from a different folder while opening", async () => {
    twoProjects((command) => {
      if (command === "agent_state")
        return {
          ...state,
          cwd: "/p/alpha",
          sessionPath: "/s/a1.jsonl",
          isGitRepo: true,
          gitBranch: "main",
        };
      if (command === "select_project") return new Promise(() => {});
      return undefined;
    });
    render(<App />);
    await screen.findByRole("button", { name: "Changes" });
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head().folder).toBe("beta"));
    expect(document.getElementById("changes-key")).toBeNull();
    expect(screen.getByRole("button", { name: "Checking Git" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.getByRole("button", { name: "Show side panel" })).toBeTruthy();
  });

  it.each(["First model", "Next model"])(
    "switches directly to %s without flashing a generic model label",
    async (destination) => {
      const leavingPreview = destination === "First model";
      let selected = false;
      let finish!: () => void;
      twoProjects((command) => {
        if (command === "agent_history" && !selected && leavingPreview)
          return new Promise(() => {});
        if (command === "agent_models")
          return {
            models: [
              { id: "first", provider: "anthropic", name: "First model" },
              { id: "next", provider: "openai", name: "Next model" },
            ],
          };
        if (command === "agent_state")
          return selected
            ? {
                ...state,
                cwd: "/p/beta",
                sessionPath: "/handoff/b1.jsonl",
                model: destination === "First model" ? "first" : "next",
              }
            : {
                ...state,
                cwd: "/p/alpha",
                sessionPath: "/handoff/a1.jsonl",
                model: "first",
                supportedThinkingLevels: ["high"],
                thinkingLevel: "high",
              };
        if (command === "agent_history_preview") return { history: [row("Beta work")] };
        if (command === "select_project") {
          selected = true;
          return new Promise((resolve) => (finish = () => resolve(null)));
        }
        return undefined;
      }, "/handoff");
      render(<App />);
      const label = await screen.findByText("First model", { selector: ".model-key .well" });
      const key = label.closest(".model-key")!;
      await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
      await waitFor(() => expect(Boolean(key.closest("[inert]"))).toBe(leavingPreview));
      await act(async () => {
        fireEvent.click(sidebarRow("Beta work"));
      });
      expect(head().title).toBe("Beta work");
      expect(key.closest("[inert]")).not.toBeNull();
      expect(key.getAttribute("aria-label")).toBe("Model");
      expect(key.textContent).toBe("First model");
      expect(key.querySelector(".model-effort")).toBeNull();
      await act(async () => finish());
      await waitFor(() => expect(key.closest("[inert]")).toBeNull());
      expect(label.isConnected).toBe(true);
      expect(label.textContent).toBe(destination);
    },
  );

  it("shows a cold selection on the click frame without blanking the model key", async () => {
    twoProjects((command) => {
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
      if (command === "select_project" || command === "agent_history_preview")
        return new Promise(() => {});
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(head().title).toBe("Alpha one"));
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    const key = document.querySelector<HTMLElement>(".model-key")!;
    await act(async () => {
      fireEvent.click(sidebarRow("Beta work"));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(head().title).toBe("Beta work");
    expect(key.isConnected).toBe(true);
    expect(key.style.visibility).not.toBe("hidden");
    expect(key.textContent).toBe(state.model);
    expect(key.closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(key.textContent).toBe("Model"));
    expect(key.closest("[inert]")).not.toBeNull();
  });

  it("shows the clicked session's folder and title before its state loads", async () => {
    // Regression: the folder emptied and the title read "New session" until the
    // switch landed, so the row flashed through states on every click.
    twoProjects((command) => {
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
      if (command === "select_project") return new Promise(() => {});
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(head()).toEqual({ folder: "alpha", title: "Alpha one" }));
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());

    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(head()).toEqual({ folder: "beta", title: "Beta work" }));
  });

  // Regression: opened from Home, the old screen held until the switch landed, then an empty one.
  it("paints a session opened from Home before the switch lands, and returns if it fails", async () => {
    let fail!: (error: Error) => void;
    twoProjects((command) => {
      if (command === "window_restore_target") return null;
      if (command === "agent_history_preview") return { history: [row("Beta work")] };
      if (command === "select_project") return new Promise((_, reject) => (fail = reject));
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    expect(document.querySelector(".transcript")).toBeNull();

    fireEvent.click(sidebarRow("Beta work"));
    const shown = (): string => document.querySelector(".transcript")?.textContent ?? "";
    await waitFor(() => expect(shown()).toContain("Beta work"));
    expect(head()).toEqual({ folder: "beta", title: "Beta work" });
    await act(async () => fail(new Error("disk on fire")));
    await waitFor(() => expect(document.querySelector(".transcript")).toBeNull());
    expect(shown()).toBe("");
  });

  // Regression: a running session's working line arrived after its rows, and moved them.
  it("keeps the working line's room from the first rows of a running session", async () => {
    twoProjects((command) => {
      if (command === "agent_history_preview")
        return {
          history: [row("Beta request"), { ...row("On it", "assistant"), turnMs: 4_000 }],
          readout: {
            provider: "anthropic",
            model: "claude-sonnet-4-6",
            thinkingLevel: null,
            supportedThinkingLevels: [],
            planMode: false,
            running: true,
            contextTokens: 0,
            contextWindow: 200_000,
          },
        };
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      if (command === "select_project") return new Promise(() => {});
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    fireEvent.click(sidebarRow("Beta work"));
    await screen.findByText("On it");
    await waitFor(() => expect(screen.getByTitle("Stop the run")).toBeTruthy());
    expect(document.querySelector(".turn-lane")?.hasAttribute("data-folded")).toBe(false);
  });

  it.each([
    { chip: "/review", entry: { ...row("/review"), command: true } },
    {
      chip: "Checking Git",
      entry: row(
        "# Checklist: Git\n\nCheck this project for one item of its health checklist and report in plain words. Hidden instructions",
      ),
    },
  ])(
    "keeps a rename over $chip in preview, loaded history and a reopened window",
    async ({ chip, entry }) => {
      let selected = false;
      let finish!: () => void;
      let name = "Beta work";
      let booting = false;
      let resume!: () => void;
      twoProjects((command, args) => {
        if (command === "window_restore_target" && selected)
          return { mode: "code", cwd: "/p/beta", sessionPath: "/s/b1.jsonl" };
        if (command === "agent_sessions" && (args as { cwd: string }).cwd === "/p/beta") {
          return {
            sessions: [
              {
                id: "b1",
                path: "/s/b1.jsonl",
                preview: name,
                sessionLabel: name,
                lastActiveDisplay: "now",
                messageCount: 1,
              },
            ],
          };
        }
        if (command === "select_project") {
          selected = true;
          return new Promise((resolve) => (finish = () => resolve(null)));
        }
        if (command === "agent_history_preview") return { history: [entry], sessionLabel: name };
        if (command === "agent_history" && selected) return { history: [entry] };
        if (command === "agent_state" && booting) {
          return new Promise((resolve) => {
            resume = () =>
              resolve({
                ...state,
                cwd: "/p/beta",
                sessionPath: "/s/b1.jsonl",
                sessionTitle: name,
                sessionLabel: name,
              });
          });
        }
        if (command === "agent_state")
          return selected
            ? {
                ...state,
                cwd: "/p/beta",
                sessionPath: "/s/b1.jsonl",
                sessionTitle: name,
                sessionLabel: name,
              }
            : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
        if (command === "agent_session_rename") {
          name = (args as { title: string }).title;
          return { title: name };
        }
        return undefined;
      });
      const first = render(<App />);
      await waitFor(() => expect(sidebarRow(name)).not.toBeNull());
      fireEvent.click(sidebarRow(name));
      await screen.findByText(chip, { selector: ".command-shimmer" });
      expect(head().title).toBe(name);
      await act(async () => finish());
      expect(head().title).toBe(name);
      fireEvent.keyDown(sidebarRow(name), { key: "F2" });
      const field = await screen.findByLabelText(/^Title/);
      fireEvent.change(field, { target: { value: "Login audit" } });
      fireEvent.keyDown(field, { key: "Enter" });
      await waitFor(() => expect(head().title).toBe("Login audit"));
      first.unmount();
      booting = true;
      render(<App />);
      await screen.findByText(chip, { selector: ".command-shimmer" });
      expect(head().title).toBe("Login audit");
      await waitFor(() => expect(resume).toBeTypeOf("function"));
      await act(async () => resume());
      expect(head()).toEqual({ folder: "beta", title: "Login audit" });
      expect(document.body.textContent).not.toContain("Hidden instructions");
    },
  );

  it("keeps a renamed session's title through preview, load and a further rename", async () => {
    let selected = false;
    let finish!: () => void;
    const reports: string[] = [];
    twoProjects((command, args) => {
      if (command === "select_project") {
        selected = true;
        return new Promise((resolve) => (finish = () => resolve(null)));
      }
      if (command === "agent_history_preview" || (command === "agent_history" && selected))
        return { history: [row("The original prompt")] };
      if (command === "agent_state")
        return selected
          ? { ...state, cwd: "/p/beta", sessionPath: "/s/b1.jsonl", sessionTitle: "Beta work" }
          : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
      if (command === "report_window_session") {
        const { report } = args as { report: { sessionPath: string; title: string } };
        if (report.sessionPath === "/s/b1.jsonl") reports.push(report.title);
        return null;
      }
      if (command === "agent_session_rename") return { title: "New name" };
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    fireEvent.click(sidebarRow("Beta work"));
    await screen.findByText("The original prompt", { selector: ".user-msg" });
    expect(head().title).toBe("Beta work");
    await act(async () => finish());
    await waitFor(() => expect(reports).toContain("Beta work"));
    expect(head().title).toBe("Beta work");
    expect(reports).not.toContain("The original prompt");
    fireEvent.keyDown(sidebarRow("Beta work"), { key: "F2" });
    const field = await screen.findByLabelText(/^Title/);
    fireEvent.change(field, { target: { value: "New name" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(head().title).toBe("New name"));
    expect(reports[reports.length - 1]).toBe("New name");
  });

  it("keeps the row's title for a session with none of its own once it loads", async () => {
    // Regression: a Fix all step (its prompt sent by Ken) showed its row's title,
    // then "New session" once its state loaded.
    let open = "/s/a1.jsonl";
    twoProjects((command, args) => {
      if (command === "select_project") {
        open = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      if (command === "agent_state")
        return {
          ...state,
          cwd: open === "/s/b1.jsonl" ? "/p/beta" : "/p/alpha",
          sessionPath: open,
          sessionTitle: open === "/s/a1.jsonl" ? "Alpha one" : undefined,
        };
      if (command === "agent_history") return { history: [row("Done.", "assistant")] };
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(head()).toEqual({ folder: "alpha", title: "Alpha one" }));
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());

    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(open).toBe("/s/b1.jsonl"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(head()).toEqual({ folder: "beta", title: "Beta work" });
  });

  it.each([true, false])(
    "shows task progress before selection completes (prefetched: %s)",
    async (warm) => {
      twoProjects((command, args) => {
        if (command === "agent_state")
          return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
        if (command === "select_project") return new Promise(() => {});
        if (command !== "agent_history_preview") return undefined;
        if ((args as { path: string }).path !== "/s/b1.jsonl")
          return { history: [row("Alpha prompt")] };
        return {
          history: [row("Beta prompt")],
          progress: {
            runProgress: { startedAt: Date.now() - 90_000, step: { kind: "thinking" } },
            planProgress: { total: 3, completed: [1], steps: ["Read", "Fix beta", "Verify"] },
          },
        };
      });
      render(<App />);
      await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
      if (warm) {
        fireEvent.pointerEnter(sidebarRow("Beta work"));
        await waitFor(() => expect(readyPreview("/s/b1.jsonl", false)).toBeTruthy());
      }
      fireEvent.click(sidebarRow("Beta work"));
      await screen.findByText("Beta prompt", { selector: ".user-msg" });
      expect(screen.getByText("Fix beta", { selector: ".work-description" })).toBeTruthy();
      expect(document.querySelector('.head-title [data-status="run"]')).toBeTruthy();
      fireEvent.click(sidebarRow("Alpha two"));
      await screen.findByText("Alpha prompt", { selector: ".user-msg" });
      expect(document.querySelector(".work-progress")).toBeNull();
    },
  );

  it("keeps the new project's commands when the last run's refresh arrives during preload", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    let beta = false;
    let refreshing = false;
    let finishOld!: () => void;
    let finishNew!: () => void;
    const commands = (name: string) => ({
      commands: [{ name, description: name, aliases: [], source: "custom" }],
    });
    twoProjects((command) => {
      if (command === "select_project") {
        beta = true;
        return null;
      }
      if (command === "agent_state")
        return beta
          ? { ...state, cwd: "/p/beta", sessionPath: "/s/b1.jsonl" }
          : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      if (command === "agent_history")
        return { history: [row(beta ? "Beta prompt" : "Alpha prompt")] };
      if (command === "agent_commands" && beta)
        return new Promise((resolve) => (finishNew = () => resolve(commands("beta-command"))));
      if (command === "agent_commands" && refreshing)
        return new Promise((resolve) => (finishOld = () => resolve(commands("alpha-command"))));
      return undefined;
    });
    const emit = sessionEvents();
    render(<App />);
    await screen.findByText("Alpha prompt", { selector: ".user-msg" });
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    refreshing = true;
    act(() => emit({ type: "run_end", data: { unverified: true } }));
    await waitFor(() => expect(finishOld).toBeTypeOf("function"));
    fireEvent.click(sidebarRow("Beta work"));
    await screen.findByText("Beta prompt", { selector: ".user-msg" });
    await act(async () => finishOld());
    await act(async () => finishNew());
    const input = document.querySelector<HTMLTextAreaElement>("textarea.input")!;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "/" } });
    expect(await screen.findByText("/beta-command")).toBeTruthy();
    expect(screen.queryByText("/alpha-command")).toBeNull();
  });

  it("cancels the pending highlight timeout when the session window unmounts", async () => {
    twoProjects((command) => {
      if (command === "select_project") return null;
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      return undefined;
    });
    const view = render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    const start = vi.spyOn(window, "setTimeout");
    const clear = vi.spyOn(window, "clearTimeout");
    fireEvent.click(sidebarRow("Beta work"));
    const timer = await waitFor(() => {
      const index = start.mock.calls.findIndex(([, ms]) => ms === 3000);
      expect(index).toBeGreaterThanOrEqual(0);
      return start.mock.results[index]!.value;
    });
    view.unmount();
    expect(clear).toHaveBeenCalledWith(timer);
  });

  it("uses a preview after selection while history loads, without keeping obsolete preview prompts", async () => {
    let selected = false;
    let preview!: () => void;
    let finish!: () => void;
    twoProjects((command, args) => {
      if (command === "agent_history_preview" && (args as { path: string }).path === "/s/b1.jsonl")
        return new Promise(
          (resolve) => (preview = () => resolve({ history: [row("Preview prompt")] })),
        );
      if (command === "select_project") {
        selected = true;
        return null;
      }
      if (command === "agent_state")
        return selected
          ? { ...state, cwd: "/p/beta", sessionPath: "/s/b1.jsonl" }
          : { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
      if (selected && command === "agent_history")
        return new Promise(
          (resolve) => (finish = () => resolve({ history: [row("Final prompt")] })),
        );
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    await act(async () => preview());
    await screen.findByText("Preview prompt", { selector: ".user-msg" });
    await act(async () => finish());
    await screen.findByText("Final prompt", { selector: ".user-msg" });
    expect(screen.queryByText("Preview prompt", { selector: ".user-msg" })).toBeNull();
  });

  it("drops superseded hover work without losing a late preview for the next click", async () => {
    const markdown = await import("./Markdown");
    const warm = vi.spyOn(markdown, "warmMarkdown").mockImplementation(() => {});
    let releaseBeta!: () => void;
    const beta = [row("Beta answer", "assistant")];
    twoProjects((command, args) => {
      if (command === "agent_state")
        return { ...state, cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
      if (command !== "agent_history_preview") return undefined;
      const { path } = args as { path: string };
      if (path === "/s/b1.jsonl")
        return new Promise((r) => (releaseBeta = () => r({ history: beta })));
      return { history: path === "/s/a2.jsonl" ? [row("Alpha answer", "assistant")] : [] };
    });
    const view = render(<App />);
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());
    fireEvent.pointerEnter(sidebarRow("Beta work"));
    await waitFor(() => expect(releaseBeta).toBeTypeOf("function"));
    fireEvent.focus(sidebarRow("Alpha two"));
    await waitFor(() => expect(warm).toHaveBeenCalledWith(["Alpha answer"], expect.any(Function)));
    const cancelled = warm.mock.lastCall![1]!;
    expect(cancelled()).toBe(false);
    await act(async () => releaseBeta());
    expect(readyPreview("/s/b1.jsonl", false)?.history).toEqual(beta);
    expect(warm).toHaveBeenCalledTimes(1);
    fireEvent.pointerEnter(sidebarRow("Beta work"));
    expect(cancelled()).toBe(true);
    await waitFor(() => expect(warm).toHaveBeenCalledWith(["Beta answer"], expect.any(Function)));
    view.unmount();
    expect(warm.mock.lastCall![1]!()).toBe(true);
  });

  it("keeps the original rows and focused draft when B answers after A → B → A", async () => {
    let path = "/return/a1.jsonl";
    let finish!: () => void;
    twoProjects((command, args) => {
      if (command === "select_project") {
        path = (args as { sessionPath: string }).sessionPath;
        return null;
      }
      if (command === "agent_state") return { ...state, sessionPath: path, cwd: "/p/alpha" };
      if (command === "agent_history_preview")
        return { history: [row((args as { path: string }).path)] };
      if (command === "agent_history")
        return path === "/return/a2.jsonl"
          ? new Promise((resolve) => {
              finish = () => resolve({ history: [row("Late B")] });
            })
          : { history: [row(path)] };
      return undefined;
    }, "/return");
    render(<App />);
    await waitFor(() =>
      expect(document.querySelector(".deck-rail")?.hasAttribute("inert")).toBe(false),
    );
    const original = await screen.findByText(path, { selector: ".user-msg" });
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    draft.focus();
    fireEvent.change(draft, { target: { value: "Read here" } });
    fireEvent.click(sidebarRow("Alpha two"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    await act(async () => {
      fireEvent.click(sidebarRow("Alpha one"));
    });
    expect(path).toBe("/return/a1.jsonl");
    expect(original.isConnected).toBe(true);
    await act(async () => finish());
    expect(screen.getByText(path, { selector: ".user-msg" })).toBe(original);
    expect(screen.queryByText("Late B")).toBeNull();
    expect(sidebarRow("Alpha one").getAttribute("aria-current")).toBe("true");
    expect(draft.value).toBe("Read here");
    expect(document.activeElement).toBe(draft);
  });

  it("ignores a superseded session's state landing after a newer click", async () => {
    let open = { cwd: "/p/alpha", sessionPath: "/s/a1.jsonl", sessionTitle: "Alpha one" };
    let releaseBeta!: () => void;
    twoProjects((command, args) => {
      if (command === "select_project") {
        const a = args as { cwd: string; sessionPath: string };
        // The second click's switch never lands; the first's does at once.
        if (a.sessionPath === "/s/a2.jsonl") return new Promise(() => {});
        open = { cwd: a.cwd, sessionPath: a.sessionPath, sessionTitle: "Beta work" };
        return null;
      }
      if (command === "agent_state") {
        const now = { ...state, ...open, model: open.sessionTitle };
        if (open.sessionPath !== "/s/b1.jsonl") return now;
        return new Promise((resolve) => (releaseBeta = () => resolve(now)));
      }
      return undefined;
    });
    render(<App />);
    await waitFor(() => expect(head()).toEqual({ folder: "alpha", title: "Alpha one" }));
    await waitFor(() => expect(sidebarRow("Beta work")).not.toBeNull());

    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(releaseBeta).toBeDefined());
    fireEvent.click(sidebarRow("Alpha two"));
    await waitFor(() => expect(head()).toEqual({ folder: "alpha", title: "Alpha two" }));
    await act(async () => {
      releaseBeta();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(head()).toEqual({ folder: "alpha", title: "Alpha two" });
    const model = document.querySelector(".model-key")!;
    expect(model.textContent).not.toContain("Beta work");
    expect(model.textContent).not.toContain("Alpha one");
  });
});
