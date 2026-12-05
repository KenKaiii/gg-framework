// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BEAM_WARM_MS, WorkingBeam } from "./WorkingBeam";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WorkingBeam", () => {
  it("runs the real package while active, at the requested strength", async () => {
    const { container, rerender } = render(<WorkingBeam active={false} />);
    expect(container.querySelector("[data-beam]")).toBeNull();

    rerender(<WorkingBeam active />);
    await waitFor(() => expect(container.querySelector("[data-beam]")).not.toBeNull());
    const beam = container.querySelector<HTMLElement>("[data-beam]");
    expect(beam?.hasAttribute("data-active")).toBe(true);
    expect(beam?.getAttribute("aria-hidden")).toBe("true");
    expect(beam?.style.getPropertyValue("--beam-strength")).toBe("0.7");
    expect(beam?.classList.contains("working-beam-md")).toBe(true);
  });

  // Adding, removing or rewriting a <style> restyles the whole window: a stall
  // at every run's start and end that grew with the chat.
  it("keeps its stylesheet in place and unchanged across runs", async () => {
    const { container, rerender } = render(<WorkingBeam active />);
    await waitFor(() => expect(container.querySelector("[data-beam][data-active]")).not.toBeNull());
    const sheet = container.querySelector("style");
    const css = sheet?.textContent;
    expect(css).toBeTruthy();

    rerender(<WorkingBeam active={false} />);
    await waitFor(() => expect(container.querySelector("[data-beam][data-fading]")).not.toBeNull());
    // jsdom runs no CSS: end the package's fade-out as the browser would. React
    // listens under the prefixed name here (jsdom has no AnimationEvent).
    for (const type of ["animationend", "webkitAnimationEnd"]) {
      const fadeEnd = new Event(type, { bubbles: true });
      Object.defineProperty(fadeEnd, "animationName", { value: "beam-fade-out" });
      act(() => void container.querySelector("[data-beam]")!.dispatchEvent(fadeEnd));
    }
    await waitFor(() => expect(container.querySelector("[data-beam][data-fading]")).toBeNull());
    expect(container.querySelector("[data-beam][data-active]")).toBeNull();
    rerender(<WorkingBeam active />);
    await waitFor(() => expect(container.querySelector("[data-beam][data-active]")).not.toBeNull());
    expect(container.querySelector("style")).toBe(sheet);
    expect(sheet?.textContent).toBe(css);
  });

  it("sets itself up while idle, before the first run", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { container } = render(<WorkingBeam active={false} />);
      expect(container.querySelector("[data-beam]")).toBeNull();
      vi.advanceTimersByTime(BEAM_WARM_MS);
      await waitFor(() => expect(container.querySelector("[data-beam]")).not.toBeNull());
      expect(container.querySelector("[data-beam][data-active]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the draft, focus, and stop control intact across work transitions", async () => {
    const onStop = vi.fn();
    const composer = (active: boolean) => (
      <div className="inputwrap">
        <WorkingBeam active={active} />
        <textarea aria-label="Message" defaultValue="Keep my draft" />
        <div className="inputactions-trailing">
          <WorkingBeam active={active} size="sm" />
          <button onClick={onStop}>Stop</button>
        </div>
      </div>
    );
    const { container, rerender } = render(composer(false));
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    input.focus();
    rerender(composer(true));
    await waitFor(() =>
      expect(container.querySelector(".working-beam-sm[data-active]")).not.toBeNull(),
    );
    expect(screen.getByRole("textbox")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Keep my draft");
    expect(container.querySelector(".working-beam-sm[data-active]")).not.toBeNull();
    expect(container.querySelector("[data-beam] [data-beam]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
    rerender(composer(false));
    expect(screen.getByRole("textbox")).toBe(input);
    await waitFor(() => expect(container.querySelector("[data-beam][data-active]")).toBeNull());
  });
});
