// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { AskPanel, useAskPresence } from "./AskPanel";
import type { AskQuestion, AskUserPrompt } from "./ask-user";

const prompt = (...questions: AskQuestion[]): AskUserPrompt => ({ id: "ask-1", questions });
const choice: AskQuestion = {
  id: "pick",
  question: "Which database?",
  kind: "choice",
  detail: "Both work locally.",
  options: [
    { label: "Postgres", value: "pg", hint: "Runs in Docker", recommended: true },
    { label: "SQLite" },
  ],
};
const multi: AskQuestion = {
  id: "many",
  question: "Which checks?",
  kind: "multi",
  options: [{ label: "Tests" }, { label: "Build" }],
};

const base = { page: 0, picks: [], onPick: vi.fn(), onClose: vi.fn(), closesOnEsc: true };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AskPanel", () => {
  it("draws the question, its detail and radio rows inside a labelled radiogroup", () => {
    render(<AskPanel {...base} prompt={prompt(choice)} />);
    expect(screen.getByText("Which database?")).toBeTruthy();
    expect(screen.getByText("Both work locally.")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "Which database?" });
    const rows = screen.getAllByRole("radio");
    expect(rows).toHaveLength(2);
    expect(group.contains(rows[0] ?? null)).toBe(true);
    expect(rows[0]?.textContent).toContain("Runs in Docker");
    expect(rows[0]?.textContent).toContain("Recommended");
    // A recommendation is marked, never preselected.
    expect(rows[0]?.getAttribute("aria-checked")).toBe("false");
    // A lone question has no page badge.
    expect(screen.queryByText("1/1")).toBeNull();
  });

  it("reports the option's value and shows the pick", () => {
    const onPick = vi.fn();
    const { rerender } = render(<AskPanel {...base} onPick={onPick} prompt={prompt(choice)} />);
    fireEvent.click(screen.getByRole("radio", { name: /Postgres/ }));
    expect(onPick).toHaveBeenCalledWith("pg");
    rerender(<AskPanel {...base} picks={["pg"]} onPick={onPick} prompt={prompt(choice)} />);
    expect(screen.getByRole("radio", { name: /Postgres/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("uses checkboxes for a multi-select, with a hint, and a page badge across several", () => {
    render(<AskPanel {...base} page={1} picks={["Build"]} prompt={prompt(choice, multi)} />);
    expect(screen.getByText("2/2")).toBeTruthy();
    expect(screen.getByText("Select one or more options.")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Which checks?" })).toBeTruthy();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  });

  it("closes from the ×, naming Esc only when Esc would close", () => {
    const onClose = vi.fn();
    const { rerender } = render(<AskPanel {...base} onClose={onClose} prompt={prompt(choice)} />);
    const close = screen.getByRole("button", { name: "Close without answering" });
    expect(close.getAttribute("title")).toBe("Close without answering · Esc");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(<AskPanel {...base} closesOnEsc={false} prompt={prompt(choice)} />);
    expect(close.getAttribute("title")).toBe("Close without answering");
  });

  it("shows the deferred and Ken notes above the question", () => {
    render(<AskPanel {...base} deferred kenLeft="Pricing is your call." prompt={prompt(choice)} />);
    const notes = screen.getAllByRole("status").map((n) => n.textContent);
    expect(notes).toEqual([
      "Agent continued with its best guess — your answer will still be sent",
      "Ken left this one for you: Pricing is your call.",
    ]);
  });
});

describe("useAskPresence", () => {
  it("keeps the last question for the exit fade, then drops it", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ ask }) => useAskPresence(ask), {
      initialProps: { ask: "q" as string | null },
    });
    expect(result.current).toEqual({ shown: "q", leaving: false });
    rerender({ ask: null });
    expect(result.current).toEqual({ shown: "q", leaving: true });
    act(() => vi.advanceTimersByTime(120));
    expect(result.current).toEqual({ shown: null, leaving: false });
  });
});
