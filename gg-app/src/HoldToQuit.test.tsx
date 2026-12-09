// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quitApp, runningAgentCount } from "./agent";
import { BAR_WIDTH, HoldToQuit, holdBar, nextProgress } from "./HoldToQuit";

vi.mock("./agent", () => ({
  quitApp: vi.fn().mockResolvedValue(undefined),
  runningAgentCount: vi.fn(),
}));

let frames: FrameRequestCallback[] = [];
let clock = 0;

/** Run frames every 16ms until `ms` (absolute). */
function runFramesTo(ms: number): void {
  act(() => {
    while (clock < ms && frames.length) {
      clock += 16;
      const due = frames;
      frames = [];
      for (const cb of due) cb(clock);
    }
  });
}

const overlay = (c: HTMLElement): Element | null => c.querySelector(".hold-quit");
const pressQuit = (): boolean => fireEvent.keyDown(window, { key: "q", metaKey: true });

beforeEach(() => {
  frames = [];
  clock = 0;
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media.includes("reduce"),
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.mocked(runningAgentCount).mockResolvedValue(2);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("nextProgress", () => {
  it("fills over 1.5s, drains twice as fast and clamps", () => {
    expect(nextProgress(0, true, 750)).toBeCloseTo(0.5);
    expect(nextProgress(0.5, false, 375)).toBeCloseTo(0);
    expect(nextProgress(0.9, true, 1000)).toBe(1);
    expect(nextProgress(0.1, false, 1000)).toBe(0);
    expect(nextProgress(0.4, true, -20)).toBe(0.4);
  });
});

describe("holdBar", () => {
  it("steps in eighth blocks and keeps its width", () => {
    expect(holdBar(0, BAR_WIDTH)).toEqual(["", "░".repeat(BAR_WIDTH)]);
    expect(holdBar(1, BAR_WIDTH)).toEqual(["█".repeat(BAR_WIDTH), ""]);
    expect(holdBar(1 / (BAR_WIDTH * 8), BAR_WIDTH)).toEqual(["▏", "░".repeat(BAR_WIDTH - 1)]);
    expect(holdBar(0.5, 4)).toEqual(["██", "░░"]);
    for (let i = 0; i <= 200; i++) {
      const [filled, empty] = holdBar(i / 200, BAR_WIDTH);
      expect(filled.length + empty.length).toBe(BAR_WIDTH);
    }
  });
});

describe("HoldToQuit", () => {
  it("claims ⌘Q and shows the overlay with the working count", async () => {
    const { container } = render(<HoldToQuit />);
    expect(overlay(container)).toBeNull();
    let claimed = false;
    await act(async () => {
      claimed = !pressQuit();
    });
    expect(claimed).toBe(true);
    expect(overlay(container)).not.toBeNull();
    expect(screen.getByText("Keep holding to quit · 2 agents still working")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Keep holding ⌘Q to quit GG Coder");
  });

  it("leaves other chords alone", () => {
    const { container } = render(<HoldToQuit />);
    expect(fireEvent.keyDown(window, { key: "q", metaKey: true, shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "w", metaKey: true })).toBe(true);
    expect(overlay(container)).toBeNull();
  });

  it("cancels on ⌘ release and hides once drained", async () => {
    const { container } = render(<HoldToQuit />);
    await act(async () => {
      pressQuit();
    });
    runFramesTo(600);
    act(() => {
      fireEvent.keyUp(window, { key: "Meta" });
    });
    expect(screen.getByText("Staying open")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Quit cancelled");
    runFramesTo(1000);
    expect(overlay(container)).toBeNull();
    expect(quitApp).not.toHaveBeenCalled();
  });

  it("cancels when Q repeats stop while ⌘ stays down", async () => {
    const { container } = render(<HoldToQuit />);
    await act(async () => {
      pressQuit();
    });
    for (const at of [300, 330, 360]) {
      runFramesTo(at);
      fireEvent.keyDown(window, { key: "q", metaKey: true, repeat: true });
    }
    runFramesTo(700);
    expect(screen.getByText("Staying open")).toBeTruthy();
    runFramesTo(1400);
    expect(overlay(container)).toBeNull();
    expect(quitApp).not.toHaveBeenCalled();
  });

  it("quits once after a full hold", async () => {
    render(<HoldToQuit />);
    await act(async () => {
      pressQuit();
    });
    runFramesTo(1700);
    expect(quitApp).toHaveBeenCalledTimes(1);
    pressQuit();
    runFramesTo(2000);
    expect(quitApp).toHaveBeenCalledTimes(1);
  });
});
