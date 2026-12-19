// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AgentState, HistoryEntry } from "./agent";
import { digitalSand } from "./digital-sand";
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
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

/** A working window draws its beam, which asks for the motion preference (jsdom has none). */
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
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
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
    await waitFor(() => expect(sand()).toBeTruthy());
    const first = sand();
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
    stubMotionQuery();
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

  it("does not replace a live reply when a slow preview arrives", async () => {
    stubMotionQuery();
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
  it("paints the transcript it showed at once, while the fresh copy loads", async () => {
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

    fireEvent.click(sidebarRow("Beta work"));
    await waitFor(() => expect(bubble()).toBe("beta question"));

    holdAlpha = true;
    fireEvent.click(sidebarRow("Alpha work"));
    // Its history never answers here: what shows is the copy this window kept.
    await waitFor(() => expect(open).toBe("/s/alpha.jsonl"));
    await waitFor(() => expect(bubble()).toBe("alpha question"));
    expect(document.querySelector(".transcript-skeleton")).toBeNull();
  });
});

describe("reopening a long conversation", () => {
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
    stubMotionQuery();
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
    stubMotionQuery();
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

  function twoProjects(answer: (command: string, args: unknown) => unknown): void {
    openSession((command, args) => {
      const own = answer(command, args);
      if (own !== undefined) return own;
      switch (command) {
        case "window_restore_target":
          return { mode: "code", cwd: "/p/alpha", sessionPath: "/s/a1.jsonl" };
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
              path: `/s/${s.id}.jsonl`,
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

  it.each([true, false])(
    "keeps the empty prompt steady and inactive during a switch (running: %s)",
    async (running) => {
      stubMotionQuery();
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
      const before = input.placeholder;
      fireEvent.click(sidebarRow("Beta work"));
      await waitFor(() => expect(finish).toBeDefined());
      expect(input.placeholder).toBe(before);
      const key = screen.getByTitle<HTMLButtonElement>(running ? "Stop the run" : "Send");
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
    "keeps the folder's Git controls mounted during a session switch (open: %s, changes: %i, history pending: %s)",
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
      expect(control.isConnected).toBe(true);
      expect(control.closest("[inert]")).not.toBeNull();
      if (count) expect(control.querySelector(".well")?.textContent).toBe("12");
      if (open) expect(control.getAttribute("aria-selected")).toBe("true");
      await act(async () => finish());
      await waitFor(() => expect(control.closest("[inert]")).toBeNull());
      expect(control.isConnected).toBe(true);
      if (count) expect(control.getAttribute("aria-label")).toBe("Commit 1 file");
      if (open) expect(control.getAttribute("aria-selected")).toBe("true");
    },
  );

  it("shows a working session's status with its title, not a second paint after it loads", async () => {
    stubMotionQuery();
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
    expect(head().title).toBe("Beta work");
    await act(async () => finish());
    await screen.findByTitle("Stop the run");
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
    expect(document.getElementById("live-key")).toBeTruthy();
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
      stubMotionQuery();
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
        const now = { ...state, ...open };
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
  });
});
