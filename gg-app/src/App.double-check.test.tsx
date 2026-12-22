// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, HistoryEntry } from "./agent";
import { DOUBLE_CHECK_PROMPT, setDoubleCheck } from "./double-check";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { default: App } = await import("./App");
const agent = await import("./agent");
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const USUAL = "Ask anything, @ to mention, / for commands";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setDoubleCheck(false);
  localStorage.clear();
  if (scrollToDescriptor)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

const STARTED: HistoryEntry[] = [
  {
    role: "user",
    text: "Add a login page",
    images: [],
    hook: null,
    command: false,
    compacted: false,
  },
];

async function setup(
  running = false,
  history = STARTED,
): Promise<{ input: HTMLTextAreaElement; sends: ReturnType<typeof vi.fn> }> {
  vi.spyOn(agent, "subscribe").mockImplementation(() => () => {});
  const sends = vi.fn();
  const state: AgentState = {
    cwd: "/workspaces/double-check",
    mode: "code",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    running,
  };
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
      case "agent_prompt":
        sends(payload);
        return null;
      case "plugin:log|log":
        return null;
      default:
        return new Promise(() => {});
    }
  });
  render(<App />);
  const input = await screen.findByRole<HTMLTextAreaElement>("combobox");
  await waitFor(() => expect(document.querySelector(".footer-skeleton")).toBeNull());
  return { input, sends };
}

describe("Double-check", () => {
  it("leaves an empty message box alone while it is off", async () => {
    const { input, sends } = await setup();
    expect(input.placeholder).toBe(USUAL);
    expect(screen.getByTitle<HTMLButtonElement>("Send").disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sends).not.toHaveBeenCalled();
  });

  it("shows its prompt in the empty box and sends it on Enter, once", async () => {
    setDoubleCheck(true);
    const { input, sends } = await setup();
    await waitFor(() => expect(input.placeholder).toBe(DOUBLE_CHECK_PROMPT));
    expect(input.hasAttribute("data-double-check")).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(sends).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ text: DOUBLE_CHECK_PROMPT, attachments: [] }),
      ),
    );
    expect(await screen.findByText(DOUBLE_CHECK_PROMPT)).toBeTruthy();
    // Sending: the box is back to normal, so a second Enter sends nothing.
    expect(input.placeholder).toBe(USUAL);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sends).toHaveBeenCalledOnce();
  });

  // Regression: a brand-new session offered to check a conversation that hadn't begun.
  it("leaves a session with no messages alone", async () => {
    setDoubleCheck(true);
    const { input, sends } = await setup(false, []);
    expect(input.placeholder).toBe(USUAL);
    expect(screen.getByTitle<HTMLButtonElement>("Send").disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sends).not.toHaveBeenCalled();
  });

  it("sends it from the send key too", async () => {
    setDoubleCheck(true);
    const { input, sends } = await setup();
    await waitFor(() => expect(input.placeholder).toBe(DOUBLE_CHECK_PROMPT));
    const send = screen.getByTitle<HTMLButtonElement>("Send");
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() =>
      expect(sends).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ text: DOUBLE_CHECK_PROMPT }),
      ),
    );
  });

  it("stays out of the way of a typed message", async () => {
    setDoubleCheck(true);
    const { input, sends } = await setup();
    fireEvent.change(input, { target: { value: "Fix the login bug" } });
    expect(input.hasAttribute("data-double-check")).toBe(false);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(sends).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ text: "Fix the login bug" }),
      ),
    );
  });

  it("waits while GG is working: Enter in an empty box queues nothing", async () => {
    setDoubleCheck(true);
    const { input, sends } = await setup(true);
    await screen.findByTitle("Stop the run");
    expect(input.placeholder).toBe(USUAL);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sends).not.toHaveBeenCalled();
  });
});
