// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { sendAgentStreamInput, subscribe, watchAgentStream, type SidecarEvent } from "./agent";
import { AgentBrowserPane, framePoint } from "./AgentBrowserPane";

let listener: ((e: SidecarEvent) => void) | null = null;
vi.mock("./agent", () => ({
  subscribe: vi.fn((fn: (e: SidecarEvent) => void) => {
    listener = fn;
    return () => (listener = null);
  }),
  watchAgentStream: vi.fn(async () => ({ source: null, owner: "agent", watching: true })),
  sendAgentStreamInput: vi.fn(async (input: { type: string }) => ({
    owner: input.type === "take" ? "human" : input.type === "give" ? "agent" : "human",
  })),
}));
vi.mock("./toast", () => ({ toast: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const frame = (owner = "agent") => ({
  type: "agent_stream",
  data: {
    type: "frame",
    source: "browser",
    data: "AAAA",
    width: 1280,
    height: 800,
    t: 1,
    owner,
    url: "http://x/",
    title: "Todos",
  },
});

describe("framePoint", () => {
  it("maps a click on a contained picture to frame pixels", () => {
    // A 1280×800 frame shown in a 640×600 box: 640×400, centred vertically.
    const rect = { left: 0, top: 0, width: 640, height: 600 };
    expect(framePoint(rect, { width: 1280, height: 800 }, 320, 300)).toEqual({ x: 640, y: 400 });
    expect(framePoint(rect, { width: 1280, height: 800 }, 320, 50)).toBeNull();
  });
});

describe("AgentBrowserPane", () => {
  it("watches while open, shows frames, and takes over and gives back", async () => {
    const { unmount } = render(<AgentBrowserPane open />);
    expect(watchAgentStream).toHaveBeenCalledWith(true);
    expect(subscribe).toHaveBeenCalled();
    act(() => listener?.({ type: "agent_stream", data: { type: "idle" } }));
    expect(screen.getByText(/GG's browser isn't open/)).toBeTruthy();
    act(() => listener?.(frame()));
    expect(screen.getByRole("img", { name: "Todos" })).toBeTruthy();
    expect(screen.getByText("GG is using Todos.")).toBeTruthy();
    expect(screen.getByRole("toolbar", { name: "GG's view" }).closest(".sp-tools")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Give back" })).toBeTruthy());
    expect(sendAgentStreamInput).toHaveBeenCalledWith({ type: "take" });
    fireEvent.keyDown(screen.getByRole("img", { name: "Todos" }), { key: "a", code: "KeyA" });
    expect(sendAgentStreamInput).toHaveBeenCalledWith({
      type: "key",
      action: "down",
      key: "a",
      code: "KeyA",
      text: "a",
    });
    unmount();
    expect(sendAgentStreamInput).toHaveBeenCalledWith({ type: "give" });
    expect(watchAgentStream).toHaveBeenCalledWith(false);
  });

  it("sends no input while GG drives", () => {
    render(<AgentBrowserPane open />);
    act(() => listener?.(frame()));
    fireEvent.mouseDown(screen.getByRole("img", { name: "Todos" }), { clientX: 1, clientY: 1 });
    expect(sendAgentStreamInput).not.toHaveBeenCalled();
  });
});
