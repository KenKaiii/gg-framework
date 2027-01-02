// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, ChecklistSnapshot, HistoryEntry, SidecarEvent } from "./agent";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const transitionDescriptor = Object.getOwnPropertyDescriptor(document, "startViewTransition");
let composerStyles: HTMLStyleElement;

beforeEach(() => {
  // The composer loads its beam after two seconds, even on an idle session.
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  // The real composer and footer use flex. Native `hidden` alone loses to
  // author display rules; hiding the chat must not depend on checklist CSS.
  composerStyles = document.createElement("style");
  composerStyles.textContent =
    ".transcript-frame, .liveregion, .inputwrap, .footer { display: flex; }";
  document.head.appendChild(composerStyles);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  composerStyles.remove();
  clearMocks();
  localStorage.clear();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  if (transitionDescriptor)
    Object.defineProperty(document, "startViewTransition", transitionDescriptor);
  else Reflect.deleteProperty(document, "startViewTransition");
});

const CHECKLIST_PROMPT = `# Checklist: Git & GitHub

Check this project for one item of its health checklist and report in plain words.

Check and report only. Do not edit project files.

- id: \`git-github\``;

const SNAPSHOT: ChecklistSnapshot = {
  staleAfterDays: 30,
  detectionWarnings: [],
  knowledgeOff: false,
  items: [
    {
      id: "git-github",
      group: "Source control",
      title: "Git & GitHub",
      description: "Repository setup",
      check: "Inspect git",
      skill: null,
      setupCommand: null,
      status: "not-run",
      checkedAt: null,
      commit: null,
      uncommittedChanges: false,
      result: null,
      summary: null,
      findings: [],
      evidence: [],
      accepted: [],
      changedSinceCheck: false,
      detection: { summary: "Git initialized", facts: ["Git repository initialized"] },
      runPrompt: CHECKLIST_PROMPT,
    },
    {
      id: "agent-setup",
      group: "Foundations",
      title: "Agent setup",
      description: "A current agent context file and useful skills.",
      check: "Inspect agent instructions",
      skill: null,
      setupCommand: "init",
      status: "not-run",
      checkedAt: null,
      commit: null,
      uncommittedChanges: false,
      result: null,
      summary: null,
      findings: [],
      evidence: [],
      accepted: [],
      changedSinceCheck: false,
      detection: null,
      runPrompt: CHECKLIST_PROMPT.replace("Git & GitHub", "Agent setup"),
    },
  ],
};

const KNOWLEDGE_ITEM: ChecklistSnapshot["items"][number] = {
  id: "knowledge",
  group: "Foundations",
  title: "Project knowledge",
  description: "How this project builds things.",
  check: "Inspect .gg/knowledge",
  skill: null,
  setupCommand: "knowledge",
  status: "passed",
  checkedAt: "2026-10-05T09:00:00Z",
  commit: "abc1234",
  uncommittedChanges: false,
  result: "pass",
  summary: "Knowledge is current",
  findings: [],
  evidence: [],
  accepted: [],
  changedSinceCheck: false,
  detection: null,
  runPrompt: CHECKLIST_PROMPT.replace("Git & GitHub", "Project knowledge"),
};

function harness(
  history: HistoryEntry[] = [],
  extra: Partial<AgentState> = {},
): {
  fetches: ReturnType<typeof vi.fn>;
  sends: ReturnType<typeof vi.fn>;
  switches: ReturnType<typeof vi.fn>;
  emit: (event: SidecarEvent) => void;
} {
  const listeners = new Set<(event: SidecarEvent) => void>();
  vi.spyOn(agent, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  const state: AgentState = {
    cwd: "/workspaces/checklist",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running: false,
    ...extra,
  };
  const fetches = vi.fn(() => SNAPSHOT);
  const sends = vi.fn();
  const switches = vi.fn((_payload: unknown): unknown => ({ off: true }));
  mockWindows("main");
  mockIPC((command, payload) => {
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
        return { history };
      case "agent_checklist":
        return fetches();
      case "agent_prompt":
        sends(payload);
        return null;
      case "agent_set_knowledge_off":
        return switches(payload);
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
  return {
    fetches,
    sends,
    switches,
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
  };
}

/**
 * The project tools live in the deck's ⋯ popover, which closes once a tool is
 * picked. `findTool` waits for the window to be ready; `clickTool` opens the
 * popover (when it isn't already) and presses the named key.
 */
/** Queries inside the conversation, not the title row that names it. */
function transcriptView(): ReturnType<typeof within> {
  const transcript = document.querySelector<HTMLElement>(".transcript");
  if (!transcript) throw new Error("no transcript");
  return within(transcript);
}

async function findTool(name: string): Promise<string> {
  await screen.findByRole("button", { name: "More" });
  return name;
}
function clickTool(name: string): void {
  if (!screen.queryByRole("dialog", { name: "More" })) {
    fireEvent.click(screen.getByRole("button", { name: "More" }));
  }
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("checklist workspace navigation", () => {
  it("plays a reply's entrance once while the checklist is open, and none on close", async () => {
    const { emit } = harness();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
    const animate = vi.fn(
      (_frames: Keyframe[] | PropertyIndexedKeyframes | null) =>
        ({ cancel: vi.fn() }) as unknown as Animation,
    );
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
    try {
      render(<App />);
      const open = await findTool("Checklist");
      const input = screen.getByRole<HTMLTextAreaElement>("combobox");
      fireEvent.change(input, { target: { value: "visible message" } });
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(animate).toHaveBeenCalled());
      const entrances = () =>
        animate.mock.calls.filter(
          (args) => JSON.stringify(args[0]) === '[{"opacity":0},{"opacity":1}]',
        ).length;
      const count = entrances();
      expect(count).toBeGreaterThan(0);
      fireEvent.change(input, { target: { value: "preserved draft" } });
      clickTool(open);
      await screen.findByRole("button", { name: "Check Git & GitHub" });
      // The conversation stays on screen while the checklist is open, so a
      // reply arriving now plays its entrance once, there and then...
      act(() => emit({ type: "text_delta", data: { text: "received while open" } }));
      await waitFor(() => expect(entrances()).toBe(count + 1));
      // ...and closing the checklist replays nothing.
      fireEvent.click(screen.getByRole("button", { name: "Close Checklist" }));
      expect(entrances()).toBe(count + 1);
      expect(input.value).toBe("preserved draft");
      expect(document.querySelector(".row-enter")).toBeNull();
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "animate", original);
      else Reflect.deleteProperty(HTMLElement.prototype, "animate");
    }
  });
  it.each(["reopen", "normal-chat completion"])(
    "clears a stale no-result notice after a later record on %s",
    async (refresh) => {
      const { fetches, sends, emit } = harness();
      render(<App />);
      const open = await findTool("Checklist");
      clickTool(open);
      fireEvent.click(await screen.findByRole("button", { name: "Check Git & GitHub" }));
      await waitFor(() => expect(sends).toHaveBeenCalledOnce());
      await act(async () => {
        emit({ type: "run_end", data: {} });
      });
      clickTool(open);
      expect(
        await screen.findByText("No result recorded. View the conversation for details."),
      ).toBeTruthy();
      const recorded: ChecklistSnapshot = {
        ...SNAPSHOT,
        items: SNAPSHOT.items.map((item) =>
          item.id === "git-github"
            ? { ...item, status: "passed", result: "pass", checkedAt: "2026-10-05T12:00:00Z" }
            : item,
        ),
      };
      fetches.mockReturnValue(recorded);
      if (refresh === "reopen") {
        fireEvent.click(screen.getByRole("button", { name: "Close Checklist" }));
        clickTool(open);
      } else {
        await act(async () => {
          emit({ type: "run_end", data: {} });
        });
      }
      expect(await screen.findByText("Checked 5 Oct 2026")).toBeTruthy();
      expect(
        screen.queryByText("No result recorded. View the conversation for details."),
      ).toBeNull();
    },
  );

  it("ignores an older fetch that finishes after a newer record", async () => {
    const { fetches, emit } = harness();
    let resolveOld: ((snapshot: ChecklistSnapshot) => void) | undefined;
    fetches.mockReturnValueOnce(
      new Promise<ChecklistSnapshot>((resolve) => {
        resolveOld = resolve;
      }),
    );
    render(<App />);
    clickTool(await findTool("Checklist"));
    await waitFor(() => expect(fetches).toHaveBeenCalledOnce());
    fetches.mockReturnValue({
      ...SNAPSHOT,
      items: SNAPSHOT.items.map((item) => ({
        ...item,
        status: "passed",
        result: "pass",
        checkedAt: "2026-10-05T12:00:00Z",
      })),
    });
    await act(async () => {
      emit({ type: "run_end", data: {} });
    });
    await waitFor(() => expect(screen.getAllByText("Checked 5 Oct 2026")).toHaveLength(2));
    await act(async () => {
      resolveOld?.(SNAPSHOT);
    });
    expect(screen.getAllByText("Checked 5 Oct 2026")).toHaveLength(2);
    expect(screen.queryByText("Git initialized · Not reviewed")).toBeNull();
  });

  it("runs /init for Agent setup, returns to chat and keeps the draft", async () => {
    const { sends } = harness();
    render(<App />);
    const open = await findTool("Checklist");
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(draft, { target: { value: "Keep this draft" } });
    clickTool(open);
    fireEvent.click(await screen.findByRole("button", { name: "Check Agent setup" }));
    await waitFor(() => expect(sends).toHaveBeenCalledOnce());
    expect(sends.mock.calls[0]?.[0]).toMatchObject({ text: "/init", attachments: [] });
    expect(screen.queryByRole("region", { name: "Project checklist" })).toBeNull();
    expect(transcriptView().getByText("/init").classList.contains("command-shimmer")).toBe(true);
    expect(screen.queryByText("Checking Agent setup")).toBeNull();
    expect(draft.value).toBe("Keep this draft");
  });
  it("runs /knowledge for Project knowledge and shows when it last ran", async () => {
    const { fetches, sends } = harness();
    fetches.mockReturnValue({ ...SNAPSHOT, items: [...SNAPSHOT.items, KNOWLEDGE_ITEM] });
    render(<App />);
    clickTool(await findTool("Checklist"));
    const row = await screen.findByRole("group", { name: "Project knowledge" });
    expect(within(row).getByText(/Checked 5 Oct 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check Project knowledge" }));
    await waitFor(() => expect(sends).toHaveBeenCalledOnce());
    expect(sends.mock.calls[0]?.[0]).toMatchObject({ text: "/knowledge", attachments: [] });
    expect(transcriptView().getByText("/knowledge").classList.contains("command-shimmer")).toBe(
      true,
    );
  });
  it("turns Project knowledge off, then shows it from the refetched checklist", async () => {
    const { fetches, sends, switches } = harness();
    fetches.mockReturnValue({ ...SNAPSHOT, items: [...SNAPSHOT.items, KNOWLEDGE_ITEM] });
    render(<App />);
    clickTool(await findTool("Checklist"));
    await screen.findByRole("group", { name: "Project knowledge" });
    fetches.mockReturnValue({
      ...SNAPSHOT,
      items: [...SNAPSHOT.items, KNOWLEDGE_ITEM],
      knowledgeOff: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Turn off Project knowledge" }));
    await waitFor(() => expect(switches).toHaveBeenCalledWith({ off: true }));
    const row = await screen.findByRole("group", { name: "Project knowledge" });
    await waitFor(() => expect(within(row).getByText("Off for this project")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Turn on Project knowledge" })).toBeTruthy();
    expect(sends).not.toHaveBeenCalled();
  });
  it("keeps the knowledge setting and says so when the switch can't be saved", async () => {
    const { fetches, switches } = harness();
    fetches.mockReturnValue({ ...SNAPSHOT, items: [...SNAPSHOT.items, KNOWLEDGE_ITEM] });
    switches.mockImplementation(() => {
      throw new Error("disk full");
    });
    render(<App />);
    clickTool(await findTool("Checklist"));
    await screen.findByRole("group", { name: "Project knowledge" });
    fireEvent.click(screen.getByRole("button", { name: "Turn off Project knowledge" }));
    const row = await screen.findByRole("group", { name: "Project knowledge" });
    await waitFor(() =>
      expect(within(row).getByText("Couldn't turn project knowledge off. Try again.")).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Turn off Project knowledge" })).toBeTruthy();
  });
  it("restores the same shimmer label on session return and reload without exposing or recalling the full prompt", async () => {
    const history: HistoryEntry[] = [
      { role: "user", text: "Keep this real user prompt" },
      { role: "user", text: CHECKLIST_PROMPT },
      { role: "assistant", text: "The check is complete." },
    ];
    harness(history);
    // First mount resumes an existing session; the second reloads that same
    // persisted history. Neither relies on the original in-memory label.
    for (let mount = 0; mount < 2; mount++) {
      const view = render(<App />);
      const label = await screen.findByText("Checking Git & GitHub");
      expect(label.classList.contains("command-shimmer")).toBe(true);
      expect(label.closest(".user-msg")?.textContent).toBe("Checking Git & GitHub");
      expect(screen.queryByText(/Check this project for one item/)).toBeNull();
      // The title row names the session by its first prompt too; this is the bubble.
      expect(transcriptView().getByText("Keep this real user prompt")).toBeTruthy();
      expect(screen.getByText("The check is complete.")).toBeTruthy();
      const input = screen.getByRole<HTMLTextAreaElement>("combobox");
      fireEvent.keyDown(input, { key: "ArrowUp" });
      expect(input.value).toBe("Keep this real user prompt");
      // Recovery is display-only; retain the complete instructions in history.
      expect(history[1]?.text).toBe(CHECKLIST_PROMPT);
      view.unmount();
    }
  });
  it("fetches as it opens, so a fast response cannot get stuck loading", async () => {
    const { fetches } = harness();
    render(<App />);
    clickTool(await findTool("Checklist"));
    await waitFor(() => expect(fetches).toHaveBeenCalledOnce());
    expect(await screen.findByText("Git initialized · Not reviewed")).toBeTruthy();
    expect(screen.queryByText("Reading project setup…")).toBeNull();
  });
  it("floats above the rail, keeps the chat and draft live, and refetches on open", async () => {
    const { fetches } = harness();
    render(<App />);
    const open = await findTool("Checklist");
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(draft, { target: { value: "Keep this unfinished thought" } });
    clickTool(open);
    const checklist = await screen.findByRole("region", { name: "Project checklist" });
    await within(checklist).findByText("Git initialized · Not reviewed");
    const panel = screen.getByRole("dialog", { name: "Checklist" });
    expect(checklist.closest(".pop-panel")).toBe(panel);
    expect(panel.closest(".deck")).toBeNull();
    expect(document.querySelector<HTMLElement>(".transcript-frame")?.style.display).not.toBe(
      "none",
    );
    expect(draft.closest("[inert], [data-away]")).toBeNull();
    expect(screen.getByRole("combobox")).toBe(draft);
    fireEvent.click(screen.getByRole("button", { name: "Close Checklist" }));
    expect(screen.queryByRole("region", { name: "Project checklist" })).toBeNull();
    expect(draft.value).toBe("Keep this unfinished thought");
    expect(screen.getByRole("combobox")).toBe(draft);
    clickTool(open);
    await waitFor(() => expect(fetches).toHaveBeenCalledTimes(2));
  });
  it("closes for the report, preserving the draft and preventing duplicate checks", async () => {
    const { sends } = harness();
    render(<App />);
    const open = await findTool("Checklist");
    const draft = screen.getByRole<HTMLTextAreaElement>("combobox");
    fireEvent.change(draft, { target: { value: "A draft before checking" } });
    clickTool(open);
    fireEvent.click(await screen.findByRole("button", { name: "Check Git & GitHub" }));
    await waitFor(() => expect(sends).toHaveBeenCalledOnce());
    expect(sends.mock.calls[0]?.[0]).toMatchObject({
      text: SNAPSHOT.items[0]?.runPrompt,
      attachments: [],
    });
    expect(screen.queryByRole("region", { name: "Project checklist" })).toBeNull();
    expect(screen.queryByText("Repository setup")).toBeNull();
    expect(
      transcriptView().getByText("Checking Git & GitHub").classList.contains("command-shimmer"),
    ).toBe(true);
    expect(screen.getByRole("combobox")).toBe(draft);
    expect(draft.value).toBe("A draft before checking");
    clickTool(open);
    const check = await screen.findByRole("button", { name: "Check Git & GitHub" });
    expect(check.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("button", { name: /stop/i })).toBeNull();
    fireEvent.click(check);
    expect(sends).toHaveBeenCalledOnce();
  });
});

it("shows only review, share and Ask Ken on a completed reply with suggestions", async () => {
  const source = { conversationId: "chat", runId: "completed" };
  const { emit, sends } = harness([], { conversationId: source.conversationId });
  render(<App />);
  await screen.findByRole("button", { name: "More" });
  const input = screen.getByRole<HTMLTextAreaElement>("combobox");
  fireEvent.change(input, { target: { value: "unsent draft" } });
  act(() => {
    emit({ type: "run_start", data: {} });
    emit({
      type: "text_delta",
      data: { text: "Review complete. ".repeat(12) + "\nRun login checks" },
    });
  });
  expect(screen.queryByText("Next steps")).toBeNull();
  act(() => {
    emit({ type: "turn_review", data: { ...source, count: 10, uncertain: false } });
    emit({ type: "run_end", data: { completedReply: source } });
  });
  const actions = within(await screen.findByRole("group", { name: "Reply actions" }));
  const review = actions.getByRole("button", { name: "Review 10 files" });
  expect(transcriptView().getByRole("button", { name: "Review 10 files" })).toBe(review);
  expect(actions.getByRole("button", { name: "Share review" })).toBeTruthy();
  expect(actions.getByRole("button", { name: "Ask Ken" })).toBeTruthy();
  expect(actions.getAllByRole("button")).toHaveLength(3);
  expect(screen.queryByText("Next steps")).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Next steps" })).toBeNull();
  act(() => emit({ type: "next_steps_prompt", data: { text: "Selected login checks" } }));
  expect(
    await transcriptView().findByText("Selected login checks", { selector: ".user-msg" }),
  ).toBeTruthy();
  expect(input.value).toBe("unsent draft");
  expect(sends).not.toHaveBeenCalled();
});

it("keeps a saved review with its reply and leaves a partial review separate", async () => {
  const source = { conversationId: "chat", runId: "saved" };
  harness(
    [
      {
        role: "assistant",
        text: "All checks passed. ".repeat(12),
        completedReply: source,
      },
      { role: "assistant", text: "", turnReview: { ...source, count: 10, uncertain: false } },
      {
        role: "assistant",
        text: "",
        turnReview: { ...source, runId: "partial", count: 1, uncertain: true },
      },
    ],
    { conversationId: source.conversationId },
  );
  render(<App />);
  const actions = await screen.findByRole("group", { name: "Reply actions" });
  expect(within(actions).getByRole("button", { name: "Review 10 files" })).toBeTruthy();
  expect(transcriptView().queryByRole("button", { name: "Next steps" })).toBeNull();
  expect(actions.contains(transcriptView().getByRole("button", { name: "Review 1 file" }))).toBe(
    false,
  );
});

it("keeps the selected reply when retrying a failed Ask Ken send", async () => {
  const source = { conversationId: "chat", runId: "saved" };
  harness([{ role: "assistant", text: "I fixed the timeout.", completedReply: source }], {
    conversationId: source.conversationId,
  });
  const send = vi
    .spyOn(agent, "sendKenPrompt")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(undefined);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Ask Ken" }));
  const input = screen.getByRole<HTMLTextAreaElement>("combobox");
  fireEvent.change(input, { target: { value: "@Ken How?" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(input.value).toBe("@Ken How?"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send).toHaveBeenNthCalledWith(2, "How?", source);
});

it("addresses Ken in the main composer and keeps the selected reply as context", async () => {
  const source = { conversationId: "chat", runId: "saved" };
  const { emit, sends } = harness(
    [{ role: "assistant", text: "I fixed the timeout.", completedReply: source }],
    { conversationId: source.conversationId },
  );
  const send = vi.spyOn(agent, "sendKenPrompt").mockResolvedValue(undefined);
  render(<App />);
  const ask = await screen.findByRole("button", { name: "Ask Ken" });
  const input = screen.getByRole<HTMLTextAreaElement>("combobox");
  fireEvent.click(ask);
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(input.value).toBe("@Ken ");
  expect(input.selectionStart).toBe(input.value.length);
  expect(transcriptView().queryByRole("textbox")).toBeNull();
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "Why this change?" } });
  act(() => ask.focus());
  fireEvent.click(ask);
  fireEvent.click(ask);
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(input.value).toBe("@Ken Why this change?");
  expect(input.selectionStart).toBe(input.value.length);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send).toHaveBeenCalledExactlyOnceWith("Why this change?", source);
  expect(sends).not.toHaveBeenCalled();
  act(() => {
    emit({ type: "ken_run_start", data: { text: "Why this change?", source } });
    emit({ type: "ken_text_delta", data: { text: "The connection timed out." } });
    emit({ type: "ken_run_end", data: {} });
  });
  expect(transcriptView().getByText("@Ken Why this change?")).toBeTruthy();
  expect(await transcriptView().findByText("The connection timed out.")).toBeTruthy();
  expect(input.value).toBe("");
});
