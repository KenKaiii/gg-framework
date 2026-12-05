// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {} from "vitest/jsdom";
import { ackCloseGuard, answerCloseGuard, type CloseGuardPrompt } from "./agent";
import { CloseGuardHost } from "./CloseGuardHost";

const bus = vi.hoisted(() => ({ cb: null as ((p: CloseGuardPrompt) => void) | null }));
vi.mock("./agent", () => ({
  onCloseGuard: vi.fn((cb: (p: CloseGuardPrompt) => void) => {
    bus.cb = cb;
    return Promise.resolve(() => {});
  }),
  ackCloseGuard: vi.fn(),
  answerCloseGuard: vi.fn().mockResolvedValue(undefined),
  openUrl: vi.fn(),
}));
vi.mock("./view-transition", () => ({
  withViewTransition: vi.fn((update: () => void) => update()),
}));

const quit: CloseGuardPrompt = {
  id: 7,
  kind: "quit",
  count: 6,
  titles: ["Fix login", "Docs", "Tests", "Refactor", "Nightly", "Release"],
};

async function ask(prompt: CloseGuardPrompt): Promise<void> {
  render(<CloseGuardHost />);
  await act(async () => {
    bus.cb?.(prompt);
  });
}

beforeEach(() => {
  vi.mocked(ackCloseGuard).mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  bus.cb = null;
});

describe("CloseGuardHost", () => {
  it("acks the prompt and shows what would stop, with Cancel focused", async () => {
    await ask(quit);
    expect(ackCloseGuard).toHaveBeenCalledWith(7);
    expect(screen.getByRole("dialog", { name: "Quit GG Coder?" })).toBeTruthy();
    expect(screen.getByText("6 agents are still working. Quitting stops them.")).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Fix login", "Docs", "Tests", "Refactor", "and 2 more"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });

  it("stays hidden when Rust already asked natively", async () => {
    vi.mocked(ackCloseGuard).mockResolvedValue(false);
    await ask(quit);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Cancel answers no and closes", async () => {
    await ask(quit);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(answerCloseGuard).toHaveBeenCalledWith(7, false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the primary button answers yes", async () => {
    await ask({ id: 3, kind: "window", count: 1, titles: ["Fix login"] });
    expect(screen.getByRole("dialog", { name: "Close this window?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close window" }));
    expect(answerCloseGuard).toHaveBeenCalledWith(3, true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape answers no", async () => {
    await ask(quit);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(answerCloseGuard).toHaveBeenCalledWith(7, false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
