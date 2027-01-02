// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WORD_MS,
  WORKING_LEAVE_MS,
  WORKING_WORDS,
  WorkingLine,
  WorkingLineSlot,
  workingWord,
} from "./WorkingLine";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const text = (el: Element | null): string => el?.textContent ?? "";

describe("WorkingLine", () => {
  it("shows a rotating word, the time so far and the plan step", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const { container } = render(<WorkingLine startedAt={88_000} plan={{ done: 1, total: 5 }} />);
    const word = text(container.querySelector(".working-word"));
    expect(WORKING_WORDS).toContain(word);
    expect(text(container.querySelector(".working-time"))).toBe("12s");
    expect(text(container.querySelector(".working-step"))).toBe("step 2 of 5");
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(text(container.querySelector(".working-time"))).toBe("14s");
  });

  it("uses dots while sending, a wave during a reply and a bubble while waiting", () => {
    const { container, rerender } = render(<WorkingLine startedAt={null} sending />);
    expect(container.querySelector("canvas.dots")).toBeTruthy();
    rerender(<WorkingLine startedAt={Date.now()} />);
    expect(container.querySelector("canvas.wave")).toBeTruthy();
    rerender(<WorkingLine startedAt={Date.now()} state="waiting" />);
    expect(container.querySelector('.g-in [data-icon="chat-dots"]')).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("GG is waiting for your answer");
  });

  it("replaces the word in special states and says so to screen readers", () => {
    const { container, rerender } = render(<WorkingLine startedAt={null} state="stopping" />);
    expect(text(container.querySelector(".working-word"))).toBe("Stopping…");
    expect(screen.getByRole("status").textContent).toBe("GG is stopping");
    rerender(<WorkingLine startedAt={null} state="interrupted" />);
    expect(text(container.querySelector(".working-word"))).toBe("Interrupted");
    rerender(<WorkingLine startedAt={null} who="ken" />);
    expect(WORKING_WORDS).toContain(text(container.querySelector(".working-word")));
    expect(screen.getByRole("status").textContent).toBe("Ken is working");
  });

  it("fades out after the turn ends instead of vanishing at once", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<WorkingLineSlot active startedAt={Date.now()} />);
    expect(container.querySelector(".working-line")).toBeTruthy();
    rerender(<WorkingLineSlot active={false} startedAt={null} />);
    expect(container.querySelector(".working-line[data-leaving]")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(WORKING_LEAVE_MS);
    });
    expect(container.querySelector(".working-line")).toBeNull();
  });

  it("keeps its lane, folding it only once idle under a row with its own time lane", () => {
    // Regression: the line folded its height away as the reply's time appeared, so the chat jumped.
    vi.useFakeTimers();
    const lane = (c: HTMLElement) => c.querySelector(".turn-lane");
    const { container, rerender } = render(
      <WorkingLineSlot active folded startedAt={Date.now()} />,
    );
    expect(lane(container)?.hasAttribute("data-folded")).toBe(false);
    rerender(<WorkingLineSlot active={false} folded startedAt={null} />);
    expect(lane(container)?.hasAttribute("data-folded")).toBe(true);
    expect(lane(container)?.querySelector(".working-line[data-leaving]")).toBeTruthy();
    rerender(<WorkingLineSlot active={false} startedAt={null} />);
    act(() => {
      vi.advanceTimersByTime(WORKING_LEAVE_MS);
    });
    expect(lane(container)?.hasAttribute("data-folded")).toBe(false);
    expect(lane(container)?.children).toHaveLength(0);
  });
});

describe("the turn's word", () => {
  it("keeps one word for a stretch, then moves on in a fixed order seeded by the turn", () => {
    const start = 1_700_000_123_000;
    const first = workingWord(start, start);
    expect(workingWord(start, start + WORD_MS - 1)).toBe(first);
    const second = workingWord(start, start + WORD_MS);
    expect(second).not.toBe(first);
    const i = WORKING_WORDS.indexOf(first as (typeof WORKING_WORDS)[number]);
    expect(second).toBe(WORKING_WORDS[(i + 1) % WORKING_WORDS.length]);
    // Another turn starts somewhere else in the list.
    expect(workingWord(start + 1_000, start + 1_000)).not.toBe(first);
  });

  it("shows the same word after a remount", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const a = render(<WorkingLine startedAt={60_000} />);
    const word = text(a.container.querySelector(".working-word"));
    a.unmount();
    const b = render(<WorkingLine startedAt={60_000} />);
    expect(text(b.container.querySelector(".working-word"))).toBe(word);
  });

  it("says Sending… with no clock until the run starts", () => {
    const { container } = render(<WorkingLine startedAt={Date.now()} sending />);
    expect(text(container.querySelector(".working-word"))).toBe("Sending…");
    expect(container.querySelector(".working-time")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("GG is sending your message");
  });
});
