// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, FixAllGroup, FixAllState, SidecarEvent } from "./agent";

// The real app; only the native boundary is mocked.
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

const group = (n: number): FixAllGroup => ({
  id: `unused:${n}`,
  phase: "clear",
  title: `Remove unused exports in f${n}.ts`,
  findings: [],
});
const running = (done: number): FixAllState => ({
  status: "running",
  step: "fixing",
  reason: null,
  branch: "gg/fix-all-20261202-0905",
  phase: "clear",
  index: done + 1,
  total: 3,
  current: group(done + 1),
  done: Array.from({ length: done }, (_, i) => ({ group: group(i + 1), commit: `abc000${i}` })),
  setAside: [],
  needsYou: [],
  next: [],
  discard: [],
  startedAt: "2026-12-02T09:05:00.000Z",
  updatedAt: "2026-12-02T09:05:00.000Z",
  preview: null,
});

function harness(): { emit: (event: SidecarEvent) => void } {
  const listeners = new Set<(event: SidecarEvent) => void>();
  vi.spyOn(agent, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  const state: AgentState = {
    cwd: "/workspaces/fix-all",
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
      case "agent_fix_all_state":
        return { state: running(0) };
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

const APP_BOOT_MS = 5_000;

describe("Fix all in the app", () => {
  it("keeps the Fixes badge across the fresh session each step starts", async () => {
    const { emit } = harness();
    render(<App />);
    // The whole app boots first; under a loaded parallel run that outlasts the 1s default.
    const badge = await screen.findByRole(
      "button",
      { name: /^Fixes, 0\/3/ },
      { timeout: APP_BOOT_MS },
    );
    expect(badge).toBeTruthy();

    // Step 2 starts: the transcript resets and the step's header leads it.
    act(() => emit({ type: "fix_all", data: running(1) }));
    act(() => emit({ type: "session_reset", data: {} }));
    act(() => emit({ type: "fix_all_step", data: { title: "Fix 2 of 3 · Remove unused" } }));
    expect(screen.getByRole("button", { name: /^Fixes, 1\/3/ })).toBeTruthy();
    expect(await screen.findByText("Fix 2 of 3 · Remove unused")).toBeTruthy();

    // Between steps the agent is idle; the badge stays and says what it's doing.
    act(() => emit({ type: "run_end", data: {} }));
    act(() => emit({ type: "fix_all", data: { ...running(2), step: "checking" } }));
    act(() => emit({ type: "session_reset", data: {} }));
    expect(screen.getByRole("button", { name: /^Fixes, 2\/3, Checking…/ })).toBeTruthy();

    // The panel opens from the badge.
    fireEvent.click(screen.getByRole("button", { name: /^Fixes/ }));
    const panel = await screen.findByRole("dialog", { name: "Fixes" });
    expect(panel.textContent).toMatch(/2\/3/);
    expect(panel.textContent).toMatch(/2 fixed/);
  });

  it("opens the run's own session from the panel, in its folder", async () => {
    const { emit } = harness();
    render(<App />);
    await screen.findByRole("button", { name: /^Fixes, 0\/3/ }, { timeout: APP_BOOT_MS });
    const at = { worktree: "/worktrees/fix-all-1/gg-fix-all-x", sessionPath: "/s/run.jsonl" };
    act(() => emit({ type: "fix_all", data: { ...running(1), ...at } }));
    fireEvent.click(screen.getByRole("button", { name: /^Fixes/ }));
    const panel = await screen.findByRole("dialog", { name: "Fixes" });
    // Never settles: a settled switch re-hydrates, which would outlive the test.
    const opened = vi
      .spyOn(agent, "selectProject")
      .mockImplementation(() => new Promise<void>(() => {}));
    fireEvent.click(within(panel).getByRole("button", { name: "Open" }));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(at.worktree, at.sessionPath));
  });
});
