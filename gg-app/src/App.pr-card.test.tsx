// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, HistoryEntry, SidecarEvent } from "./agent";
import { resetPrStatusCache } from "./pr-card";

// The real app and its PR card; only the native boundary is mocked.
mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");

const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const matchMediaDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  // Reduced motion runs the decision immediately instead of after the dissolve.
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
  resetPrStatusCache();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  if (matchMediaDescriptor) Object.defineProperty(window, "matchMedia", matchMediaDescriptor);
  else Reflect.deleteProperty(window, "matchMedia");
});

function harness(
  history: HistoryEntry[] = [],
  project?: string,
): {
  prompts: ReturnType<typeof vi.fn>;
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
    cwd: "/workspaces/pr-card",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running: false,
    ...(project ? { isGitRepo: true, gitBranch: "feature", gitHubRepoUrl: project } : {}),
  };
  const prompts = vi.fn();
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
      case "agent_git_ship_state":
        return {
          state: { branch: "feature", defaultBranch: "main", changes: 0, mergedPr: 9, pr: null },
          action: { kind: "none", label: "Clean" },
          locked: null,
        };
      case "agent_pr_status":
        return { title: "Fix login", state: "OPEN" };
      case "agent_prompt":
        prompts(payload);
        return null;
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
  return {
    prompts,
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
  };
}

const url = "https://github.com/acme/app/pull/9";
const appBoot = { timeout: 5_000 };

describe("PR card replies", () => {
  it.each([true, false])(
    "shares reply time only with a PR from that run (afterReply: %s)",
    async (afterReply) => {
      const at = Date.now();
      harness([
        { role: "user", text: "Check login" },
        { role: "assistant", text: "Checked it.", at },
        {
          role: "assistant",
          text: "",
          prCard: {
            owner: "acme",
            repo: "app",
            number: 9,
            url,
            ...(afterReply ? { afterReply: true as const } : {}),
          },
        },
      ]);
      const { container } = render(<App />);
      const row = await screen.findByRole("group", { name: "Pull request acme/app#9" }, appBoot);
      const reply = container.querySelector(".assistant-text")!;
      expect((afterReply ? row : reply).querySelector("time")?.dateTime).toBe(
        new Date(at).toISOString(),
      );
      expect((afterReply ? reply : row).querySelector("time")).toBeNull();
    },
  );

  it("names the card it answered, even once the user rewrote the words", async () => {
    const { prompts, emit } = harness();
    render(<App />);
    const box = await screen.findByRole("combobox", {}, appBoot);
    act(() => emit({ type: "pr_card", data: { owner: "acme", repo: "app", number: 9, url } }));

    fireEvent.click(await screen.findByRole("button", { name: "Request changes" }));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toContain("acme/app#9"));
    fireEvent.change(box, { target: { value: "please rename the flag" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(prompts).toHaveBeenCalledTimes(1));
    expect(prompts.mock.calls[0]?.[0]).toMatchObject({
      text: "please rename the flag",
      meta: { prAnswer: { url, answer: "changes" } },
    });

    // Armed once: the next plain send answers nothing.
    fireEvent.change(box, { target: { value: "unrelated" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(prompts).toHaveBeenCalledTimes(2));
    expect(prompts.mock.calls[1]?.[0]).toMatchObject({ text: "unrelated", meta: null });
  });

  it("keeps typed messages but restores a button merge as one inline result with its branch action", async () => {
    const at = Date.now();
    const project = "https://github.com/acme/app";
    const text = "Ship it: merge acme/app#9.";
    harness(
      [
        { role: "user", text },
        { role: "assistant", text: "Opened it." },
        { role: "user", text, prAnswer: { answer: "ship", url } },
        { role: "assistant", text: "Merged it.", at },
        {
          role: "assistant",
          text: "",
          prCard: { owner: "acme", repo: "app", number: 9, url, after: "ship" },
        },
      ],
      project,
    );
    const { container } = render(<App />);
    const button = await screen.findByRole("button", { name: "Switch to main…" }, appBoot);
    const row = screen.getByRole("group", { name: "Pull request acme/app#9" });
    expect(row.contains(button)).toBe(true);
    const actions = screen.getByRole("group", { name: "Branch suggestion" });
    expect(actions.contains(button)).toBe(true);
    expect(
      actions.contains(screen.getByRole("button", { name: "Dismiss branch suggestion" })),
    ).toBe(true);
    expect(container.querySelector(".merged-branch")).toBeNull();
    expect(container.querySelectorAll(".user-msg")).toHaveLength(1);
    expect(container.querySelector(".user-msg")?.textContent).toBe(text);
    expect(row.querySelector("time")?.dateTime).toBe(new Date(at).toISOString());
    expect(container.querySelector(".assistant-text .msg-time")).toBeNull();
    expect(container.querySelector(".turn-lane")?.hasAttribute("data-folded")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss branch suggestion" }));
    expect(screen.queryByRole("button", { name: "Switch to main…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
  });

  it("does not offer a branch switch on another repository's PR with the same number", async () => {
    harness(
      [{ role: "assistant", text: "", prCard: { owner: "acme", repo: "app", number: 9, url } }],
      "https://github.com/acme/other",
    );
    render(<App />);
    const button = await screen.findByRole("button", { name: "Switch to main…" }, appBoot);
    expect(button.closest(".merged-branch")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Branch suggestion" }).contains(button)).toBe(true);
    expect(await screen.findByRole("button", { name: "Ship it" })).toBeTruthy();
  });

  it("restores the actions when the merge request could not be sent", async () => {
    const { emit } = harness();
    vi.spyOn(agent, "sendPrompt").mockRejectedValue(new Error("offline"));
    render(<App />);
    await screen.findByRole("combobox", {}, appBoot);
    act(() => emit({ type: "pr_card", data: { owner: "acme", repo: "app", number: 9, url } }));
    fireEvent.click(await screen.findByRole("button", { name: "Ship it" }));
    expect(await screen.findByRole("button", { name: "Ship it" })).toBeTruthy();
    expect(screen.queryByText("Approved")).toBeNull();
  });

  it("sends Ship it with the card's answer", async () => {
    const { prompts, emit } = harness();
    render(<App />);
    await screen.findByRole("combobox", {}, appBoot);
    act(() => emit({ type: "pr_card", data: { owner: "acme", repo: "app", number: 9, url } }));
    const box = screen.getByRole("combobox") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Unsent draft" } });
    fireEvent.click(await screen.findByRole("button", { name: "Ship it" }));
    expect(box.value).toBe("Unsent draft");
    expect(screen.queryByText("Ship it: merge acme/app#9.")).toBeNull();
    expect(screen.getByText("Merging")).toBeTruthy();
    await waitFor(() => expect(prompts).toHaveBeenCalledTimes(1));
    expect(prompts.mock.calls[0]?.[0]).toMatchObject({
      text: "Ship it: merge acme/app#9.",
      meta: { prAnswer: { url, answer: "ship" } },
    });
  });
});
