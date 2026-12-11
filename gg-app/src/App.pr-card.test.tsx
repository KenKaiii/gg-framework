// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, SidecarEvent } from "./agent";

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
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  if (matchMediaDescriptor) Object.defineProperty(window, "matchMedia", matchMediaDescriptor);
  else Reflect.deleteProperty(window, "matchMedia");
});

function harness(): {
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
        return { history: [] };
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

describe("PR card replies", () => {
  it("names the card it answered, even once the user rewrote the words", async () => {
    const { prompts, emit } = harness();
    render(<App />);
    const box = await screen.findByRole("combobox");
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

  it("sends Ship it with the card's answer", async () => {
    const { prompts, emit } = harness();
    render(<App />);
    await screen.findByRole("combobox");
    act(() => emit({ type: "pr_card", data: { owner: "acme", repo: "app", number: 9, url } }));
    fireEvent.click(await screen.findByRole("button", { name: "Ship it" }));
    await waitFor(() => expect(prompts).toHaveBeenCalledTimes(1));
    expect(prompts.mock.calls[0]?.[0]).toMatchObject({
      text: "Ship it: merge acme/app#9.",
      meta: { prAnswer: { url, answer: "ship" } },
    });
  });
});
