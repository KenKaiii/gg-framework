// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, PlayChannelState, WindowSession } from "./agent";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");
const boot = await import("./boot");
const { clearPreviews } = await import("./session-preview");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");

beforeEach(() => {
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

let folderPickerOpened = 0;
function openCodeSession(
  mode: "code" | "chat" | "motion" = "code",
  sessionPath?: string,
): AgentState {
  folderPickerOpened = 0;
  vi.spyOn(agent, "subscribe").mockImplementation(() => () => {});
  // Set up: a projects folder and a provider, so the modes aren't gated.
  vi.spyOn(agent, "hasModelSource").mockResolvedValue(true);
  const state: AgentState = {
    cwd: "/workspaces/app",
    mode,
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    contextWindow: 200_000,
    running: false,
    ...(sessionPath ? { sessionPath } : {}),
  };
  mockWindows("main");
  mockIPC((command) => {
    switch (command) {
      case "window_restore_target":
        return { mode, cwd: state.cwd, sessionPath: null };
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
      case "plugin:dialog|open":
        folderPickerOpened += 1;
        return "/workspaces/picked";
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
  return state;
}

const rail = (name: string): HTMLElement =>
  within(screen.getByRole("navigation", { name: "Sections" })).getByRole("button", { name });
// The session has finished opening (its state and context ring are in), so the rail remembers it.
const sessionLoaded = (): Promise<void> =>
  waitFor(
    () => {
      expect(screen.getByRole("meter", { name: "Context" })).toBeTruthy();
      expect(document.querySelector(".transcript-skeleton")).toBeNull();
    },
    { timeout: 5_000 },
  );
const pickerShown = (): boolean =>
  screen.queryByRole("region", { name: "Choose a session" }) !== null ||
  screen.queryByRole("region", { name: "New goal" }) !== null;

describe("switching modes over an open session", () => {
  // Regression: only Play stayed lit; an open Code or Chat session lit nothing.
  it("keeps the open session's mode lit on the rail", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    await waitFor(() => expect(rail("Code").getAttribute("aria-current")).toBe("true"));
    cleanup();
    openCodeSession("chat");
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    await waitFor(() => expect(rail("Chat").getAttribute("aria-current")).toBe("true"));
    expect(rail("Code").getAttribute("aria-current")).toBeNull();
  });

  it("goes back to the open session when its own mode is picked again", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    expect(pickerShown()).toBe(false);

    fireEvent.click(rail("Goal"));
    expect(await screen.findByRole("region", { name: "New goal" })).toBeTruthy();

    // Regression: this used to open the project list, losing the session.
    fireEvent.click(rail("Code"));
    await screen.findByRole("button", { name: "More" });
    expect(pickerShown()).toBe(false);

    // From the session itself, its mode stays put: there's no project list.
    fireEvent.click(rail("Code"));
    await screen.findByRole("button", { name: "More" });
    expect(pickerShown()).toBe(false);
  });

  // Regression: Code on the rail used to pop up the folder picker.
  it("shows Code's start page from a chat, never the folder picker", async () => {
    openCodeSession("chat");
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Code"));
    expect(await screen.findByRole("region", { name: "New session" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open a project to start a session" })).toBeTruthy();
    expect(folderPickerOpened).toBe(0);
  });

  // Regression: New session here went back to the open chat and started a new chat.
  it("keeps New session in Code even with a chat open", async () => {
    openCodeSession("chat");
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Code"));
    await screen.findByRole("region", { name: "New session" });

    const list = screen.getByRole("navigation", { name: "Sessions" });
    fireEvent.click(within(list).getByRole("button", { name: "New session" }));
    expect(await screen.findByRole("region", { name: "New session" })).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });

  // Regression: these cards opened the project's session list.
  it("picks up a project's newest session from its card", async () => {
    openCodeSession("chat");
    vi.spyOn(agent, "listProjects").mockResolvedValue([
      {
        name: "other",
        path: "/workspaces/other",
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1h",
        sources: ["ggcoder"],
      },
    ]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "listSessionPage").mockResolvedValue({
      sessions: [
        {
          id: "latest",
          path: "/s/latest.jsonl",
          preview: "Latest work",
          lastActiveDisplay: "1h",
          messageCount: 3,
        },
      ],
      hasMore: false,
    });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Code"));

    fireEvent.click(
      await screen.findByRole("button", { name: "Pick up where you left off in other." }),
    );
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith(
        "code",
        "/workspaces/other",
        "/s/latest.jsonl",
        "general",
      ),
    );
    expect(screen.queryByRole("region", { name: "Choose a session" })).toBeNull();
  });

  it("opens a project from its folder, with no project list", async () => {
    openCodeSession();
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(await screen.findByRole("button", { name: "Open a project" }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("code", "/workspaces/picked", undefined, "general"),
    );
    expect(pickerShown()).toBe(false);
  });

  it("opens a fresh chat or video straight away, instead of a list", async () => {
    openCodeSession();
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Chat"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("chat", "/workspaces/GG Chat", undefined, "general"),
    );
    fireEvent.click(rail("Motion"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("motion", "/workspaces/GG Motion", undefined, "general"),
    );
    expect(pickerShown()).toBe(false);
  });
});

describe("the sidebar's background feed", () => {
  it("reads once per switch and ignores a late window snapshot", async () => {
    openCodeSession();
    let report!: (windows: WindowSession[]) => void;
    let snapshot!: (windows: WindowSession[]) => void;
    vi.spyOn(agent, "onWindowSessions").mockImplementation(async (cb) => {
      report = cb;
      return () => {};
    });
    vi.spyOn(agent, "listWindowSessions").mockReturnValue(new Promise((r) => (snapshot = r)));
    const read = vi.spyOn(agent, "listBackgroundSessions").mockResolvedValue([]);
    const tray = vi.spyOn(agent, "setTrayBackground").mockResolvedValue(undefined);
    const row: WindowSession = {
      label: "main",
      cwd: "/workspaces/app",
      mode: "code",
      status: "run",
      title: null,
      sessionPath: "/s/a.jsonl",
    };
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => report([row]));
    expect(read).toHaveBeenCalledTimes(2);
    const left = {
      title: null,
      sessionId: "a",
      sessionPath: row.sessionPath,
      cwd: "/workspaces/app",
      mode: "code",
      chatAgent: "general",
    } as const;
    read.mockResolvedValue([left]);
    const next = { ...row, sessionPath: "/s/b.jsonl", status: "idle" } as const;
    await act(async () => report([next]));
    await act(async () => report([{ ...next, status: "run" }]));
    await act(async () => snapshot([row]));
    expect(read).toHaveBeenCalledTimes(3);
    expect(tray).toHaveBeenCalledTimes(1);
    expect(tray).toHaveBeenCalledWith([left]);
  });
});

describe("going back to a mode", () => {
  // Regression: Chat on the rail started a new chat instead of the one left for Code.
  it("reopens the chat this window was last in, not a new one", async () => {
    const state = openCodeSession("chat", "/s/chat.jsonl");
    const select = vi.spyOn(agent, "selectWorkspace").mockImplementation((mode, cwd, path) => {
      Object.assign(state, { mode, cwd, sessionPath: path ?? "/s/code.jsonl" });
      return Promise.resolve();
    });
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    await sessionLoaded();

    // Over to Code: a session in a project.
    fireEvent.click(rail("Code"));
    fireEvent.click(await screen.findByRole("button", { name: "Open a project" }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("code", "/workspaces/picked", undefined, "general"),
    );
    await vi.waitFor(() => expect(pickerShown()).toBe(false));
    await screen.findByRole("button", { name: "More" });
    await sessionLoaded();

    fireEvent.click(rail("Chat"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenLastCalledWith(
        "chat",
        "/workspaces/app",
        "/s/chat.jsonl",
        "general",
      ),
    );
    // And Code goes back to its session the same way, once the switch has
    // painted (the view changes the frame after the click).
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    });
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Code"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenLastCalledWith(
        "code",
        "/workspaces/picked",
        "/s/code.jsonl",
        "general",
      ),
    );
  });
});

describe("an empty video", () => {
  it("offers Motion's starters as the page's cards, under its own phrases", async () => {
    openCodeSession("motion");
    render(<App />);
    const card = await screen.findByRole("button", { name: "Make a product launch" });
    expect(card.closest(".sugg")).toBeTruthy();
    expect(card.getAttribute("title")).toBe("Announce something new and make people want it");
    expect(screen.getByRole("heading", { name: "Let's make a video" })).toBeTruthy();
    expect(document.querySelector(".motion-starters")).toBeNull();

    fireEvent.click(card);
    await vi.waitFor(() =>
      expect(screen.getByPlaceholderText<HTMLTextAreaElement>(/Describe a video/).value).toBe(
        "Make a product launch video for: ",
      ),
    );
  });
});

describe("Cmd/Ctrl+N", () => {
  it("starts New in the sidebar's mode, and Shift opens a new window", async () => {
    openCodeSession("chat");
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    const win = vi.spyOn(agent, "newWindow").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Code"));
    await screen.findByRole("region", { name: "New session" });

    fireEvent.keyDown(window, { key: "n", metaKey: true });
    expect(await screen.findByRole("region", { name: "New session" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(select).not.toHaveBeenCalled();
    expect(win).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "N", metaKey: true, shiftKey: true });
    expect(win).toHaveBeenCalledOnce();
  });
});

describe("the list's New goal row", () => {
  it("opens the New goal page instead of a new session", async () => {
    openCodeSession();
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "New goal" });

    const list = screen.getByRole("navigation", { name: "Sessions" });
    fireEvent.click(await within(list).findByRole("button", { name: "New goal" }));
    expect(await screen.findByRole("region", { name: "New goal" })).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
  });
});

describe("creating a goal", () => {
  // Regression: a new goal didn't show in the sidebar's Goals list.
  it("reloads the sidebar's goal list", async () => {
    openCodeSession();
    const GOAL = {
      id: "ship-it",
      name: "Ship it",
      goal: "Ship the release",
      context: [],
      path: "/goals/ship-it",
      createdAt: "2026-12-03T00:00:00.000Z",
      lastActiveMs: 1,
      status: "idle" as const,
      lastActiveDisplay: "now",
      latestSessionPath: null,
    };
    const list = vi.spyOn(agent, "listGoals").mockResolvedValue([]);
    vi.spyOn(agent, "createGoal").mockResolvedValue(GOAL);
    vi.spyOn(agent, "selectProject").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "New goal" });
    await vi.waitFor(() => expect(list).toHaveBeenCalled());
    const before = list.mock.calls.length;

    list.mockResolvedValue([GOAL]);
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: GOAL.name },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Goal" }), {
      target: { value: GOAL.goal },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create goal" }));
    await vi.waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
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
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "New goal" });

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Settings" })).toBeTruthy();

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "New goal" })).toBeTruthy();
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
        lastActiveMs: Date.now() - 60 * 60 * 1000,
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

describe("a switch replaced by a newer one", () => {
  // Regression: "Couldn't open that session: session selection was superseded".
  it("reports nothing, since the newer switch is the one that opens", async () => {
    openCodeSession();
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockRejectedValue("session selection was superseded");
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Chat"));
    await vi.waitFor(() => expect(select).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/superseded/)).toBeNull();
  });

  it("still reports a real failure", async () => {
    openCodeSession();
    vi.spyOn(agent, "selectWorkspace").mockRejectedValue(new Error("no sidecar"));
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Chat"));
    expect(await screen.findAllByText(/Couldn't start a new chat: no sidecar/)).not.toHaveLength(0);
  });
});

describe("the launch splash", () => {
  it("lifts once the restored session has hydrated and the sidebar has its projects", async () => {
    boot.resetAppReadyForTests();
    openCodeSession();
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    render(<App />);
    expect(boot.isAppReady()).toBe(false);
    await screen.findByRole("button", { name: "More" });
    await waitFor(() => expect(boot.isAppReady()).toBe(true));
  });

  // Regression: it lifted on hydration alone, and the sidebar's lists popped in after.
  it("waits for the sidebar's projects, but only so long", async () => {
    boot.resetAppReadyForTests();
    // jsdom has no matchMedia; the shell's later pieces read it.
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: false,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    expect(boot.isAppReady()).toBe(false);
    await waitFor(() => expect(boot.isAppReady()).toBe(true), {
      timeout: boot.BOOT_DATA_WAIT_MS + 1500,
    });
  });

  it("stays up while the restored session is still loading", async () => {
    boot.resetAppReadyForTests();
    vi.spyOn(agent, "subscribe").mockImplementation(() => () => {});
    mockWindows("main");
    mockIPC((command) => {
      if (command === "window_restore_target")
        return { mode: "code", cwd: "/workspaces/app", sessionPath: null };
      if (command === "plugin:log|log") return null;
      return new Promise(() => {});
    });
    render(<App />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(boot.isAppReady()).toBe(false);
  });
});

describe("the rail's Play key", () => {
  const channel = (
    id: string,
    createdAt: string,
    folders: string[] = ["/work/app"],
  ): PlayChannelState => ({
    id,
    name: id,
    lead: { name: "Kapitan", critter: { body: "round", ears: "cat", eyes: "big", tint: "sky" } },
    folders,
    about: Object.fromEntries(folders.map((f) => [f, "An app."])),
    coders: [],
    watch: { ci: true, pr: true },
    projectWatch: {},
    allowSteps: [],
    createdAt,
    dir: `/home/me/.gg/play/channels/${id}`,
    leadSessionPath: `/s/${id}.jsonl`,
    status: "idle",
    reading: [],
  });

  it("opens the channel you were last in, and leaves it for another mode", async () => {
    openCodeSession();
    localStorage.setItem("gg.play.last", "older");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01"), channel("newer", "2026-12-05")],
      requests: [],
    });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Play"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith(
        "code",
        "/home/me/.gg/play/channels/older",
        "/s/older.jsonl",
      ),
    );
    expect(rail("Play").getAttribute("aria-current")).toBe("true");
    expect(await screen.findByRole("navigation", { name: "Play" })).toBeTruthy();

    fireEvent.click(rail("Code"));
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull());
    expect(rail("Play").getAttribute("aria-current")).toBeNull();
    localStorage.removeItem("gg.play.last");
  });

  // Regression: Play's frame came in over the Code session, then its chat swapped in.
  it("comes in once its captain is selected, with its chat already on screen", async () => {
    openCodeSession();
    localStorage.setItem("gg.play.last", "older");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01")],
      requests: [],
    });
    // An earlier test's read of this session never answered.
    clearPreviews();
    const chat = [
      { role: "user" as const, text: "Plan the launch" },
      { role: "assistant" as const, text: "On it: the site first." },
    ];
    vi.spyOn(agent, "previewHistory").mockResolvedValue(chat);
    let selected = (): void => {};
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(() => new Promise<void>((resolve) => (selected = resolve)));
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Play"));
    await vi.waitFor(() => expect(select).toHaveBeenCalled());
    // Still the Code session while the captain is selected; only the rail's key answers.
    expect(rail("Play").getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull();
    expect(screen.queryByText("Plan the launch")).toBeNull();

    // Its chat is on screen as Play comes in, before its session has loaded it.
    vi.spyOn(agent, "listHistory").mockReturnValue(new Promise(() => {}));
    await act(async () => selected());
    expect(await screen.findByRole("navigation", { name: "Play" })).toBeTruthy();
    expect(screen.getByText("Plan the launch")).toBeTruthy();
    localStorage.removeItem("gg.play.last");
  });

  // Regression: Play's chat showed without Play's frame (wider) until the next mode's screen came.
  it("stays whole until the next mode's screen comes in", async () => {
    openCodeSession();
    localStorage.setItem("gg.play.last", "older");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01")],
      requests: [],
    });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Play"));
    expect(await screen.findByRole("navigation", { name: "Play" })).toBeTruthy();

    let opened = (): void => {};
    select.mockImplementation(() => new Promise<void>((resolve) => (opened = resolve)));
    fireEvent.click(rail("Chat"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenLastCalledWith("chat", expect.any(String), undefined, "general"),
    );
    expect(screen.getByRole("navigation", { name: "Play" })).toBeTruthy();
    expect(document.querySelector(".studio.play")).not.toBeNull();

    await act(async () => opened());
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull());
    expect(document.querySelector(".studio.play")).toBeNull();
    localStorage.removeItem("gg.play.last");
  });

  // Regression: removing the channel you were in left its chat on screen.
  it("leaves a removed channel you were in", async () => {
    const state = openCodeSession();
    state.cwd = "/home/me/.gg/play/channels/older";
    state.sessionPath = "/s/older.jsonl";
    const loaded = vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01")],
      requests: [],
    });
    vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    const remove = vi.spyOn(agent, "removePlayChannel").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Play"));
    const side = await screen.findByRole("navigation", { name: "Play" });

    loaded.mockResolvedValue({ channels: [], requests: [] });
    fireEvent.contextMenu(await within(side).findByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith("older"));
    expect(await screen.findByText(/No channels yet\. Each channel gets a captain/)).toBeTruthy();
  });

  it("offers New channel when there are none, and + opens it straight away", async () => {
    openCodeSession();
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });

    fireEvent.click(rail("Play"));
    expect(await screen.findByText(/No channels yet\. Each channel gets a captain/)).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
    // Only the rail's + starts channels: the list has no second one, and it opens no menu.
    const plus = screen.getAllByRole("button", { name: "New channel" });
    fireEvent.click(plus.find((b) => !b.classList.contains("btn")) ?? plus[0]!);
    expect(await screen.findByRole("form", { name: "New channel" })).toBeTruthy();
    expect(screen.queryByRole("menuitem")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "New channel" })).toBeNull());
  });
});
