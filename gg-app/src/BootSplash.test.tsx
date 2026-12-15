// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_FALLBACK_MS, BootSplash, bootFrames } from "./BootSplash";
import { markAppReady, markWindowShown, resetAppReadyForTests } from "./boot";

let frames: FrameRequestCallback[] = [];

function motion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: reduce && media.includes("reduce"),
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
}

function manualFrames(): void {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  vi.spyOn(performance, "now").mockReturnValue(0);
}

/** Run frames from `from` to `to` ms. */
function runFrames(from: number, to: number): void {
  for (let ms = from; ms <= to; ms += 16) {
    const due = frames;
    frames = [];
    for (const cb of due) cb(ms);
  }
}

const art = (c: HTMLElement): HTMLElement | null => c.querySelector("pre.boot-gg");

beforeEach(() => {
  document.documentElement.setAttribute("data-booting", "");
});
afterEach(() => {
  cleanup();
  resetAppReadyForTests();
  document.documentElement.removeAttribute("data-booting");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("bootFrames", () => {
  it("condenses into the settled bead face and dissolves out from it to blank", () => {
    const f = bootFrames();
    expect(f.settled.match(/●/g)).toHaveLength(52);
    expect(f.settled).not.toMatch(/[.·•]/);
    expect(f.in.frame(f.in.start)).not.toMatch(/[•●]/);
    expect(f.in.frame(f.in.end)).toBe(f.settled);
    expect(f.out.frame(f.out.start)).toBe(f.settled);
    expect(f.out.frame(f.out.end).trim()).toBe("");
  });
});

describe("BootSplash", () => {
  it("shows the face as art, with the status in words", () => {
    motion(true);
    const { container } = render(<BootSplash onDone={() => {}} />);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Starting GG Coder…");
    expect(art(container)?.getAttribute("aria-hidden")).toBe("true");
    expect(art(container)?.textContent).toBe(bootFrames().settled);
  });

  it("swaps at once with reduced motion when the app is ready", async () => {
    motion(true);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const onDone = vi.fn();
    const { container } = render(<BootSplash onDone={onDone} />);
    expect(art(container)?.classList.contains("boot-shimmer")).toBe(false);
    await act(async () => markAppReady());
    expect(document.documentElement.hasAttribute("data-booting")).toBe(false);
    expect(container.classList.contains("boot-out")).toBe(false);
    expect(onDone).toHaveBeenCalledOnce();
    expect(raf).not.toHaveBeenCalled();
  });

  it("condenses, shimmers while waiting, then dissolves out once ready", async () => {
    motion(false);
    manualFrames();
    const onDone = vi.fn();
    const { container } = render(<BootSplash onDone={onDone} />);
    await act(async () => markWindowShown());
    runFrames(16, 2400);
    expect(art(container)?.textContent).toBe(bootFrames().settled);
    expect(art(container)?.classList.contains("boot-shimmer")).toBe(true);
    expect(document.documentElement.hasAttribute("data-booting")).toBe(true);

    vi.mocked(performance.now).mockReturnValue(3000);
    await act(async () => markAppReady());
    expect(art(container)?.classList.contains("boot-shimmer")).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
    expect(document.documentElement.hasAttribute("data-booting")).toBe(false);
    expect(container.classList.contains("boot-out")).toBe(true);
    runFrames(3016, 3160);
    expect(art(container)?.querySelector(".ah-hot, .ah-warm")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    runFrames(3176, 3400);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("reveals an early page immediately and reverses the unfinished face in place", async () => {
    motion(false);
    manualFrames();
    const onDone = vi.fn();
    const { container } = render(<BootSplash onDone={onDone} />);
    await act(async () => markWindowShown());
    runFrames(16, 200);
    const partial = art(container)?.textContent;
    expect(partial?.trim()).toBeTruthy();
    expect(partial).not.toBe(bootFrames().settled);
    await act(async () => markAppReady());
    expect(document.documentElement.hasAttribute("data-booting")).toBe(false);
    expect(container.classList.contains("boot-out")).toBe(true);
    runFrames(216, 216);
    expect(art(container)?.textContent).toBe(partial);
    expect(onDone).not.toHaveBeenCalled();
    runFrames(232, 600);
    expect(art(container)?.textContent?.trim()).toBe("");
    expect(onDone).toHaveBeenCalledOnce();
  });

  // Regression: windows start hidden, so a splash that decided at mount stood the face
  // still and swapped instantly; it now waits blank for the window to show.
  it("waits blank until the window is shown, then condenses", async () => {
    motion(false);
    manualFrames();
    const { container } = render(<BootSplash onDone={() => {}} />);
    runFrames(16, 500);
    expect(art(container)?.textContent).toBe("");
    await act(async () => markWindowShown());
    runFrames(516, 700);
    expect(art(container)?.querySelector(".ah-hot, .ah-warm")).toBeTruthy();
  });

  it("doesn't skip the condense when frames stall", async () => {
    motion(false);
    manualFrames();
    const { container } = render(<BootSplash onDone={() => {}} />);
    await act(async () => markWindowShown());
    runFrames(16, 16);
    runFrames(5000, 5000);
    expect(art(container)?.textContent).not.toBe(bootFrames().settled);
  });

  it("swaps at once when the app is ready before the window is shown", async () => {
    motion(false);
    manualFrames();
    const onDone = vi.fn();
    const { container } = render(<BootSplash onDone={onDone} />);
    await act(async () => markAppReady());
    expect(document.documentElement.hasAttribute("data-booting")).toBe(false);
    expect(container.classList.contains("boot-out")).toBe(false);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("reveals the app anyway when it never says it's ready", () => {
    vi.useFakeTimers();
    motion(true);
    const onDone = vi.fn();
    render(<BootSplash onDone={onDone} />);
    vi.advanceTimersByTime(BOOT_FALLBACK_MS - 1);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(document.documentElement.hasAttribute("data-booting")).toBe(false);
    expect(onDone).toHaveBeenCalledOnce();
  });
});
