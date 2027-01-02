// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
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
  stubMatchMedia();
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
  vi.spyOn(agent, "modelSources").mockResolvedValue({ providers: [], local: true });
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
      case "list_window_sessions":
        return [];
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
// Mode switches under a loaded machine (the whole workspace's tests at once) outlast the 1s default.
const slow = { timeout: 5_000 };
// jsdom has no matchMedia; the message box's beam reads it once the box has been up 2s,
// which any test can reach on a loaded machine.
const stubMatchMedia = (): void => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

/** Every name the logo shows from now on, in order, including ones a later commit replaced. */
const watchLogo = (): (() => string[]) => {
  const seen: string[] = [];
  const visible = (root: ParentNode) =>
    root.querySelector(".brand .app-brand-name > span:not(.app-brand-hold)");
  const note = (name: string | null | undefined) => {
    if (name && seen[seen.length - 1] !== name) seen.push(name);
  };
  note(visible(document)?.textContent);
  const watch = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        if (record.target.parentElement === visible(document)) note(record.oldValue);
      } else
        for (const node of record.addedNodes)
          if (node instanceof Element) note(visible(node)?.textContent);
    }
    note(visible(document)?.textContent);
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
  });
  onTestFinished(() => watch.disconnect());
  return () => [...seen];
};

const pickerShown = (): boolean =>
  screen.queryByRole("region", { name: "Choose a session" }) !== null ||
  screen.queryByRole("region", { name: "Goals" }) !== null;

describe("switching modes over an open session", () => {
  it("keeps the selected palette and wallpaper when a mode click closes the picker", async () => {
    openCodeSession();
    const { installAppearance, readAppearance } = await import("./appearance");
    const stop = installAppearance();
    onTestFinished(() => {
      stop();
      localStorage.clear();
      installAppearance()();
    });
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("Backgrounds and themes"));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Backgrounds and themes" }, slow),
    );
    fireEvent.click(dialog.getByText("Glade"));
    fireEvent.click(dialog.getByText("Themes"));
    fireEvent.click(dialog.getByText("Polar Drift"));
    expect(readAppearance().wallpaper).toBe("onyx");
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "Goals" });
    expect(screen.queryByRole("dialog", { name: "Backgrounds and themes" })).toBeNull();
    expect(readAppearance()).toMatchObject({ palette: "Nord", wallpaper: "glade" });
    fireEvent.click(rail("Code"));
    await screen.findByRole("button", { name: "More" });
    expect(document.documentElement.dataset).toMatchObject({ palette: "Nord", wallpaper: "glade" });
  });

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
    expect(await screen.findByRole("region", { name: "Goals" })).toBeTruthy();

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
    const page = await screen.findByRole("region", { name: "New session" });
    expect(page.querySelector(".session-dunes")).toBeNull();
    expect(page.querySelector(".hero, .yaa")).toBeNull();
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
    expect(within(list).queryByRole("button", { name: "New session" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(await screen.findByRole("region", { name: "New session" })).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });

  // Regression: these cards opened the project's session list.
  it("skips projects with no saved GG sessions before picking the three resume cards", async () => {
    openCodeSession("chat");
    const sources = ["claude-code", "codex", "folder", "ggcoder"] as const;
    vi.spyOn(agent, "listProjects").mockResolvedValue(
      sources.map((source) => ({
        name: source,
        path: `/workspaces/${source}`,
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1h",
        sources: [source],
      })),
    );
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    const latest = {
      id: "latest",
      path: "/s/latest.jsonl",
      preview: "Latest work",
      lastActiveDisplay: "1h",
      messageCount: 3,
    };
    vi.spyOn(agent, "listSessionPage").mockImplementation(async (cwd) => ({
      sessions: cwd === "/workspaces/ggcoder" ? [latest] : [],
      hasMore: false,
    }));
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Code"));

    const card = await screen.findByRole("button", {
      name: "Pick up where you left off in ggcoder.",
    });
    expect(screen.getAllByRole("button", { name: /Pick up where you left off/ })).toHaveLength(1);
    fireEvent.click(card);
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith(
        "code",
        "/workspaces/ggcoder",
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

  it("refreshes Chats once the new session opens, not against the one being retired", async () => {
    const state = openCodeSession();
    const list = vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    let finish!: () => void;
    vi.spyOn(agent, "selectWorkspace").mockImplementation(
      (mode, cwd) =>
        new Promise((resolve) => {
          finish = () => {
            Object.assign(state, { mode, cwd });
            resolve();
          };
        }),
    );
    render(<App />);
    await sessionLoaded();
    await vi.waitFor(() => expect(list).toHaveBeenCalledWith("/workspaces/GG Chat", "all"));
    list.mockClear().mockRejectedValue(new Error("session not ready"));
    fireEvent.click(rail("Chat"));
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(list).not.toHaveBeenCalledWith("/workspaces/GG Chat", "all");

    list.mockResolvedValue([
      {
        id: "saved",
        path: "/s/saved.jsonl",
        preview: "Saved conversation",
        lastActiveDisplay: "1h",
        messageCount: 2,
      },
    ]);
    await act(async () => finish());
    const sidebar = within(screen.getByRole("navigation", { name: "Sessions" }));
    expect(await sidebar.findByText("Saved conversation", {}, slow)).toBeTruthy();
    expect(sidebar.queryByText("session not ready")).toBeNull();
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
  it("shows a pending plan in Recents without a second request list", async () => {
    openCodeSession();
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listWindowSessions").mockResolvedValue([
      {
        label: "other",
        cwd: "/workspaces/app",
        mode: "code",
        status: "plan",
        title: "Review changes",
        sessionPath: "/s/plan.jsonl",
      },
    ]);
    const focus = vi.spyOn(agent, "focusWindow").mockResolvedValue(undefined);
    render(<App />);
    const sidebar = within(await screen.findByRole("navigation", { name: "Sessions" }));
    const recents = within(await sidebar.findByRole("group", { name: "Recents" }));
    expect(await recents.findByText("Plan ready", { selector: ".srow-word" })).toBeTruthy();
    expect(sidebar.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(sidebar.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.keyDown(window, { key: "U", shiftKey: true });
    expect(focus).toHaveBeenCalledWith("other");
  });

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
  it("reuses Motion rows after leaving through Goals and a Play page", async () => {
    let state = openCodeSession("code", "/s/code.jsonl");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    vi.spyOn(agent, "getState").mockImplementation(async () => state);
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd, path) => {
      state = { ...state, mode, cwd, sessionPath: path ?? `/s/${mode}.jsonl` };
    });
    vi.spyOn(agent, "listHistory").mockImplementation(async () => ({
      history: [{ role: "user", text: `saved ${state.mode}` }],
    }));
    render(<App />);
    await sessionLoaded();
    const message = (name: string) =>
      screen.findByText(`saved ${name}`, { selector: ".user-msg" }, slow);
    fireEvent.click(rail("Motion"));
    const original = await message("motion");
    await sessionLoaded();
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "Goals" });
    fireEvent.click(rail("Play"));
    await screen.findByText(/No channels yet\. Each channel gets a captain/);
    expect(original.isConnected).toBe(false);
    fireEvent.click(rail("Code"));
    await message("code");
    await sessionLoaded();
    fireEvent.click(rail("Motion"));
    expect(await message("motion")).toBe(original);
  });

  it("does not open Chat when its folder lookup lands after a return to Code", async () => {
    openCodeSession("code", "/s/first.jsonl");
    render(<App />);
    await sessionLoaded();
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(draft, { target: { value: "Keep this draft" } });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    let answer!: () => void;
    vi.spyOn(agent, "getSettings").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ configured: true, projectsRoot: "/workspaces" });
        }),
    );
    fireEvent.click(rail("Chat"));
    expect(rail("Chat").getAttribute("aria-current")).toBe("true");
    fireEvent.click(rail("Code"));
    await act(async () => answer());
    expect(select).not.toHaveBeenCalled();
    expect(rail("Code").getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole<HTMLTextAreaElement>("combobox").value).toBe("Keep this draft");
  });

  it("paints the returning Code header in one pass before its session answers", async () => {
    const code: AgentState = {
      ...openCodeSession("code", "/s/code.jsonl"),
      isGitRepo: true,
      gitBranch: "main",
      sessionTitle: "Release build",
    };
    const chat: AgentState = {
      ...code,
      mode: "chat",
      cwd: "/workspaces/GG Chat",
      sessionPath: "/s/chat.jsonl",
      sessionTitle: "Review the release notes before publishing",
    };
    let current = code;
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode) => {
      current = mode === "code" ? code : chat;
    });
    const read = vi.spyOn(agent, "getState").mockImplementation(async () => current);
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("Chat"));
    await screen.findByText(chat.sessionTitle!, { selector: ".head-title .trunc" }, slow);
    await sessionLoaded();
    let finish!: () => void;
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(code);
        }),
    );
    fireEvent.click(rail("Code"));
    await waitFor(() => expect(finish).toBeTypeOf("function"), slow);
    expect(document.querySelector(".head-title")?.textContent).toContain("Release build");
    const keys = [...document.querySelectorAll(".head-trail button")];
    expect(keys.map((b) => b.id)).toEqual(["changes-key", "side-panel-key"]);
    expect(keys[0].getAttribute("aria-label")).toBe("Changes");
    expect(document.querySelector(".head-trail .git-ship")).toBeNull();
    await act(async () => finish());
    await sessionLoaded();
    expect(keys.every((b) => b.isConnected)).toBe(true);
  });

  // Regression: from Home, the sidebar showed the open Code session's list until the chat came in.
  it("lights the picked mode and shows its list at once, and goes back if it can't open", async () => {
    openCodeSession();
    render(<App />);
    await sessionLoaded();
    let fail!: (error: Error) => void;
    vi.spyOn(agent, "selectWorkspace").mockImplementation(
      () => new Promise((_, reject) => (fail = reject)),
    );
    fireEvent.click(rail("GG Home"));
    await waitFor(() => expect(rail("GG Home").getAttribute("aria-current")).toBe("true"));

    fireEvent.click(rail("Chat"));
    expect(rail("Chat").getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("navigation", { name: "Sessions" }).textContent).toContain("Chats");
    await waitFor(() => expect(fail).toBeTypeOf("function"));
    await act(async () => fail(new Error("disk on fire")));
    await waitFor(() => expect(rail("GG Home").getAttribute("aria-current")).toBe("true"));
  });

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

  it("only goes Back across modes when this window can own the destination", async () => {
    const state = openCodeSession("chat", "/s/from-chat.jsonl");
    let report!: (windows: WindowSession[]) => void;
    vi.spyOn(agent, "onWindowSessions").mockImplementation(async (cb) => {
      report = cb;
      return () => {};
    });
    vi.spyOn(agent, "listHistory").mockImplementation(async () => ({
      history: [
        {
          role: "user",
          text: `saved ${state.mode}`,
          images: [],
          hook: null,
          command: false,
          compacted: false,
        },
      ],
    }));
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(async (mode, cwd, path) => {
        Object.assign(state, { mode, cwd, sessionPath: path ?? "/s/to-code.jsonl" });
      });
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("Code"));
    fireEvent.click(await screen.findByRole("button", { name: "Open a project" }));
    await screen.findByText("saved code", { selector: ".user-msg" }, slow);
    const back = () =>
      document.querySelector<HTMLButtonElement>('.session-nav [aria-label="Back"]')!;
    await waitFor(() => expect(back().disabled).toBe(false));
    await act(async () =>
      report([
        {
          label: "other",
          cwd: "/workspaces/app",
          mode: "chat",
          status: "idle",
          title: null,
          sessionPath: "/s/from-chat.jsonl",
        },
      ]),
    );
    expect(back().disabled).toBe(true);
    fireEvent.click(back());
    expect(select).toHaveBeenCalledTimes(1);
    await act(async () => report([]));
    fireEvent.click(back());
    await waitFor(() =>
      expect(select).toHaveBeenLastCalledWith(
        "chat",
        "/workspaces/app",
        "/s/from-chat.jsonl",
        "general",
      ),
    );
    await screen.findByText("saved chat", { selector: ".user-msg" }, slow);
  });

  // Regression: from Code, a chat still working opened as finished: its old copy, then a jump.
  it.each([
    ["in the same file", "/s/busy1.jsonl", "/s/busy1.jsonl"],
    ["in the file a compaction moved it to", "/s/busy2.jsonl", "/s/busy2b.jsonl"],
  ])("reopens a chat still working with its latest messages, %s", async (_name, left, now) => {
    const said = (text: string) => [
      { role: "user" as const, text, images: [], hook: null, command: false, compacted: false },
    ];
    const state = openCodeSession("chat", left);
    const listeners = new Set<Parameters<typeof agent.subscribe>[0]>();
    vi.mocked(agent.subscribe).mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    const send = (type: string, data: unknown): void =>
      act(() => listeners.forEach((listener) => listener({ type, data })));
    const history = vi
      .spyOn(agent, "listHistory")
      .mockResolvedValue({ history: said("the old copy") });
    const preview = vi
      .spyOn(agent, "previewHistory")
      .mockResolvedValue({ history: said("the latest") });
    const select = vi.spyOn(agent, "selectWorkspace").mockImplementation((mode, cwd, path) => {
      Object.assign(state, { mode, cwd, sessionPath: path ?? "/s/code.jsonl" });
      return Promise.resolve();
    });
    render(<App />);
    await screen.findByText("the old copy", { selector: ".user-msg" }, slow);
    await sessionLoaded();

    history.mockResolvedValue({ history: [] });
    fireEvent.click(rail("Code"));
    fireEvent.click(await screen.findByRole("button", { name: "Open a project" }));
    await vi.waitFor(() => expect(select).toHaveBeenCalled());
    await vi.waitFor(() => expect(pickerShown()).toBe(false));
    await screen.findByRole("button", { name: "More" });
    await sessionLoaded();
    if (now !== left) send("session_continued", { from: left, to: now });
    send("background_sessions", {
      sessions: [
        {
          sessionId: "live-1",
          sessionPath: now,
          cwd: "/workspaces/app",
          mode: "chat",
          chatAgent: "general",
          title: "Busy chat",
          status: "run",
        },
      ],
    });

    history.mockReturnValue(new Promise(() => {}));
    fireEvent.click(rail("Chat"));
    await vi.waitFor(() =>
      expect(select).toHaveBeenLastCalledWith("chat", "/workspaces/app", now, "general"),
    );
    await screen.findByText("the latest", { selector: ".user-msg" }, slow);
    expect(preview).toHaveBeenCalledWith(now, "/workspaces/app");
    expect(screen.queryByText("the old copy", { selector: ".user-msg" })).toBeNull();
  });
});

describe("empty conversations", () => {
  it.each(["Chat", "Motion"])("centers a fresh %s before history arrives", async (name) => {
    const state = openCodeSession();
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd) => {
      Object.assign(state, { mode, cwd });
    });
    render(<App />);
    await sessionLoaded();
    const history = vi.spyOn(agent, "listHistory").mockReturnValue(new Promise(() => {}));
    fireEvent.click(rail(name));
    await waitFor(() => expect(history).toHaveBeenCalled(), slow);
    expect(screen.getByRole("combobox").closest(".dock[data-session-start]")).toBeTruthy();
    expect(document.querySelector(".transcript-skeleton")).toBeNull();
  });

  it("opens Chat with the same centered composer and no slogan", async () => {
    openCodeSession("chat");
    const { container } = render(<App />);
    const input = await screen.findByRole("combobox");
    await waitFor(() => expect(input.closest(".dock[data-session-start]")).toBeTruthy());
    expect(container.querySelector(".session-dunes")).toBeNull();
    expect(container.querySelector(".hero, .yaa, .sugg")).toBeNull();
  });

  it("offers Motion's starters under the new video composer", async () => {
    openCodeSession("motion");
    render(<App />);
    const card = await screen.findByRole("button", { name: "Make a product launch" });
    expect(card.closest(".sugg")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Suggestions" })).getAllByRole("listitem"),
    ).toHaveLength(3);
    expect(card.getAttribute("title")).toBe("Announce something new and make people want it");
    expect(screen.getByRole("heading", { name: "New video" })).toBeTruthy();
    expect(card.closest(".dock[data-session-start]")?.querySelector(".deck")).toBeTruthy();
    expect(document.querySelector(".hero, .yaa")).toBeNull();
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

describe("the rail's New goal key", () => {
  it("opens New goal as a dialog instead of starting a session", async () => {
    openCodeSession();
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Goal"));
    const goals = await screen.findByRole("region", { name: "Goals" });
    expect(goals.querySelector(".session-dunes")).toBeNull();
    expect(goals.querySelector(".hero, .yaa")).toBeNull();

    const list = screen.getByRole("navigation", { name: "Sessions" });
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(within(list).queryByRole("button", { name: "New goal" })).toBeNull();
    const strip = within(document.querySelector<HTMLElement>(".rail-island")!);
    fireEvent.click(await strip.findByRole("button", { name: "New goal" }));
    expect(await screen.findByRole("dialog", { name: "New goal" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("region", { name: "Goals" })).toBeTruthy();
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
    await screen.findByRole("region", { name: "Goals" });
    await vi.waitFor(() => expect(list).toHaveBeenCalled());
    const before = list.mock.calls.length;

    list.mockResolvedValue([GOAL]);
    const page = screen.getByRole("region", { name: "Goals" });
    fireEvent.click(within(page).getByRole("button", { name: "New goal" }));
    await screen.findByRole("dialog", { name: "New goal" });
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
    const settings = await screen.findByRole("region", { name: "Settings" });
    expect(settings.closest("[data-overlay-head]")).not.toBeNull();

    fireEvent.click(rail("Settings"));
    await screen.findByRole("button", { name: "More" });
    expect(settingsShown()).toBe(false);
  });

  it("parks the same rows and draft while Settings and Home own focus", async () => {
    openCodeSession("code", "/sessions/first.jsonl");
    vi.spyOn(agent, "listHistory").mockResolvedValue({
      history: [{ role: "user", text: "Keep this question" }],
    });
    render(<App />);
    await sessionLoaded();
    const question = await screen.findByText("Keep this question", { selector: ".user-msg" });
    const host = question.closest(".transcript");
    const input = () =>
      document.querySelector<HTMLTextAreaElement>("textarea[data-composer-input]")!;
    fireEvent.change(input(), { target: { value: "Draft for Code" } });
    for (const destination of ["Settings", "GG Home"]) {
      fireEvent.click(rail(destination));
      await waitFor(() => expect(document.querySelector(".transcript")).toBeNull());
      expect(question.isConnected).toBe(false);
      fireEvent.click(rail(destination === "Settings" ? "Settings" : "Code"));
      expect(await screen.findByText("Keep this question", { selector: ".user-msg" })).toBe(
        question,
      );
      expect(question.closest(".transcript")).toBe(host);
      expect(input().value).toBe("Draft for Code");
    }
  });

  it("goes back to the list Settings was opened over", async () => {
    openCodeSession();
    render(<App />);
    await screen.findByRole("button", { name: "More" });
    fireEvent.click(rail("Goal"));
    await screen.findByRole("region", { name: "Goals" });

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Settings" })).toBeTruthy();

    fireEvent.click(rail("Settings"));
    expect(await screen.findByRole("region", { name: "Goals" })).toBeTruthy();
    expect(settingsShown()).toBe(false);
  });
});

describe("a project's + in the sidebar", () => {
  it("uses the same fresh Code session path for New and + even when the current session is idle", async () => {
    openCodeSession("code", "/sessions/first.jsonl");
    vi.spyOn(agent, "listHistory").mockResolvedValue({
      history: [{ role: "user", text: "First conversation" }],
    });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await sessionLoaded();
    expect(screen.getByText("First conversation", { selector: ".user-msg" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("code", "/workspaces/app", undefined, "general"),
    );
  });

  it("offers a retry instead of a disconnected conversation when New fails", async () => {
    openCodeSession("code", "/sessions/first.jsonl");
    vi.spyOn(agent, "listHistory").mockResolvedValue({
      history: [{ role: "user", text: "Old conversation" }],
    });
    vi.spyOn(agent, "selectWorkspace").mockRejectedValue(new Error("start failed"));
    render(<App />);
    await sessionLoaded();
    expect(screen.getByText("Old conversation", { selector: ".user-msg" })).toBeTruthy();
    vi.spyOn(agent, "waitForReady").mockRejectedValue(new Error("session unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("Old conversation", { selector: ".user-msg" })).toBeNull();
  });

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

  it("shows ready projects and search results while another project is slow", async () => {
    boot.resetAppReadyForTests();
    openCodeSession();
    vi.spyOn(agent, "listProjects").mockResolvedValue(
      ["app", "other"].map((name) => ({
        name,
        path: `/workspaces/${name}`,
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1h",
        sources: ["ggcoder"],
      })),
    );
    const pending = new Map<string, () => void>();
    vi.spyOn(agent, "listSessionPage").mockImplementation(async (path, { query = "recent" }) => {
      if (path.endsWith("other")) await new Promise<void>((resolve) => pending.set(query, resolve));
      const title = `${query} ${path.split("/").pop()}`;
      return {
        sessions: [
          {
            id: title,
            path: `${path}/${title}`,
            preview: title,
            lastActiveDisplay: "1h",
            messageCount: 2,
          },
        ],
        hasMore: false,
      };
    });
    render(<App />);
    const listed = (title: string) => document.querySelector(`.srow[title^="${title}"]`);
    await waitFor(() => expect(listed("recent app")).toBeTruthy());
    await waitFor(() => expect(boot.isAppReady()).toBe(true));
    expect(listed("recent other")).toBeNull();
    await act(async () => pending.get("recent")!());
    await waitFor(() => expect(listed("recent other")).toBeTruthy());
    const search = document.querySelector(".side-search input")!;
    fireEvent.change(search, { target: { value: "older" } });
    await waitFor(() => expect(listed("older app")).toBeTruthy());
    expect(listed("older other")).toBeNull();
    fireEvent.change(search, { target: { value: "saved" } });
    await waitFor(() => expect(listed("saved app")).toBeTruthy());
    await act(async () => pending.get("saved")!());
    await act(async () => pending.get("older")!());
    expect(listed("saved app")).toBeTruthy();
    expect(listed("saved other")).toBeTruthy();
    expect(listed("older other")).toBeNull();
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

  it("continues a specific Play channel from Home instead of the last one", async () => {
    openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [
        { ...channel("new", "2026-02-01"), status: "working" },
        { ...channel("older", "2026-01-01"), status: "working" },
      ],
      requests: [],
    });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await screen.findByRole("region", { name: "GG Home" });
    const side = within(screen.getByRole("navigation", { name: "Sessions" }));
    fireEvent.click(await side.findByRole("button", { name: /^#older/ }));
    expect(select).toHaveBeenCalledWith(
      "code",
      "/home/me/.gg/play/channels/older",
      "/s/older.jsonl",
    );
    // Still in Home: its list stays beside the channel instead of Play's own.
    await waitFor(() => expect(screen.queryByRole("region", { name: "GG Home" })).toBeNull(), slow);
    expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull();
    expect(side.getByRole("button", { name: /^#older/ }).getAttribute("aria-current")).toBe("true");
  });

  it("skips captains in other windows and returns from an empty channel to the open captain", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listGoals").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    const elsewhere = channel("elsewhere", "2026-03-01");
    const active = channel("active", "2026-02-01");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [elsewhere, active, channel("empty", "2026-01-01", [])],
      requests: [],
    });
    let report!: (list: WindowSession[]) => void;
    vi.spyOn(agent, "listWindowSessions").mockReturnValue(
      new Promise((resolve) => (report = resolve)),
    );
    const focus = vi.spyOn(agent, "focusWindow").mockResolvedValue(undefined);
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(async (mode, cwd, path) => {
        Object.assign(state, { mode, cwd, sessionPath: path });
      });
    render(<App />);
    await screen.findByRole("button", { name: /^#elsewhere/ });
    expect(select).not.toHaveBeenCalled();
    await act(async () =>
      report([
        {
          label: "other",
          mode: "play",
          cwd: elsewhere.dir,
          sessionPath: null,
          title: "Elsewhere",
          status: "run",
        },
      ]),
    );
    await waitFor(
      () => expect(select).toHaveBeenCalledWith("code", active.dir, active.leadSessionPath),
      slow,
    );
    const row = (id: string) =>
      within(screen.getByRole("navigation", { name: "Sessions" })).getByRole("button", {
        name: new RegExp(`^#${id}`),
      });
    await waitFor(() => expect(row("active").getAttribute("aria-current")).toBe("true"), slow);
    fireEvent.click(row("elsewhere"));
    expect(focus).toHaveBeenCalledWith("other");
    fireEvent.click(row("empty"));
    await screen.findByRole("heading", { name: "#empty" });
    expect(row("empty").getAttribute("aria-current")).toBe("true");
    fireEvent.click(row("active"));
    expect(screen.queryByRole("heading", { name: "#empty" })).toBeNull();
    expect(row("active").getAttribute("aria-current")).toBe("true");
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("opens Home's first channel and remembers a different one across a mode switch", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listGoals").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("recent", "2026-02-01"), channel("older", "2026-01-01")],
      requests: [],
    });
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(async (mode, cwd, path) => {
        Object.assign(state, { mode, cwd, sessionPath: path });
      });
    render(<App />);
    const current = (id: string) =>
      waitFor(() => {
        const side = within(screen.getByRole("navigation", { name: "Sessions" }));
        expect(
          side.getByRole("button", { name: new RegExp(`^#${id}`) }).getAttribute("aria-current"),
        ).toBe("true");
        expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
      }, slow);
    await current("recent");
    fireEvent.click(screen.getByRole("button", { name: /^#older/ }));
    await current("older");
    fireEvent.click(rail("Motion"));
    await screen.findByRole("heading", { name: "New video" }, slow);
    fireEvent.click(rail("GG Home"));
    await current("older");
    expect(select.mock.calls.map(([, , path]) => path)).toEqual([
      "/s/recent.jsonl",
      "/s/older.jsonl",
      undefined,
      "/s/older.jsonl",
    ]);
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
    vi.spyOn(agent, "previewHistory").mockResolvedValue({ history: chat });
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
    const strip = within(document.querySelector<HTMLElement>(".rail-island")!);
    const list = within(screen.getByRole("navigation", { name: "Play" }));
    expect(list.queryByRole("button", { name: "New channel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Search channels and coders" })).toBeNull();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const search = list.getByRole("searchbox");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
    fireEvent.click(strip.getByRole("button", { name: "New channel" }));
    expect(await screen.findByRole("form", { name: "New channel" })).toBeTruthy();
    expect(screen.queryByRole("menuitem")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "New channel" })).toBeNull());
  });

  // Regression: Play's key lit while Home was still up, so the logo read Home's
  // sidebar (GG Coder) between GG Home and GG Play.
  it.each([
    ["GG Home", "GG Home", null],
    ["Code", "GG Coder", vi.fn()],
  ] as const)("changes the logo once from %s to Play and back", async (from, name, restore) => {
    openCodeSession();
    if (!restore) vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    localStorage.setItem("gg.play.last", "older");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01")],
      requests: [],
    });
    vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    if (restore) await screen.findByRole("button", { name: "More" }, slow);
    else await screen.findByRole("region", { name: "GG Home" }, slow);
    await waitFor(
      () => expect(document.querySelector(".brand")?.textContent).toContain(name),
      slow,
    );

    const logo = watchLogo();
    fireEvent.click(rail("Play"));
    expect(await screen.findByRole("navigation", { name: "Play" }, slow)).toBeTruthy();
    fireEvent.click(rail(from));
    await waitFor(
      () => expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull(),
      slow,
    );
    await waitFor(() => expect(rail(from).getAttribute("aria-current")).toBe("true"), slow);
    expect(logo()).toEqual([name, "GG Play", name]);
    localStorage.removeItem("gg.play.last");
  });

  it("changes the logo once from Play to a fresh chat or video", async () => {
    const state = openCodeSession();
    localStorage.setItem("gg.play.last", "older");
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [channel("older", "2026-12-01")],
      requests: [],
    });
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd) => {
      state.mode = mode;
      state.cwd = cwd;
    });
    render(<App />);
    await screen.findByRole("button", { name: "More" }, slow);
    const logo = watchLogo();
    for (const [key, name] of [
      ["Play", "GG Play"],
      ["Chat", "GG Chat"],
      ["Play", "GG Play"],
      ["Motion", "GG Motion"],
    ] as const) {
      fireEvent.click(rail(key));
      if (key === "Play") await screen.findByRole("navigation", { name: "Play" }, slow);
      else
        await waitFor(
          () => expect(screen.queryByRole("navigation", { name: "Play" })).toBeNull(),
          slow,
        );
      await sessionLoaded();
      await waitFor(() => expect(logo().slice(-1)).toEqual([name]), slow);
    }
    expect(logo()).toEqual(["GG Coder", "GG Play", "GG Chat", "GG Play", "GG Motion"]);
    localStorage.removeItem("gg.play.last");
  });
});

describe("deleting a session", () => {
  // Regression: Delete waited on the trash with its dialog up, and the row
  // stayed until the lists reloaded.
  it("closes the dialog and drops the row at once, and brings it back if the delete fails", async () => {
    openCodeSession();
    vi.spyOn(agent, "listProjects").mockResolvedValue([
      {
        name: "other",
        path: "/workspaces/other",
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1m",
        sources: ["ggcoder"],
      },
    ]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "listSessionPage").mockResolvedValue({
      sessions: [
        {
          id: "old",
          path: "/s/old.jsonl",
          preview: "Old work",
          lastActiveMs: Date.now(),
          lastActiveDisplay: "1m ago",
          messageCount: 3,
        },
      ],
      hasMore: false,
    });
    let fail: (e: Error) => void = () => {};
    const trash = vi
      .spyOn(agent, "trashSession")
      .mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    render(<App />);
    await sessionLoaded();
    const side = () => within(screen.getByRole("navigation", { name: "Sessions" }));
    fireEvent.contextMenu(await side().findByRole("button", { name: /^Old work/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    const dialog = await screen.findByRole("dialog", { name: "Delete session?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("dialog", { name: "Delete session?" })).toBeNull();
    expect(side().queryByRole("button", { name: /^Old work/ })).toBeNull();
    await waitFor(() => expect(trash).toHaveBeenCalledWith("/s/old.jsonl"));
    act(() => fail(new Error("busy")));
    expect(await side().findByRole("button", { name: /^Old work/ })).toBeTruthy();
    expect((await screen.findAllByText("Couldn't delete it: busy")).length).toBeGreaterThan(0);
  });

  // Deleting the open session used to drop the window on Home, and Code's key
  // then reopened the deleted session, which came back blank.
  it.each([
    ["the newest other session in its project", true, "/s/older.jsonl"],
    ["a new session in its project", false, undefined],
  ] as const)("goes on to %s after deleting the open one", async (_, older, next) => {
    const state = openCodeSession("code", "/s/mine.jsonl");
    const row = (id: string, preview: string, ago: number) => ({
      id,
      path: `/s/${id}.jsonl`,
      preview,
      lastActiveMs: Date.now() - ago,
      lastActiveDisplay: "1m ago",
      messageCount: 3,
    });
    vi.spyOn(agent, "listProjects").mockResolvedValue([
      {
        name: "app",
        path: "/workspaces/app",
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1m",
        sources: ["ggcoder"],
      },
    ]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "listSessionPage").mockResolvedValue({
      sessions: [row("mine", "Mine", 0), ...(older ? [row("older", "Older work", 60_000)] : [])],
      hasMore: false,
    });
    vi.spyOn(agent, "listWindowSessions").mockResolvedValue([
      {
        label: "main",
        mode: "code",
        cwd: "/workspaces/app",
        sessionPath: "/s/mine.jsonl",
        title: "Mine",
        status: "ok",
      },
    ]);
    const select = vi.spyOn(agent, "selectWorkspace").mockImplementation(async (_m, _c, path) => {
      state.sessionPath = path ?? "/s/blank.jsonl";
    });
    const trash = vi.spyOn(agent, "trashSession").mockResolvedValue("/trash");
    render(<App />);
    await sessionLoaded();
    const side = () => within(screen.getByRole("navigation", { name: "Sessions" }));
    fireEvent.contextMenu(await side().findByRole("button", { name: /^Mine/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    const dialog = await screen.findByRole("dialog", { name: "Delete session?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(trash).toHaveBeenCalledWith("/s/mine.jsonl"));
    expect(select).toHaveBeenCalledWith("code", "/workspaces/app", next, "general");
    expect(select.mock.invocationCallOrder[0]!).toBeLessThan(trash.mock.invocationCallOrder[0]!);
    await sessionLoaded();
    expect(screen.queryByRole("region", { name: "GG Home" })).toBeNull();
    fireEvent.click(rail("GG Home"));
    if (older) {
      await side().findByRole("button", { name: /^Older work/ });
      expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
      expect(state.sessionPath).toBe(next);
      expect(screen.queryByRole("heading", { name: "Welcome home" })).toBeNull();
    } else await screen.findByRole("region", { name: "GG Home" });
    fireEvent.click(rail("Code"));
    await sessionLoaded();
    expect(select.mock.calls.some(([, , path]) => path === "/s/mine.jsonl")).toBe(false);
  });
});

describe("Home", () => {
  const home = () => screen.findByRole("region", { name: "GG Home" });
  const choose = async (name: string) => {
    await home();
    fireEvent.click(rail(name));
  };

  const side = () => within(screen.getByRole("navigation", { name: "Sessions" }));

  it("shows fast projects but waits for the newest session, then restores a search-only result", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    vi.spyOn(agent, "listGoals").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockResolvedValue([]);
    vi.spyOn(agent, "listProjects").mockResolvedValue(
      ["fast", "slow"].map((name) => ({
        name,
        path: `/workspaces/${name}`,
        sources: ["ggcoder"],
        lastActiveMs: Date.now(),
        lastActiveDisplay: "1h",
      })),
    );
    let release!: () => void;
    const waiting = new Promise<void>((r) => (release = r));
    const recent = (id: string, lastActiveMs: number) => ({
      id,
      path: `/s/${id}.jsonl`,
      preview: id,
      lastActiveMs,
      lastActiveDisplay: "1h",
      messageCount: 3,
    });
    vi.spyOn(agent, "listSessionPage").mockImplementation(async (cwd, { query }) => {
      if (cwd.endsWith("slow")) {
        await waiting;
        return { sessions: query ? [] : [recent("Newest", 100)], hasMore: false };
      }
      return {
        sessions: query
          ? [recent("Distant", 1)]
          : [recent("Quick", 90), recent("Second", 80), recent("Third", 70)],
        hasMore: !query,
      };
    });
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(async (mode, cwd, path) => {
        Object.assign(state, { mode, cwd, sessionPath: path });
      });
    vi.spyOn(agent, "listHistory").mockImplementation(async () => ({
      history: state.sessionPath ? [{ role: "user", text: state.sessionPath }] : [],
    }));
    render(<App />);
    await home();
    await side().findByRole("button", { name: /^Quick/ });
    expect(select).not.toHaveBeenCalled();
    await act(async () => release());
    await screen.findByText("/s/Newest.jsonl", { selector: ".user-msg" }, slow);
    await sessionLoaded();
    const search = document.querySelector(".side-search input")!;
    fireEvent.change(search, { target: { value: "Distant" } });
    fireEvent.click(await side().findByRole("button", { name: /^Distant/ }, slow));
    await screen.findByText("/s/Distant.jsonl", { selector: ".user-msg" }, slow);
    await sessionLoaded();
    fireEvent.click(rail("Motion"));
    await screen.findByRole("heading", { name: "New video" }, slow);
    fireEvent.click(rail("GG Home"));
    await screen.findByText("/s/Distant.jsonl", { selector: ".user-msg" }, slow);
    expect(select.mock.calls.map(([, , path]) => path)).toEqual([
      "/s/Newest.jsonl",
      "/s/Distant.jsonl",
      undefined,
      "/s/Distant.jsonl",
    ]);
  });

  it("opens the first Home session, then returns to the one picked there, not the mode's last", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listGoals").mockResolvedValue([]);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    vi.spyOn(agent, "listSessions").mockImplementation(async (_, agentId) =>
      agentId === "all"
        ? ["First", "Second"].map((id, i) => ({
            id,
            path: `/s/${id}.jsonl`,
            preview: id,
            lastActiveMs: 200 - i,
            lastActiveDisplay: "1h",
            messageCount: 2,
          }))
        : [],
    );
    const select = vi
      .spyOn(agent, "selectWorkspace")
      .mockImplementation(async (mode, cwd, path) => {
        Object.assign(state, { mode, cwd, sessionPath: path });
      });
    vi.spyOn(agent, "listHistory").mockImplementation(async () => ({
      history: state.sessionPath ? [{ role: "user", text: state.sessionPath }] : [],
    }));
    render(<App />);
    const opened = async (id: string) => {
      await screen.findByText(`/s/${id}.jsonl`, { selector: ".user-msg" }, slow);
      await sessionLoaded();
      expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
      expect(side().getByRole("group", { name: "Chat" })).toBeTruthy();
      expect(screen.queryByRole("heading", { name: "Welcome home" })).toBeNull();
    };
    await opened("First");
    fireEvent.click(side().getByRole("button", { name: /^Second/ }));
    await opened("Second");
    fireEvent.click(rail("Chat"));
    await side().findByRole("group", { name: "Chats" });
    fireEvent.click(side().getByRole("button", { name: /^First/ }));
    await screen.findByText("/s/First.jsonl", { selector: ".user-msg" }, slow);
    await sessionLoaded();
    fireEvent.click(rail("Motion"));
    await screen.findByRole("heading", { name: "New video" }, slow);
    fireEvent.click(rail("GG Home"));
    await opened("Second");
    expect(select.mock.calls.map(([, , path]) => path)).toEqual([
      "/s/First.jsonl",
      "/s/Second.jsonl",
      "/s/First.jsonl",
      undefined,
      "/s/Second.jsonl",
    ]);
    fireEvent.click(rail("Chat"));
    fireEvent.click(rail("GG Home"));
    await opened("Second");
    expect(select).toHaveBeenCalledTimes(5);
    // The last click may still be highlighted after the session has changed.
    fireEvent.click(rail("Motion"));
    await screen.findByRole("heading", { name: "New video" }, slow);
    fireEvent.click(rail("GG Home"));
    await opened("Second");
    expect(select).toHaveBeenCalledTimes(7);
  });

  it("lists each mode's latest three in the sidebar, with no activity or usage cards", async () => {
    openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [
        {
          id: "room",
          name: "room",
          lead: {
            name: "Kapitan",
            critter: { body: "round", ears: "cat", eyes: "big", tint: "sky" },
          },
          folders: ["/work/app"],
          about: { "/work/app": "An app." },
          coders: [],
          watch: { ci: true, pr: true },
          projectWatch: {},
          allowSteps: [],
          createdAt: "2026-01-01",
          dir: "/home/me/.gg/play/channels/room",
          leadSessionPath: "/s/room.jsonl",
          status: "idle",
          reading: [],
        },
      ],
      requests: [],
    });
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockImplementation(async (_, agentId) =>
      agentId === "all"
        ? [1, 2, 3, 4, 5].map((n) => ({
            id: `chat-${n}`,
            path: `/s/chat-${n}.jsonl`,
            preview: `Chat ${n}`,
            lastActiveMs: Date.now() - (10 - n) * 60_000,
            lastActiveDisplay: `${10 - n}m ago`,
            messageCount: 2,
          }))
        : [],
    );
    render(<App />);
    const panel = within(await home());
    const chats = within(await side().findByRole("group", { name: "Chat" }));
    expect(chats.getAllByRole("button").map((b) => b.title)).toEqual([
      "Chat 5",
      "Chat 4",
      "Chat 3",
    ]);
    await side().findByRole("group", { name: "Play" });
    // Play comes first, as on the rail; modes with nothing to continue stay out.
    expect(
      side()
        .getAllByRole("group")
        .map((g) => g.getAttribute("aria-label")),
    ).toEqual(["Play", "Chat"]);
    expect(panel.queryByText("Recent activity")).toBeNull();
    expect(panel.queryByText("Plan usage")).toBeNull();
    expect(panel.queryByRole("meter")).toBeNull();
  });

  it("changes the logo once per mode switch, straight from one name to the next", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd) => {
      state.mode = mode;
      state.cwd = cwd;
    });
    render(<App />);
    await home();
    const logo = watchLogo();
    for (const [key, name] of [
      ["Chat", "GG Chat"],
      ["GG Home", "GG Home"],
      ["Code", "GG Coder"],
      ["Motion", "GG Motion"],
      ["GG Home", "GG Home"],
      ["Goal", "GG Goals"],
      ["GG Home", "GG Home"],
    ] as const) {
      fireEvent.click(rail(key));
      if (key === "GG Home") await screen.findByRole("region", { name: "GG Home" }, slow);
      else if (key === "Goal") await screen.findByRole("region", { name: "Goals" }, slow);
      else if (key === "Code") await screen.findByRole("region", { name: "New session" }, slow);
      else await sessionLoaded();
      await waitFor(() => expect(logo().slice(-1)).toEqual([name]), slow);
    }
    expect(logo()).toEqual([
      "GG Home",
      "GG Chat",
      "GG Home",
      "GG Coder",
      "GG Motion",
      "GG Home",
      "GG Goals",
      "GG Home",
    ]);
  });

  it("mounts the selected Code session directly after setup without recovering or flashing Home", async () => {
    openCodeSession();
    const restore = vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    render(<App afterSetup />);
    expect(screen.queryByText("Restoring workspace…")).toBeNull();
    expect(screen.queryByRole("region", { name: "GG Home" })).toBeNull();
    expect(restore).not.toHaveBeenCalled();
    await sessionLoaded();
    expect(rail("Code").getAttribute("aria-current")).toBe("true");
    expect(
      document.querySelector(".dock[data-session-start] textarea[data-composer-input]"),
    ).toBeTruthy();
    expect(screen.queryByText("No sessions yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Connect AI" })).toBeNull();
  });

  it("keeps the selected project open after Skip and offers Connect AI under the composer", async () => {
    openCodeSession();
    vi.mocked(agent.modelSources).mockResolvedValue({ providers: [], local: false });
    render(<App afterSetup />);
    await sessionLoaded();
    const help = await screen.findByRole("list", { name: "Suggestions" });
    fireEvent.click(within(help).getByRole("button", { name: "Connect AI" }));
    await screen.findByRole("region", { name: "Settings" });
    fireEvent.click(rail("Settings"));
    await sessionLoaded();
    expect(rail("Code").getAttribute("aria-current")).toBe("true");
  });

  it("lets a new user choose a different project before connecting AI", async () => {
    openCodeSession();
    vi.mocked(agent.modelSources).mockResolvedValue({ providers: [], local: false });
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App afterSetup />);
    await sessionLoaded();
    await screen.findByRole("button", { name: "Connect AI" });
    fireEvent.click(screen.getByRole("button", { name: "Open a project" }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("code", "/workspaces/picked", undefined, "general"),
    );
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  });

  it("starts on Home without a restore, offers Connect after Skip and keeps Code separate", async () => {
    openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.mocked(agent.modelSources).mockResolvedValue({ providers: [], local: false });
    render(<App />);
    const panel = await home();
    expect(panel.closest("[data-overlay-head]")).not.toBeNull();
    expect(within(panel).getByRole("heading", { name: "Welcome home" })).toBeTruthy();
    expect(panel.querySelector(".mode-start-actions > .start-greeting")).toBeTruthy();
    expect(panel.querySelector(".hero, .yaa, .home-card")).toBeNull();
    // What's new lives on the rail, above Settings, not on Home.
    expect(within(panel).queryByRole("button", { name: "What's new" })).toBeNull();
    const notes = vi.spyOn(agent, "openWhatsNewWindow").mockResolvedValue(undefined);
    fireEvent.click(rail("What's new"));
    expect(notes).toHaveBeenCalledWith("calm");
    expect(within(panel).queryByRole("group", { name: "Start" })).toBeNull();
    expect(within(panel).queryByRole("region", { name: "Continue" })).toBeNull();
    expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
    fireEvent.click(await within(panel).findByRole("button", { name: "Connect AI" }));
    const settings = await screen.findByRole("region", { name: "Settings" });
    expect(settings.closest("[data-overlay-head]")).not.toBeNull();
    fireEvent.click(rail("Settings"));
    await choose("Code");
    const code = await screen.findByRole("region", { name: "New session" });
    expect(code.closest("[data-overlay-head]")).not.toBeNull();
    expect(within(code).queryByRole("button", { name: "What's new" })).toBeNull();
    expect(code.querySelector(".home-version")).toBeNull();
    expect(screen.getByRole("button", { name: "Open a project to start a session" })).toBeTruthy();
    expect(rail("GG Home").getAttribute("aria-current")).toBeNull();
  });

  it.each([
    ["Chat", "chat", "GG Chat"],
    ["Motion", "motion", "GG Motion"],
  ] as const)("opens %s after Skip without forcing provider setup", async (label, mode, folder) => {
    const state = openCodeSession();
    vi.mocked(agent.modelSources).mockResolvedValue({ providers: [], local: false });
    const select = vi.spyOn(agent, "selectWorkspace").mockImplementation(async () => {
      state.mode = mode;
      state.cwd = `/workspaces/${folder}`;
    });
    render(<App afterSetup />);
    await screen.findByRole("button", { name: "Connect AI" });
    expect(rail("Code").getAttribute("aria-current")).toBe("true");
    fireEvent.click(rail(label));
    await sessionLoaded();
    expect(select).toHaveBeenCalledWith(mode, `/workspaces/${folder}`, undefined, "general");
    expect(rail(label).getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  });

  it("lets people browse Play and draft a goal before connecting AI", async () => {
    openCodeSession();
    vi.mocked(agent.modelSources).mockResolvedValue({ providers: [], local: false });
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    render(<App afterSetup />);
    await screen.findByRole("button", { name: "Connect AI" });
    expect(rail("Code").getAttribute("aria-current")).toBe("true");
    fireEvent.click(rail("Play"));
    await screen.findByText(/No channels yet\. Each channel gets a captain/);
    const page = screen.getByRole("region", { name: "Play" });
    expect(page.querySelector(".session-dunes")).toBeNull();
    expect(page.querySelector(".hero, .yaa")).toBeNull();
    fireEvent.click(within(page).getByRole("button", { name: "New channel" }));
    await screen.findByRole("dialog", { name: "New channel" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(rail("Goal"));
    expect(await screen.findByRole("region", { name: "Goals" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  });

  it("continues another window's work there, and a saved chat here without waiting for Play", async () => {
    openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "listWindowSessions").mockResolvedValue([
      {
        label: "other",
        mode: "code",
        cwd: "/workspaces/app",
        sessionPath: "/s/open.jsonl",
        title: "Open work",
        status: "run",
      },
    ]);
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockImplementation(async (_, agentId) =>
      agentId === "all"
        ? [
            {
              id: "chat",
              path: "/s/chat.jsonl",
              preview: "Saved chat",
              lastActiveMs: Date.now(),
              lastActiveDisplay: "1h",
              messageCount: 2,
            },
          ]
        : [],
    );
    const focus = vi.spyOn(agent, "focusWindow").mockResolvedValue(undefined);
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await home();
    const code = within(await side().findByRole("group", { name: "Code" }));
    fireEvent.click(await code.findByRole("button", { name: /^Open work/ }));
    expect(focus).toHaveBeenCalledWith("other");
    expect(select).not.toHaveBeenCalled();
    const chat = within(await side().findByRole("group", { name: "Chat" }));
    fireEvent.click(chat.getByRole("button", { name: /^Saved chat/ }));
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith("chat", expect.any(String), "/s/chat.jsonl", "general"),
    );
  });

  // Regression: a row on Home's list switched the window to that mode's own list.
  it("opens a session from Home's list while staying in Home, until a rail mode leaves", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockImplementation(async (_, agentId) =>
      agentId === "all"
        ? [
            {
              id: "chat",
              path: "/s/chat.jsonl",
              preview: "Saved chat",
              lastActiveMs: Date.now(),
              lastActiveDisplay: "1h",
              messageCount: 2,
            },
          ]
        : [],
    );
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd) => {
      state.mode = mode;
      state.cwd = cwd;
    });
    render(<App />);
    await home();
    const chat = within(await side().findByRole("group", { name: "Chat" }));
    fireEvent.click(chat.getByRole("button", { name: /^Saved chat/ }));
    await sessionLoaded();
    expect(screen.queryByRole("region", { name: "GG Home" })).toBeNull();
    expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
    expect(side().getByRole("group", { name: "Chat" })).toBeTruthy();
    expect(side().queryByRole("group", { name: "Chats" })).toBeNull();
    fireEvent.click(rail("Chat"));
    await side().findByRole("group", { name: "Chats" });
    expect(side().queryByRole("group", { name: "Chat" })).toBeNull();
    expect(rail("Chat").getAttribute("aria-current")).toBe("true");
    expect(rail("GG Home").getAttribute("aria-current")).toBeNull();
  });

  // Regression: a chat opened from Home's list over a Play channel kept Play's look.
  it("leaves Play's look when Home's list opens a session over a channel", async () => {
    const state = openCodeSession();
    vi.spyOn(agent, "restoreTarget").mockResolvedValue(null);
    vi.spyOn(agent, "getPlayState").mockResolvedValue({
      channels: [
        {
          id: "room",
          name: "room",
          lead: {
            name: "Kapitan",
            critter: { body: "round", ears: "cat", eyes: "big", tint: "sky" },
          },
          folders: ["/work/app"],
          about: { "/work/app": "An app." },
          coders: [],
          watch: { ci: true, pr: true },
          projectWatch: {},
          allowSteps: [],
          createdAt: "2026-01-01",
          dir: "/home/me/.gg/play/channels/room",
          leadSessionPath: "/s/room.jsonl",
          status: "idle",
          reading: [],
        },
      ],
      requests: [],
    });
    vi.spyOn(agent, "listProjects").mockResolvedValue([]);
    vi.spyOn(agent, "listSessions").mockImplementation(async (_, agentId) =>
      agentId === "all"
        ? [
            {
              id: "chat",
              path: "/s/chat.jsonl",
              preview: "Saved chat",
              lastActiveMs: Date.now(),
              lastActiveDisplay: "1h",
              messageCount: 2,
            },
          ]
        : [],
    );
    vi.spyOn(agent, "selectWorkspace").mockImplementation(async (mode, cwd) => {
      state.mode = mode;
      state.cwd = cwd;
    });
    render(<App />);
    await home();
    fireEvent.click(await side().findByRole("button", { name: /^#room/ }));
    await waitFor(() => expect(document.querySelector(".studio-win.play")).not.toBeNull(), slow);
    // Under a loaded machine Chat's rows can land after the channel opens.
    const chats = await side().findByRole("group", { name: "Chat" }, slow);
    fireEvent.click(within(chats).getByRole("button"));
    await waitFor(() => expect(state.mode).toBe("chat"), slow);
    // The channel's own session already shows a loaded box, so wait for the swap itself.
    await waitFor(() => expect(document.querySelector(".studio-win.play")).toBeNull(), slow);
    await sessionLoaded();
    expect(rail("GG Home").getAttribute("aria-current")).toBe("true");
  });

  // Regression: the box came back one line tall around a long kept draft.
  it("sizes a kept draft's message box when the session comes back from Home", async () => {
    openCodeSession();
    const proto = HTMLTextAreaElement.prototype;
    Object.defineProperty(proto, "scrollHeight", {
      configurable: true,
      get(this: HTMLTextAreaElement) {
        return this.value.split("\n").length * 20;
      },
    });
    Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => 400 });
    try {
      render(<App />);
      await sessionLoaded();
      const draft = "first\nsecond\nthird\nfourth";
      fireEvent.change(document.querySelector("textarea")!, { target: { value: draft } });
      expect(document.querySelector("textarea")!.style.height).toBe("80px");
      fireEvent.click(rail("GG Home"));
      await home();
      expect(document.querySelector("textarea")).toBeNull();
      fireEvent.click(rail("Code"));
      await sessionLoaded();
      const box = document.querySelector("textarea")!;
      expect(box.value).toBe(draft);
      expect(box.style.height).toBe("80px");
    } finally {
      Reflect.deleteProperty(proto, "scrollHeight");
      Reflect.deleteProperty(proto, "clientWidth");
    }
  });

  it("preserves a live chat under Home and Settings, and keeps Code's start action", async () => {
    openCodeSession("chat");
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("GG Home"));
    await home();
    fireEvent.click(rail("Settings"));
    await screen.findByRole("region", { name: "Settings" });
    fireEvent.click(rail("Settings"));
    await choose("Code");
    await screen.findByRole("region", { name: "New session" });
    fireEvent.click(rail("GG Home"));
    await home();
    fireEvent.click(rail("Chat"));
    await sessionLoaded();
    expect(select).not.toHaveBeenCalled();
  });

  it.each([
    ["Chat", "chat", "GG Chat"],
    ["Motion", "motion", "GG Motion"],
  ])("starts a fresh %s workspace", async (label, mode, folder) => {
    openCodeSession();
    const select = vi.spyOn(agent, "selectWorkspace").mockResolvedValue(undefined);
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("GG Home"));
    await choose(label);
    await vi.waitFor(() =>
      expect(select).toHaveBeenCalledWith(mode, `/workspaces/${folder}`, undefined, "general"),
    );
  });

  it("starts Play and opens New goal from Home over a workspace", async () => {
    openCodeSession();
    vi.spyOn(agent, "getPlayState").mockResolvedValue({ channels: [], requests: [] });
    render(<App />);
    await sessionLoaded();
    fireEvent.click(rail("GG Home"));
    await choose("Play");
    await screen.findByText(/No channels yet\. Each channel gets a captain/);
    fireEvent.click(rail("GG Home"));
    await choose("Goal");
    expect(await screen.findByRole("region", { name: "Goals" })).toBeTruthy();
  });
});
