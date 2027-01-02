// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, HistoryEntry, SidecarEvent } from "./agent";
import { WORKING_WORDS } from "./WorkingLine";

// The real app: tool blocks, the working line and history, driven by sidecar events.
mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");

const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const matchMediaDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  // Reduced motion: the working line goes at once instead of after its fade.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearMocks();
  localStorage.clear();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  if (matchMediaDescriptor) Object.defineProperty(window, "matchMedia", matchMediaDescriptor);
  else Reflect.deleteProperty(window, "matchMedia");
});

// What this window last told the others it's doing (report_window_session).
const reports: Array<{ status: string; unverified?: boolean }> = [];

function harness(
  history: HistoryEntry[] = [],
  queued?: AgentState["queued"],
): { emit: (event: SidecarEvent) => void } {
  reports.length = 0;
  const listeners = new Set<(event: SidecarEvent) => void>();
  vi.spyOn(agent, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  vi.spyOn(agent, "modelSources").mockResolvedValue({ providers: [], local: true });
  const state: AgentState = {
    cwd: "/workspaces/activity",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    contextWindow: 200_000,
    running: false,
    queued,
  };
  mockWindows("main");
  mockIPC((command, args) => {
    switch (command) {
      case "report_window_session":
        reports.push((args as { report: { status: string } }).report);
        return null;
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
        return { history };
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
  return {
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
  };
}

// The app boots (state, history, models) before the first row shows; a loaded suite (or CI runner) is slow.
const APP_BOOT_MS = 5_000;
// A test chains up to three of those waits, so its own limit must outlast them or they never get used.
const TEST_MS = 4 * APP_BOOT_MS;
const ev = (type: string, data: Record<string, unknown> = {}): SidecarEvent =>
  ({ type, data }) as SidecarEvent;
const word = () => document.querySelector(".working-word")?.textContent ?? null;
// The session's state has landed (its context ring is in): an event sent before that is overwritten by it.
const sessionOpen = () => screen.findByRole("meter", { name: "Context" }, { timeout: APP_BOOT_MS });

describe("GG's activity in the chat", { timeout: TEST_MS }, () => {
  it("keeps the ordinary working line for a long-running Goal session", async () => {
    const { emit } = harness([{ role: "user", text: "Start the goal" }]);
    render(<App />);
    await sessionOpen();
    act(() =>
      emit(
        ev("ready", {
          cwd: "/workspaces/activity",
          mode: "code",
          goal: { id: "ship", name: "Ship", phase: "active", needsKickoff: false },
          running: true,
          runProgress: { startedAt: Date.now() - 90_000 },
        }),
      ),
    );
    await waitFor(() => expect(WORKING_WORDS).toContain(word()));
    expect(document.querySelector(".work-progress")).toBeNull();
  });

  it("updates the running summary in place after reconnect and removes it at run end", async () => {
    const { emit } = harness([{ role: "user", text: "Fix targeting" }]);
    render(<App />);
    await sessionOpen();
    const startedAt = Date.now() - 90_000;
    act(() =>
      emit(
        ev("ready", {
          cwd: "/workspaces/activity",
          mode: "code",
          running: true,
          runProgress: {
            startedAt,
            updates: [{ at: startedAt + 10000, now: "Checking controls" }],
          },
          planProgress: { total: 3, completed: [1], steps: ["Reproduce", "Repair", "Retest"] },
        }),
      ),
    );
    const row = await screen.findByText("Checking controls");
    act(() =>
      emit(
        ev("work_update", {
          at: Date.now(),
          done: "Found a missed click",
          now: "Fixing targeting",
        }),
      ),
    );
    expect(screen.getByText("Fixing targeting")).toBe(row);
    expect(screen.queryByText(/Retest/)).toBeNull();
    expect(document.querySelector(".tool-block")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /step 2 of 3/ }));
    expect(screen.getByRole("list", { name: "Plan steps" }).children).toHaveLength(3);
    expect(screen.getByRole("list", { name: "Update history" }).children).toHaveLength(2);
    act(() => emit(ev("run_end")));
    expect(document.querySelector(".work-progress")).toBeNull();
  });

  it("skips the list on draft edits while the live row and unread marker still update", async () => {
    const { emit } = harness([{ role: "user", text: "Existing question" }]);
    const lists = vi.spyOn(await import("./TimeMarker"), "useTimeMarkers");
    render(<App />);
    const old = await screen.findByText(
      "Existing question",
      { selector: ".user-msg" },
      { timeout: APP_BOOT_MS },
    );
    const chat = document.querySelector<HTMLElement>(".transcript")!;
    const input = document.querySelector<HTMLTextAreaElement>(".inputrow textarea")!;
    Object.defineProperties(chat, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
    chat.scrollTop = 600;
    fireEvent.wheel(chat, { deltaY: -100 });
    fireEvent.scroll(chat);
    act(() => emit(ev("run_start")));
    act(() => emit(ev("text_delta", { text: "First words" })));
    await waitFor(() => expect(chat.textContent).toContain("First words"));
    const marker = chat.querySelector(".transcript-new-marker")!;
    const live = marker.nextElementSibling;
    expect(live?.textContent).toContain("First words");
    expect(lists).toHaveBeenCalled();
    lists.mockClear();
    for (const value of ["d", "dr", "dra", "draft"]) fireEvent.change(input, { target: { value } });
    expect(lists).not.toHaveBeenCalled();
    act(() => emit(ev("text_delta", { text: " and more" })));
    await waitFor(() => expect(live?.textContent).toContain("First words and more"));
    expect(input.value).toBe("draft");
    expect(chat.scrollTop).toBe(600);
    expect(chat.querySelector(".transcript-new-marker")).toBe(marker);
    fireEvent.click(screen.getByRole("button", { name: "You have new chats" }));
    expect(chat.querySelector(".transcript-new-marker")).toBeNull();
    expect(chat.contains(live)).toBe(true);
    expect(screen.getByText("Existing question", { selector: ".user-msg" })).toBe(old);
  });

  it("does not reopen a tool group when the run ends during a reconnect read", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    const startedAt = Date.now() - 5000;
    const snapshot: AgentState = {
      cwd: "/workspaces/activity",
      mode: "code",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      running: true,
      runProgress: { startedAt },
    };
    vi.spyOn(agent, "getState").mockResolvedValueOnce(snapshot);
    let finish!: (history: HistoryEntry[]) => void;
    vi.spyOn(agent, "listHistory").mockReturnValueOnce(
      new Promise((resolve) => (finish = (history) => resolve({ history }))),
    );
    await act(async () => {
      emit(ev("connection_lost"));
      emit(ev("ready", { ...snapshot }));
    });
    act(() => emit(ev("run_end")));
    await act(async () =>
      finish([
        { role: "user", text: "Restored work" },
        { role: "assistant", text: "Testing now", at: startedAt },
        {
          role: "assistant",
          text: "",
          tools: {
            calls: [
              {
                id: "build",
                name: "bash",
                args: { command: "pnpm check" },
                at: startedAt + 1000,
                isError: false,
                result: "ok",
              },
            ],
            turnMs: 1000,
          },
        },
      ]),
    );
    const folded = await screen.findByRole("button", { name: "Worked for 1s · ran 1 command" });
    expect(folded.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".tool-rows")).toBeNull();
    expect(screen.queryByTitle("Stop the run")).toBeNull();
  });

  it("does not repeat prompts when reconnecting drops an older page and it is fetched again", async () => {
    const older: HistoryEntry[] = [
      { role: "user", text: "First" },
      { role: "user", text: "Second" },
    ];
    const recent: HistoryEntry = { role: "user", text: "Third" };
    const { emit } = harness([...older, recent]);
    render(<App />);
    await sessionOpen();
    vi.spyOn(agent, "listHistory")
      .mockResolvedValueOnce({ history: [recent], before: 2 })
      .mockResolvedValueOnce({ history: older });
    await act(async () => {
      emit(ev("connection_lost"));
      emit(ev("ready", { running: false }));
    });
    expect(screen.queryByText("First", { selector: ".user-msg" })).toBeNull();
    fireEvent.wheel(document.querySelector(".transcript")!, { deltaY: -100 });
    await screen.findByText("First", { selector: ".user-msg" });
    const input = document.querySelector(".inputrow textarea") as HTMLTextAreaElement;
    for (const prompt of ["Third", "Second", "First", "First"]) {
      fireEvent.keyDown(input, { key: "ArrowUp" });
      expect(input.value).toBe(prompt);
    }
  });

  it("keeps a desktop send made while a reconnect is reading older history", async () => {
    const { emit } = harness([{ role: "user", text: "Earlier" }]);
    render(<App />);
    await sessionOpen();
    let finish!: (history: HistoryEntry[]) => void;
    const pending = new Promise<HistoryEntry[]>((resolve) => {
      finish = resolve;
    });
    const read = vi
      .spyOn(agent, "listHistory")
      .mockReturnValueOnce(pending.then((history) => ({ history })));
    act(() => {
      emit(ev("connection_lost"));
      emit(ev("ready", { running: false }));
    });
    expect(read).toHaveBeenCalledOnce();
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "New prompt" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("New prompt", { selector: ".user-msg" })).toBeTruthy();
    await act(async () =>
      finish([
        { role: "user", text: "Earlier" },
        { role: "assistant", text: "Missed reply" },
      ]),
    );
    expect(await screen.findByText("Missed reply")).toBeTruthy();
    expect(screen.getAllByText("New prompt", { selector: ".user-msg" })).toHaveLength(1);
  });

  it("ignores a superseded reconnect and does not resurrect a queue cancelled during the read", async () => {
    const queued = {
      count: 1,
      messages: [{ id: "q1", text: "queued image", images: ["data:image/png;base64,AAAA"] }],
    };
    const { emit } = harness([{ role: "user", text: "Earlier" }], queued);
    render(<App />);
    await screen.findByLabelText("Open attached image");
    let first!: (history: HistoryEntry[]) => void;
    let latest!: (history: HistoryEntry[]) => void;
    vi.spyOn(agent, "listHistory")
      .mockReturnValueOnce(
        new Promise((resolve) => {
          first = (history) => resolve({ history });
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          latest = (history) => resolve({ history });
        }),
      );
    act(() => {
      emit(ev("connection_lost"));
      emit(ev("ready", { running: true, queued }));
      emit(ev("connection_lost"));
      emit(ev("ready", { running: true, queued }));
      emit(ev("queued", { count: 0, messages: [], cancelledId: "q1" }));
    });
    await act(async () => latest([{ role: "user", text: "Current" }]));
    await act(async () => first([{ role: "user", text: "Stale" }]));
    expect(screen.getByText("Current", { selector: ".user-msg" })).toBeTruthy();
    expect(screen.queryByText("Stale")).toBeNull();
    expect(screen.queryByLabelText("Open attached image")).toBeNull();
  });

  it("restores a slash-command image, an answered question and the pending image only once", async () => {
    const src = "data:image/png;base64,AAAA";
    const queued = { count: 1, messages: [{ id: "q1", text: "also this", images: [src] }] };
    const { emit } = harness(
      [
        { role: "user", text: "/check", command: true, images: [src] },
        {
          role: "assistant",
          text: "",
          ask: {
            prompt: { id: "call", questions: [{ id: "q", question: "Which?", kind: "text" }] },
            answers: { q: "Green" },
          },
        },
      ],
      queued,
    );
    render(<App />);
    await sessionOpen();
    expect(
      await screen.findByText("Green", { selector: ".ask-answered-bubble .shimmer-text" }),
    ).toBeTruthy();
    expect(screen.getAllByLabelText("Open attached image")).toHaveLength(2);
    expect(screen.queryByText("Edit")).toBeNull();
    act(() => emit(ev("queued", { count: 0, messages: [], returnedIds: ["q1"] })));
    expect(screen.getAllByLabelText("Open attached image")).toHaveLength(1);
    expect(screen.queryByText("also this")).toBeNull();
  });

  it("targets the latest queue entry and restores its text into the edited draft only after confirmation", async () => {
    const text = "queued note";
    const { emit } = harness([], { count: 1, messages: [{ id: "first", text }] });
    const mode = vi.spyOn(agent, "setQueuedMode").mockResolvedValue(true);
    let confirm!: (ok: boolean) => void;
    const cancel = vi.spyOn(agent, "cancelQueued").mockImplementation(
      () =>
        new Promise((resolve) => {
          confirm = resolve;
        }),
    );
    render(<App />);
    fireEvent.click(await screen.findByText("Send next", {}, { timeout: APP_BOOT_MS }));
    expect(mode).toHaveBeenCalledExactlyOnceWith("first", "next");
    act(() =>
      emit(ev("queued", { count: 1, messages: [{ id: "replacement", text, next: true }] })),
    );
    expect(screen.getByText("Steer")).toBeTruthy();
    fireEvent.click(screen.getByText("Edit"));
    expect(cancel).toHaveBeenCalledExactlyOnceWith("replacement");
    const input = document.querySelector<HTMLTextAreaElement>(".inputrow textarea")!;
    fireEvent.change(input, { target: { value: "draft" } });
    act(() => emit(ev("queued", { count: 0, messages: [], cancelledId: "replacement" })));
    expect(screen.queryByText("Steer")).toBeNull();
    expect(input.value).toBe("draft");
    await act(async () => confirm(true));
    expect(input.value).toBe(`draft\n\n${text}`);
  });

  it("separates active time from question time after reopening", async () => {
    harness([
      { role: "user", text: "check" },
      {
        role: "assistant",
        text: "",
        tools: {
          calls: [{ id: "a", name: "read", args: { file_path: "a" }, isError: false }],
          turnMs: 2400000,
          questionWaitMs: 1800000,
        },
      },
      { role: "assistant", text: "Done." },
    ] as HistoryEntry[]);
    render(<App />);
    expect(
      await screen.findByText(
        "Worked for 10m · waited 30m for answers · read 1 file",
        {},
        { timeout: APP_BOOT_MS },
      ),
    ).toBeTruthy();
  });

  it("reopens a session's tool calls as a folded block that opens to its rows", async () => {
    harness([
      { role: "user", text: "fix the build", at: 1_000 },
      {
        role: "assistant",
        text: "",
        tools: {
          calls: [
            { id: "a", name: "bash", args: { command: "pnpm test" }, isError: false, result: "ok" },
            { id: "b", name: "read", args: { file_path: "src/a.ts" }, isError: false },
          ],
          turnMs: 12_000,
        },
      },
      { role: "assistant", text: "Fixed.", at: 13_000 },
    ] as HistoryEntry[]);
    render(<App />);
    const head = await screen.findByRole(
      "button",
      { name: "Ran 1 command · read 1 file" },
      { timeout: APP_BOOT_MS },
    );
    expect(head.getAttribute("aria-expanded")).toBe("false");
    // The turn's time sits under its final reply, not on the block above it.
    const worked = screen.getByText("Worked for 12s · ran 1 command · read 1 file");
    expect(worked.closest(".assistant-text")?.textContent).toContain("Fixed.");
    expect(screen.queryByText("pnpm test")).toBeNull();
    fireEvent.click(head);
    expect(screen.getByText("pnpm test")).toBeTruthy();
    expect(screen.getByText("src/a.ts")).toBeTruthy();
  });

  it("keeps one word for the turn while it writes and runs tools, with the block on one line throughout", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    act(() => emit(ev("run_start")));
    await waitFor(() => expect(word()).not.toBeNull(), { timeout: APP_BOOT_MS });
    const first = word();
    expect(WORKING_WORDS).toContain(first);
    act(() => emit(ev("text_delta", { text: "Running the tests." })));
    act(() =>
      emit(
        ev("tool_call_start", { toolCallId: "t1", name: "bash", args: { command: "pnpm test" } }),
      ),
    );
    const live = await screen.findByRole("button", { name: /^Ran 1 command\s*pnpm test$/ });
    expect(live.getAttribute("aria-expanded")).toBe("false");
    expect(word()).toBe(first);
    act(() => emit(ev("tool_call_end", { toolCallId: "t1", result: "ok" })));
    act(() => emit(ev("run_end", {})));
    await waitFor(() => expect(document.querySelector(".working-line")).toBeNull(), {
      timeout: APP_BOOT_MS,
    });
    const folded = await screen.findByRole("button", { name: /^Worked for \d+s · ran 1 command$/ });
    expect(folded.getAttribute("aria-expanded")).toBe("false");
  });

  it("gives Ken's turn the same words in his colour", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    act(() => emit(ev("ken_run_start")));
    await waitFor(() => expect(WORKING_WORDS).toContain(word()), { timeout: APP_BOOT_MS });
    expect(document.querySelector(".working-line")?.getAttribute("data-who")).toBe("ken");
    act(() => emit(ev("ken_run_end")));
    await waitFor(() => expect(document.querySelector(".working-line")).toBeNull(), {
      timeout: APP_BOOT_MS,
    });
  });

  it("reports each finish directly, without an idle snapshot that can revive Stopped", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    for (const [end, expected] of [
      [{}, "ok"],
      [{ cancelled: true }, "stop"],
      [{ failed: true }, "bad"],
      [{ unverified: true }, "ok"],
      [{}, "ok"],
    ] as const) {
      act(() => emit(ev("run_start")));
      expect(reports[reports.length - 1]?.status).toBe("run");
      reports.length = 0;
      act(() => emit(ev("run_end", end)));
      expect(reports.map((r) => r.status)).toEqual([expected]);
    }
  });

  it("ignores an abort error, but reports a subsequent error and clears it on a fresh session", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    const status = () => reports[reports.length - 1]?.status;
    act(() => {
      emit(ev("run_start"));
      emit(ev("error", { headline: "Aborted" }));
      emit(ev("run_end", { cancelled: true }));
    });
    expect(status()).toBe("stop");
    act(() => emit(ev("error", { headline: "Limit", reason: "rate_limit" })));
    expect(status()).toBe("limited");
    act(() => emit(ev("session_reset", { sessionPath: "/new.jsonl" })));
    expect(status()).toBe("idle");
  });

  it("recovers a missed run_end on reconnect, including a run joined midway", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    const snapshot = { cwd: "/workspaces/activity", mode: "code" };
    for (const [lastRunOutcome, expected] of [
      ["completed", "ok"],
      ["aborted", "stop"],
      ["failed", "bad"],
      ["unverified", "ok"],
      [null, "stop"],
      [undefined, "ok"],
    ] as const) {
      act(() => emit(ev("ready", { ...snapshot, running: true })));
      expect(reports[reports.length - 1]?.status).toBe("run");
      reports.length = 0;
      act(() => emit(ev("ready", { ...snapshot, running: false, lastRunOutcome })));
      expect(reports.map((r) => r.status)).toEqual([expected]);
      expect(reports[0]?.unverified).toBe(lastRunOutcome === "unverified");
    }
  });

  it("a successful standalone Ken turn replaces an old failure, not a concurrent build result", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    const status = () => reports[reports.length - 1]?.status;
    act(() => {
      emit(ev("run_start"));
      emit(ev("error", { headline: "Build failed" }));
      emit(ev("run_end", { failed: true }));
    });
    expect(status()).toBe("bad");
    act(() => emit(ev("ken_run_start")));
    act(() => emit(ev("ken_run_end")));
    expect(status()).toBe("ok");
    act(() => emit(ev("run_start")));
    act(() => emit(ev("ken_run_start")));
    act(() => emit(ev("run_end", { failed: true })));
    act(() => emit(ev("ken_run_end")));
    expect(status()).toBe("bad");
    act(() => {
      emit(ev("run_start"));
      emit(ev("ken_run_start"));
      emit(ev("run_end", { cancelled: true }));
      emit(ev("ken_run_end"));
    });
    expect(status()).toBe("stop");
  });

  it("reports a usage or rate limit as Hit a limit, and any other error as failed", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    const lastStatus = () => reports[reports.length - 1]?.status;
    act(() => emit(ev("run_start")));
    act(() => emit(ev("error", { headline: "Usage limit reached", reason: "usage_limit" })));
    act(() => emit(ev("run_end", { failed: true })));
    await waitFor(() => expect(lastStatus()).toBe("limited"), { timeout: APP_BOOT_MS });
    act(() => emit(ev("run_start")));
    act(() => emit(ev("error", { headline: "Something broke" })));
    act(() => emit(ev("run_end", { failed: true })));
    await waitFor(() => expect(lastStatus()).toBe("bad"), { timeout: APP_BOOT_MS });
    act(() => {
      emit(ev("run_start"));
      emit(ev("run_end"));
    });
    expect(lastStatus()).toBe("ok");
  });

  it("says in the chat when a read-only turn leaves earlier work unchecked", async () => {
    const { emit } = harness();
    render(<App />);
    await sessionOpen();
    act(() => emit(ev("run_start")));
    act(() =>
      emit(
        ev("run_end", {
          verification: "failed",
          turnVerification: { changed: false, verification: "not_recorded" },
        }),
      ),
    );
    expect(
      await screen.findByText(
        "Earlier checks in this session failed, and this turn didn't change that.",
      ),
    ).toBeTruthy();
  });
});
